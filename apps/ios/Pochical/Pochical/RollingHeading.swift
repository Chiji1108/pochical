import PochicalDesign
import PochicalKit
import SwiftUI

/// Where the calendar's pages are, in pages from the first: 3.4 is four
/// tenths of the way from the fourth page to the fifth. Kept apart from
/// the screen's state so that only what follows the pages is drawn again
/// as they move.
@Observable final class PagerPosition {
  var pages: CGFloat

  init(pages: Int) {
    self.pages = CGFloat(pages)
  }
}

/// The year over the month, as /design's MonthName: while the pages move,
/// by a finger or on their own, each rolls within its own line toward the
/// month coming in, the next coming up from below and the one before down
/// from above, and the year rolls only when it changes. With reduced
/// motion they just change.
struct MonthName: View {
  @Environment(\.english) private var english
  @Environment(\.themeColors) private var colors
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let position: PagerPosition
  /// The month the page at an index shows.
  let monthAt: (Int) -> Day
  /// シフトの期間: with one, a page is named by its days rather than its
  /// month (spec/calendar.md, The shift period): its first large, 10/15,
  /// its last after it as small as 月, 〜11/14.
  var period = ShiftPeriod()
  /// Which calendar the month is of, small after the year (spec/calendar.md,
  /// Calendars), cut short past its room; none where nothing says so.
  var calendar: String?

  var body: some View {
    let at = position.pages
    let page = Int(at.rounded())
    // From the nearest page, so a month comes in whole as its page lands.
    let share = reduceMotion ? 0 : at - CGFloat(page)
    let month = monthAt(page)
    let coming = share > 0 ? monthAt(page + 1) : share < 0 ? monthAt(page - 1) : month
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 0) {
        RollingText(text: year(month), coming: year(coming), share: share)
        if let calendar {
          Text(" · \(calendar)").lineLimit(1)
        }
      }
      .font(.system(size: 11))
      .foregroundStyle(colors.textTertiary)
      HStack(alignment: .firstTextBaseline, spacing: 4) {
        if period.byPeriod {
          // English months a letter at a time, as a month's name rolls.
          rolling(first(month), coming: first(coming), share: share)
            .font(.system(size: 36, weight: .semibold))
          rolling(last(month), coming: last(coming), share: share)
            .font(.system(size: 14, weight: .medium))
        } else if english {
          // A lettered calendar's month, lower case and cut short: sep.
          RollingLetters(text: month.headingMonth, coming: coming.headingMonth, share: share)
            .font(.system(size: 36, weight: .semibold))
        } else {
          RollingText(text: String(month.month), coming: String(coming.month), share: share)
            .font(.system(size: 36, weight: .semibold))
          Text("月")
            .font(.system(size: 14, weight: .medium))
        }
      }
      .foregroundStyle(colors.textPrimary)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(period.byPeriod ? period.page(month).fullText : month.yearMonthText)
    .accessibilityAddTraits(.isHeader)
  }

  /// The year over the name, each of a period's when it runs into the
  /// next.
  private func year(_ month: Day) -> String {
    let page = period.page(month)
    return page.first.year == page.last.year
      ? String(page.first.year) : "\(page.first.year) – \(page.last.year)"
  }

  @ViewBuilder private func rolling(_ text: String, coming: String, share: CGFloat) -> some View {
    if english {
      RollingLetters(text: text, coming: coming, share: share)
    } else {
      RollingText(text: text, coming: coming, share: share)
    }
  }

  /// A period's day as the heading writes it: 10/15, or oct. 15.
  private func dayName(_ day: Day) -> String {
    english ? "\(day.headingMonth) \(day.day)" : day.slashText
  }

  private func first(_ month: Day) -> String {
    dayName(period.page(month).first)
  }

  private func last(_ month: Day) -> String {
    "\(english ? " – " : "〜")\(dayName(period.page(month).last))"
  }
}

/// A month and its year on one line, 2026年9月, rolling as MonthName does
/// while the pages move (/design's MonthRow under 1人ずつ).
struct RollingMonthTitle: View {
  @Environment(\.english) private var english
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let position: PagerPosition
  let monthAt: (Int) -> Day

  var body: some View {
    let at = position.pages
    let page = Int(at.rounded())
    let share = reduceMotion ? 0 : at - CGFloat(page)
    let month = monthAt(page)
    let coming = share > 0 ? monthAt(page + 1) : share < 0 ? monthAt(page - 1) : month
    HStack(alignment: .firstTextBaseline, spacing: 0) {
      if english {
        // September 2026
        RollingLetters(
          text: month.monthTitle(english: true), coming: coming.monthTitle(english: true),
          share: share)
        Text(" ")
        RollingText(text: String(month.year), coming: String(coming.year), share: share)
      } else {
        RollingText(text: String(month.year), coming: String(coming.year), share: share)
        Text("年")
        RollingText(text: String(month.month), coming: String(coming.month), share: share)
        Text("月")
      }
    }
    .font(.title3.bold())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(month.yearMonthText)
    .accessibilityAddTraits(.isHeader)
  }
}

/// A name rolling within its own line toward `coming`, `share` of the way
/// to its page (-0.5 to 0.5; toward the next above 0). Half way, the next
/// page's name takes its place, half rolled in, so the roll runs on
/// without a break. Its width goes along from the one name's to the
/// other's, so what follows it (月) moves over as it rolls.
struct RollingText: View {
  let text: String
  let coming: String
  let share: CGFloat

  var body: some View {
    let moving = coming == text ? 0 : share
    BlendedWidth(share: abs(moving)) {
      Text(text)
        .fixedSize()
        .visualEffect { content, proxy in
          content.offset(y: -moving * proxy.size.height)
        }
        .opacity(1 - abs(moving))
      if moving != 0 {
        Text(coming)
          .fixedSize()
          .visualEffect { content, proxy in
            content.offset(y: ((moving > 0 ? 1 : -1) - moving) * proxy.size.height)
          }
          .opacity(abs(moving))
      }
    }
    // Within its own line, while a wider name can still show whole.
    .mask { Rectangle().padding(.horizontal, -24) }
  }
}

/// An English month's name rolling a letter at a time, as /design's
/// RollingName with `letters`: each letter starts a little after the one
/// before, all done as the page lands. Every letter's place rolls, one
/// repeated from the other name too. Numbers and Japanese months roll
/// whole (RollingText), as /design's do.
struct RollingLetters: View {
  let text: String
  let coming: String
  /// As RollingText's: from the nearest page, -0.5 to 0.5.
  let share: CGFloat

  /// How much later each letter starts, of the whole roll.
  private static let lag: CGFloat = 0.08
  /// The most letters an English month has, as sep., so short names keep
  /// the same pace.
  private static let longest = 4

  var body: some View {
    // From the earlier page's name to the later one's, `turned` of the
    // way, whichever page is nearer now.
    let (from, to, turned) =
      share >= 0 ? (text, coming, share) : (coming, text, 1 + share)
    // Laid out a letter at a time at rest too, so the name does not shift
    // as it starts or stops rolling (letters apart lose the word's kerning).
    let first = Array(from)
    let second = Array(to)
    let places = max(first.count, second.count)
    let span = 1 - CGFloat(max(places, Self.longest) - 1) * Self.lag
    HStack(spacing: 0) {
      ForEach(0..<places, id: \.self) { index in
        LetterRoll(
          from: index < first.count ? String(first[index]) : "",
          to: index < second.count ? String(second[index]) : "",
          turned: from == to ? 0 : min(max((turned - CGFloat(index) * Self.lag) / span, 0), 1))
      }
    }
  }
}

/// One letter's place rolling from `from` to `to`, `turned` of the way:
/// the one going up and out, the other coming up from below.
private struct LetterRoll: View {
  let from: String
  let to: String
  let turned: CGFloat

  var body: some View {
    BlendedWidth(share: turned) {
      Text(from)
        .fixedSize()
        .visualEffect { content, proxy in content.offset(y: -turned * proxy.size.height) }
        .opacity(1 - turned)
      Text(to)
        .fixedSize()
        .visualEffect { content, proxy in content.offset(y: (1 - turned) * proxy.size.height) }
        .opacity(turned)
    }
    .mask { Rectangle().padding(.horizontal, -24) }
  }
}

/// A name crossfading in place toward `coming`, `share` of the way to its
/// page as RollingText's, its width going along: for the small names
/// under a heading that rolls (今月のお休み), so the screen does not move
/// everywhere at once (/design's RollingName with `fade`).
struct FadingText: View {
  let text: String
  let coming: String
  let share: CGFloat

  var body: some View {
    let moving = coming == text ? 0 : abs(share)
    BlendedWidth(share: moving) {
      Text(text)
        .fixedSize()
        .opacity(1 - moving)
      if moving != 0 {
        Text(coming)
          .fixedSize()
          .opacity(moving)
      }
    }
  }
}

/// Its first view's width going to its second's by `share`, both laid at
/// its leading edge.
private struct BlendedWidth: Layout {
  var share: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    guard let first = sizes.first else { return .zero }
    let second = sizes.count > 1 ? sizes[1] : first
    return CGSize(
      width: first.width + (second.width - first.width) * share,
      height: max(first.height, second.height))
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    for subview in subviews {
      subview.place(at: bounds.origin, anchor: .topLeading, proposal: .unspecified)
    }
  }
  /// The first view's baseline, so what stands beside it on its line
  /// stays put as the second rolls in.
  func explicitAlignment(
    of guide: VerticalAlignment, in bounds: CGRect, proposal: ProposedViewSize,
    subviews: Subviews, cache: inout ()
  ) -> CGFloat? {
    subviews.first.map { bounds.minY + $0.dimensions(in: .unspecified)[guide] }
  }
}

/// The way back to this month or week, as /design's TodayCorner: out of
/// sight on its page, it fades in as the pages leave it and out as they
/// are brought back, following them.
struct TodayFade<Content: View>: View {
  let position: PagerPosition
  /// The page of this month, or of this week.
  let todayPage: Int
  /// One of a group of buttons on one piece of glass: it takes no room out
  /// of sight, the glass growing around it as it comes.
  var grouped = false
  @ViewBuilder let content: Content

  var body: some View {
    let away = min(abs(position.pages - CGFloat(todayPage)), 1)
    Group {
      if grouped {
        BlendedWidth(share: 1 - away) {
          content
          Color.clear.frame(width: 0, height: 0)
        }
        // What is cut off is out of reach too, the button beside it being
        // there.
        .clipped()
        .contentShape(.rect)
      } else {
        content
      }
    }
    .opacity(away)
    // Out of sight, it is out of reach too.
    .allowsHitTesting(away > 0)
    .accessibilityHidden(away == 0)
  }
}
