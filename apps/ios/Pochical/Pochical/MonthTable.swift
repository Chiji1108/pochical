import PochicalDesign
import PochicalKit
import SwiftUI

/// A month of several of the person's calendars side by side
/// (spec/calendar.md, Calendars; /design's SideBySide): a row a day and a
/// column a calendar, drawn as a group's 一覧 draws its members, in the
/// person's own look. It is to look over: a day opens nothing. More than
/// the columns that fit scroll sideways under their names, the dates and
/// the first calendar's pinned. The month holding today opens on it, at
/// its top as 一覧 opens, and another on its 1st, again each time it is
/// turned to.
struct MonthTable: View {
  @Environment(\.english) private var english
  @Environment(\.look) private var look
  @Environment(\.themeColors) private var colors
  @Environment(Settings.self) private var settings
  let month: Day
  /// The person, with the calendars shown.
  let calendars: GroupMember
  let today: Day
  /// A tap on a calendar's name, while the names scroll with the rows; nil
  /// where they stand over the pages.
  let onName: ((CalendarID) -> Void)?
  @State private var position: ScrollPosition
  /// How far the rows are scrolled sideways, for the names over them, and
  /// whether they are, for the edge beside the pinned columns.
  @State private var sidewaysOffset = SidewaysOffset()
  @State private var scrolledSideways = false
  /// The page's width, laid out anew as the screen turns.
  @State private var viewWidth: CGFloat = 0

  init(
    month: Day, calendars: GroupMember, today: Day, onName: ((CalendarID) -> Void)?
  ) {
    self.month = month
    self.calendars = calendars
    self.today = today
    self.onName = onName
    _position = State(initialValue: Self.opening(month, today: today))
  }

  private static func opening(_ month: Day, today: Day) -> ScrollPosition {
    ScrollPosition(id: month == today.firstOfMonth ? today : month, anchor: .topLeading)
  }

  var body: some View {
    let sideways = onName != nil
    let drawing = DayDrawing(
      colors: colors, look: look, english: english, week: settings.device.week)
    VStack(spacing: 0) {
      if let onName {
        GroupDayHeader(
          members: [calendars], heads: .names(onTap: onName), offset: sidewaysOffset,
          edged: scrolledSideways
        )
        .padding(.horizontal, pinnedMargin)
      }
      ScrollView(sideways ? [.vertical, .horizontal] : .vertical) {
        LazyVStack(alignment: .leading, spacing: 0) {
          ForEach(month.daysOfMonth, id: \.self) { day in
            GroupDayRow(
              day: day, members: [calendars],
              sideways: sideways ? .scrolls(edged: scrolledSideways) : .fits, today: today,
              drawing: drawing
            )
            .equatable()
            // Each with its own margins, not the list's, so the day opened
            // on lies at the left edge, not a margin past it.
            .padding(.horizontal, pinnedMargin)
          }
        }
        .scrollTargetLayout()
        // As wide as its columns, and at least the page, its rows from the
        // leading edge under their names, as 一覧's are.
        .frame(
          width: sideways
            ? max(
              dayRowsWidth(columns: calendars.rows.count, english: english) + 2 * pinnedMargin,
              viewWidth)
            : nil,
          alignment: .leading)
        .padding(.bottom, 24)
      }
      // Made anew as it starts or stops scrolling sideways, as 一覧 is.
      .id(sideways)
      .scrollPosition($position, anchor: .topLeading)
      .scrollIndicators(.hidden, axes: .horizontal)
      .tellsSideways(sidewaysOffset, scrolled: $scrolledSideways)
      .onScrollGeometryChange(for: CGFloat.self) { $0.containerSize.width } action: {
        viewWidth = $1
      }
    }
    // Out of sight once turned away from, it goes back to where it opens,
    // so 今月 and a swipe back find today again.
    .onScrollVisibilityChange(threshold: 0.01) { inSight in
      if !inSight { position = Self.opening(month, today: today) }
    }
  }
}
