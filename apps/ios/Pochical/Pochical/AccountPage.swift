import AuthenticationServices
import PochicalDesign
import PochicalKit
import SQLiteData
import SwiftUI

/// 設定's アカウント row (/design's AccountRow): the provider signed in
/// with, or ログインしていません.
struct AccountRow: View {
  @Environment(AccountSession.self) private var session
  @State private var linked = LinkedAccount.kept

  var body: some View {
    PageLink {
      AccountPage(linked: $linked)
    } label: {
      LabeledContent("アカウント") {
        if let linked {
          ProviderName(provider: linked.provider)
        } else {
          Text("ログインしていません")
        }
      }
    }
    // As the server says: linked here, or on another of the person's
    // devices, or no longer; the email only this device's sign-in read.
    .task {
      let provider: LinkedAccount.Provider?
      do {
        provider = try await session.linkedProvider()
      } catch {
        return
      }
      if linked?.provider != provider {
        linked = provider.map { LinkedAccount(provider: $0, email: nil) }
      }
      LinkedAccount.keep(linked)
    }
  }
}

/// The provider signed in with, its mark before its name, as 設定's
/// アプリアイコン row shows its icon.
private struct ProviderName: View {
  let provider: LinkedAccount.Provider

  var body: some View {
    HStack(spacing: 8) {
      ProviderMark(provider: provider)
      Text(provider.name)
    }
  }
}

/// アカウント (/design's AccountPage): before signing in, what it keeps and
/// the way in; after, which account it is. Signing in is optional, so the
/// page never pushes it beyond saying what it keeps safe.
struct AccountPage: View {
  @Environment(\.themeColors) private var colors
  @Environment(AccountSession.self) private var session
  @Binding var linked: LinkedAccount?
  @State private var confirmingDelete = false
  /// The calendars others edit, which deleting the account asks new owners
  /// for first, as they go with it otherwise; nil before it is read, and
  /// deleting waits for it.
  @Fetch(LeavingCalendarsRequest(groupID: nil)) private var leavingCalendars:
    LeavingCalendarsRequest.Asked? = nil
  @Fetch(CalendarSharingRequest()) private var sharing = CalendarSharing.unread
  @State private var pickingOwners = false
  /// The new owners picked, nil until they are.
  @State private var passes: [CalendarPass]?
  @State private var confirmingSignOut = false
  @State private var busy = false
  @State private var problem: Problem?

  enum Problem: Hashable, Identifiable {
    case notDeleted(DeletionFailure)
    case notSignedOut
    var id: Self { self }

    var title: String {
      switch self {
      case .notDeleted: "アカウントを削除できませんでした"
      case .notSignedOut: "ログアウトできませんでした"
      }
    }

    /// What to do next.
    var message: String {
      switch self {
      case .notDeleted(.notSignedIn):
        "まだサーバーにつながっていません。少し待ってから、もう一度お試しください。"
      case .notDeleted(.accountChanged):
        "削除しているあいだにアカウントが切り替わったため、削除していません。"
      case .notDeleted(.offline):
        "サーバーに接続できませんでした。インターネット接続を確かめて、もう一度お試しください。"
      case .notDeleted(.appleUnconfirmed):
        "Appleで確認できませんでした。もう一度お試しください。"
      case .notDeleted(.appleRefused):
        "このアカウントのApple IDか確かめられませんでした。ログインしたときと同じApple IDで、もう一度お試しください。"
      case .notDeleted(.newOwnerFull):
        "新しい持ち主のカレンダーがいっぱいです。ほかの人を選ぶか、「変えない」を選んでください。"
      // A session the server does not know is said in place of every page
      // (AppRoot), not here.
      case .notDeleted(.serverFailed), .notDeleted(.sessionEnded), .notSignedOut:
        "時間をおいて、もう一度お試しください。"
      }
    }
  }

  /// Signing out and deleting go only once the device has its session, so
  /// neither fails after asking Apple.
  private var hasSession: Bool { session.phase == .signedIn }

  var body: some View {
    List {
      if let linked {
        Section {
          LabeledContent {
            Text(linked.email ?? "")
              .foregroundStyle(colors.textTertiary)
          } label: {
            HStack(spacing: 12) {
              ProviderMark(provider: linked.provider)
                .foregroundStyle(colors.textPrimary)
                .frame(width: 30, height: 30)
                .background(colors.backgroundCard, in: Circle())
                .accessibilityHidden(true)
              Text(linked.provider.name)
            }
          }
        } header: {
          Text("ログイン中")
        } footer: {
          Text("シフトとグループはこのアカウントに保存され、ほかの端末でも同じデータを使えます。")
        }
        .settingsRows()
        // Each asks first, on the spot, so no arrow as for a page.
        Section {
          Button("ログアウト", role: .destructive) { confirmingSignOut = true }
            .disabled(busy || !hasSession)
        }
        .settingsRows()
        Section {
          Button("アカウントを削除", role: .destructive) {
            passes = nil
            if leavingCalendars?.calendars.isEmpty != false {
              confirmingDelete = true
            } else {
              pickingOwners = true
            }
          }
            .disabled(busy || !hasSession || leavingCalendars == nil)
        } footer: {
          if session.phase == .starting {
            Text("インターネットにつながると、ログアウトとアカウントの削除ができます。")
          }
        }
        .settingsRows()
      } else {
        signIn
      }
    }
    .settingsList()
    .navigationTitle("アカウント")
    .navigationBarTitleDisplayMode(.inline)
    .alert(item: $problem) { problem in
      Alert(title: Text(problem.title), message: Text(problem.message))
    }
    // Asked as ever once the sheet is gone: nothing is passed on before.
    .sheet(isPresented: $pickingOwners) {
      confirmingDelete = passes != nil
    } content: {
      if let leavingCalendars {
        LeavingCalendarsSheet(
          leaving: leavingCalendars,
          note: "変えると、すぐに相手が持ち主になります。変えないカレンダーは、アカウントと一緒に消えます。",
          action: "アカウントを削除"
        ) { passes = $0 }
      }
    }
    // Who edits them comes by those groups' sockets.
    .holdsSockets(of: linked == nil ? [] : sharing.groupsOthersEditIn)
    .alert("アカウントを削除しますか？", isPresented: $confirmingDelete) {
      Button("キャンセル", role: .cancel) {}
      Button("アカウントとすべてのデータを削除", role: .destructive) {
        Task { await deleteAccount(passing: passes ?? []) }
      }
    } message: {
      Text("シフト、グループ、チャットがすべて削除されます。元に戻せません。")
    }
    .alert("ログアウトしますか？", isPresented: $confirmingSignOut) {
      Button("キャンセル", role: .cancel) {}
      Button("ログアウト", role: .destructive) { Task { await signOut() } }
    } message: {
      Text("この端末からデータが消えます。もう一度ログインすれば、同じデータを使えます。")
    }
    .overlay {
      if busy { ProgressView() }
    }
  }

  /// What signing in keeps, and the ways in.
  private var signIn: some View {
    Section {
      VStack(spacing: 8) {
        Image(systemName: "checkmark.icloud")
          .font(.system(size: 28))
          .foregroundStyle(colors.accentDefault)
          .frame(width: 56, height: 56)
          .background(colors.accentContainer, in: Circle())
          .padding(.bottom, 8)
          .accessibilityHidden(true)
        Text("ログインして、データを守る")
          .font(.title3.weight(.bold))
          .foregroundStyle(colors.textPrimary)
        Text("機種変更しても、スマホとタブレットでも、同じシフトとグループを使えます。")
          .font(.subheadline)
          .foregroundStyle(colors.textTertiary)
      }
      .multilineTextAlignment(.center)
      .frame(maxWidth: .infinity)
      .padding(.vertical, 8)
      .settingsOnPage()
      .listRowSeparator(.hidden)
      SignInButtons { account, _ in
        withAnimation { linked = account }
      }
      .settingsOnPage()
    } footer: {
      Text("はじめてなら、この端末のデータがそのまま引き継がれます。すでにアカウントがあれば、そのデータを開きます。ログインしなくても、この端末ではそのまま使えます。")
    }
  }

  /// ログアウト: the session ends, and the device goes on as someone new,
  /// holding nothing of the user; signing in again brings it all back.
  private func signOut() async {
    busy = true
    defer { busy = false }
    do {
      try await session.signOut()
    } catch {
      problem = .notSignedOut
      return
    }
    withAnimation { linked = nil }
    // The device starts over as a new one does, with はじめの設定.
    FirstRun.again()
  }

  /// Deletes the account (spec/sync-protocol.md, Deleting an account): a
  /// user linked to Apple has Apple asked once more first, for the code
  /// the server revokes Apple's tokens with; then the device holds nothing
  /// of the user, and goes on as someone new. The calendars `passes` names
  /// go to their new owners right before it.
  private func deleteAccount(passing passes: [CalendarPass]) async {
    busy = true
    defer { busy = false }
    do throws(DeletionFailure) {
      guard try await session.deleteAccount(passing: passes, appleCode: AppleCode.ask) else { return }
    } catch .sessionEnded {
      return
    } catch {
      problem = .notDeleted(error)
      return
    }
    withAnimation { linked = nil }
    // The device starts over as a new one does, with はじめの設定, which
    // says the account was deleted.
    FirstRun.again(afterDeleting: true)
  }
}

/// Sign in with Apple asked once more, for a fresh authorization code, as
/// deleting an account needs one to revoke Apple's tokens with; nil when
/// the person cancels.
@MainActor private final class AppleCode: NSObject, ASAuthorizationControllerDelegate,
  ASAuthorizationControllerPresentationContextProviding
{
  private var answer: CheckedContinuation<String?, Error>?
  private var controller: ASAuthorizationController?
  /// The one asking now, kept until Apple answers, as the controller holds
  /// its delegate weakly.
  private static var asking: AppleCode?

  static func ask() async throws -> String? {
    let asking = AppleCode()
    Self.asking = asking
    defer { Self.asking = nil }
    return try await withCheckedThrowingContinuation { continuation in
      asking.answer = continuation
      let controller = ASAuthorizationController(
        authorizationRequests: [ASAuthorizationAppleIDProvider().createRequest()])
      controller.delegate = asking
      controller.presentationContextProvider = asking
      asking.controller = controller
      controller.performRequests()
    }
  }

  func authorizationController(
    controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization
  ) {
    guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
      let data = credential.authorizationCode, let code = String(data: data, encoding: .utf8)
    else {
      answer?.resume(throwing: ASAuthorizationError(.failed))
      answer = nil
      return
    }
    answer?.resume(returning: code)
    answer = nil
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
    if (error as? ASAuthorizationError)?.code == .canceled {
      answer?.resume(returning: nil)
    } else {
      answer?.resume(throwing: error)
    }
    answer = nil
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    if let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first {
      return window
    }
    // Asked only while the app shows the account page, so a scene is there.
    guard let scene = scenes.first else { preconditionFailure("No window scene to present in") }
    return ASPresentationAnchor(windowScene: scene)
  }
}
