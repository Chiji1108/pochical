import PochicalDesign
import SwiftUI

/// Words said over the screen for a moment, as a toast is: a newer one
/// takes the place of one still showing, with a moment of its own, and
/// the older one's time is let go so it takes nothing away.
@MainActor @Observable final class Notice {
  private(set) var words: String?
  @ObservationIgnored private var going: Task<Void, Never>?

  func say(_ words: String) {
    going?.cancel()
    withAnimation { self.words = words }
    going = Task {
      do { try await Task.sleep(for: .seconds(2.5)) } catch { return }
      withAnimation { self.words = nil }
    }
  }
}

/// A notice over the screen for a moment, as a toast is.
struct NoticeCapsule: View {
  @Environment(\.themeColors) private var colors
  let words: String

  var body: some View {
    Text(words)
      .font(.footnote)
      .foregroundStyle(colors.inverseText)
      .multilineTextAlignment(.center)
      // All of it, in as many lines as it takes, whatever height what it
      // is laid over has: the chat's has none (UnderPins).
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, 16)
      .padding(.vertical, 10)
      .background(colors.inverseBackground, in: Capsule())
      .padding(.top, 8)
      .padding(.horizontal, 16)
      .accessibilityAddTraits(.isStaticText)
      // Said as it comes, as VoiceOver would not read it otherwise.
      .onChange(of: words, initial: true) {
        AccessibilityNotification.Announcement(words).post()
      }
  }
}

/// A notice coming down from the top and fading, as it goes; fading
/// alone with motion reduced.
private struct ComesAsNotice: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func body(content: Content) -> some View {
    content.transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .top)))
  }
}

extension View {
  /// Comes and goes as a notice over the screen does (ComesAsNotice).
  func comesAsNotice() -> some View {
    modifier(ComesAsNotice())
  }
}
