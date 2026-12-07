import AVFoundation
import PhotosUI
import PochicalDesign
import PochicalKit
import SwiftUI
import Vision
import VisionKit

/// QRコードで参加 (/design's ScanPage): the camera reads a group's QR code
/// in the frame, or 写真から読み取る reads one from a picture, and an
/// invitation's opens its join screen. Anything else says what it was and
/// lets the person try again, for a moment as a toast does: the camera
/// keeps looking, as camera apps do. An invitation that no longer works is
/// told by its join screen, which stays.
struct ScanScreen: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.dismiss) private var dismiss
  /// Called with the invitation read.
  let onInvite: (OpenedInvite) -> Void
  @State private var photo: PhotosPickerItem?
  @State private var problem: String?
  /// Problems told so far, so only the last one's goes once its moment
  /// has passed.
  @State private var problems = 0
  /// Whether the camera may be used, known once the person has answered:
  /// the camera starts only then, or it would run without its picture.
  @State private var camera = AVCaptureDevice.authorizationStatus(for: .video)

  var body: some View {
    // Read here: the photo picker's label is drawn off the main actor.
    let mediaFill = colors.mediaFill
    return ZStack {
      colors.mediaBackground.ignoresSafeArea()
      if camera == .authorized, QRCamera.works {
        QRCamera { read($0, fromPhoto: false) }
          .ignoresSafeArea()
          .overlay(colors.mediaDim.opacity(0.5).ignoresSafeArea().allowsHitTesting(false))
      }
      VStack(spacing: 20) {
        HStack(spacing: 12) {
          Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
            .labelStyle(.iconOnly)
            .buttonStyle(BarButton())
          Text("QRコードで参加").font(.headline)
          Spacer()
        }
        if let problem {
          Label(problem, systemImage: "exclamationmark.circle")
            .font(.subheadline)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(colors.mediaFill, in: RoundedRectangle(cornerRadius: Radius.lg))
            .transition(.opacity)
        }
        Spacer()
        Frame()
          .frame(width: 220, height: 220)
        Text(
          camera == .denied || camera == .restricted
            ? "カメラを使うには、設定でポチカルにカメラを許可してください"
            : "グループの招待QRコードを枠に合わせてください"
        )
        .multilineTextAlignment(.center)
        Spacer()
        PhotosPicker(selection: $photo, matching: .images) {
          Label("写真から読み取る", systemImage: "photo")
            .font(.body.weight(.semibold))
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .background(mediaFill, in: Capsule())
        }
        .buttonStyle(.plain)
      }
      .padding(16)
      .foregroundStyle(colors.mediaText)
    }
    .task {
      if camera == .notDetermined {
        _ = await AVCaptureDevice.requestAccess(for: .video)
        camera = AVCaptureDevice.authorizationStatus(for: .video)
      }
    }
    .onChange(of: photo) { _, item in
      guard let item else { return }
      Task {
        let data = try? await item.loadTransferable(type: Data.self)
        let found = if let data { await qrMessages(in: data) } else { [String]() }
        photo = nil
        guard let message = found.first else {
          show("写真にQRコードが見つかりませんでした")
          return
        }
        read(message, fromPhoto: true)
      }
    }
  }

  /// What a code said: an invitation opens, anything else is told.
  private func read(_ message: String, fromPhoto: Bool) {
    if let url = URL(string: message), let code = openedInviteCode(of: url) {
      onInvite(OpenedInvite(code: code))
      return
    }
    show("ポチカルの招待QRコードではありません")
  }

  private func show(_ text: String) {
    problems += 1
    let told = problems
    withAnimation { problem = text }
    AccessibilityNotification.Announcement(text).post()
    Task { @MainActor in
      try? await Task.sleep(for: .seconds(2.5))
      if problems == told {
        withAnimation { problem = nil }
      }
    }
  }
}

/// Four corner marks, where the code goes.
private struct Frame: View {
  @Environment(\.themeColors) private var colors

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: Radius.md).fill(colors.mediaFillFaint)
      // Each corner the top-left's turned a quarter more, in its place.
      ForEach(
        Array([Alignment.topLeading, .topTrailing, .bottomTrailing, .bottomLeading].enumerated()),
        id: \.offset
      ) { turns, place in
        Corner()
          .stroke(.white, style: StrokeStyle(lineWidth: 3, lineCap: .round))
          .frame(width: 32, height: 32)
          .rotationEffect(.degrees(Double(turns) * 90))
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: place)
      }
    }
    .accessibilityHidden(true)
  }

}

/// A corner mark: down the left and along the top.
private struct Corner: Shape {
  nonisolated func path(in rect: CGRect) -> Path {
    Path { path in
      path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
      path.addLine(to: CGPoint(x: rect.minX, y: rect.minY))
      path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
    }
  }
}

/// The messages of the QR codes in a picture. The simulator has no
/// barcode detector, so there a picture reads as having none.
private func qrMessages(in data: Data) async -> [String] {
  var request = DetectBarcodesRequest()
  request.symbologies = [.qr]
  let codes = (try? await request.perform(on: data)) ?? []
  return codes.compactMap(\.payloadString)
}

/// The back camera's picture, as the system's data scanner shows it,
/// reporting each QR code it reads. Without a scanner, as in the
/// simulator, nothing: the screen's background shows.
private struct QRCamera: UIViewControllerRepresentable {
  let onRead: (String) -> Void

  /// Whether this device can scan now: it has a scanner, and the person
  /// lets it use the camera.
  static var works: Bool {
    DataScannerViewController.isSupported && DataScannerViewController.isAvailable
  }

  func makeUIViewController(context: Context) -> DataScannerViewController {
    let scanner = DataScannerViewController(
      recognizedDataTypes: [.barcode(symbologies: [.qr])],
      isGuidanceEnabled: false,
      isHighlightingEnabled: false
    )
    scanner.delegate = context.coordinator
    try? scanner.startScanning()
    return scanner
  }

  func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
    context.coordinator.onRead = onRead
  }

  static func dismantleUIViewController(
    _ scanner: DataScannerViewController, coordinator: Coordinator
  ) {
    scanner.stopScanning()
  }

  func makeCoordinator() -> Coordinator {
    Coordinator(onRead: onRead)
  }

  final class Coordinator: NSObject, DataScannerViewControllerDelegate {
    var onRead: (String) -> Void
    /// The last message read, so one code held in view, or lost and found
    /// again as the hand shakes, is reported once.
    private var last: String?

    init(onRead: @escaping (String) -> Void) {
      self.onRead = onRead
    }

    func dataScanner(
      _ scanner: DataScannerViewController, didAdd items: [RecognizedItem],
      allItems: [RecognizedItem]
    ) {
      for case .barcode(let code) in items {
        guard let message = code.payloadStringValue, message != last else { continue }
        last = message
        onRead(message)
      }
    }
  }
}
