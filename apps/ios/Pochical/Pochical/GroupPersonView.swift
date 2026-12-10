import PochicalDesign
import PochicalKit
import SwiftUI

/// 1人ずつ (/design's PeoplePicker and PersonPager): one of the members'
/// rows at a time, picked from chips of them, its month in the same kind of
/// calendar as your own, swiped sideways a month at a time under the weekdays.
/// Shift names always show and days off are always lit, whatever the
/// viewer's look, so no list of their patterns is needed; a day you are
/// both off is framed. The month's みんな休み is under it.
struct GroupPersonView: View {
  @Environment(Settings.self) private var settings
  @Environment(\.dayCellHeight) private var cellHeight
  @Environment(\.themeColors) private var colors
  @Environment(\.look) private var look
  let members: [GroupMember]
  let groupID: String
  /// The viewer among the members, once known.
  let meID: String?
  /// The days a line of shifts changed names, dotted on the row it is of,
  /// which it opens on.
  let changed: ChangedDays?
  @Binding var picked: Day?
  let onTogether: (TogetherList) -> Void
  /// The row it shows, until picked the first that is not the viewer's;
  /// one no longer there leaves its member's first.
  @State private var rowID: MemberRow.ID?
  /// The month shown, from the swiped pages.
  @State private var month: Day?
  /// What a tap on a day does, for every day of the pages.
  @State private var pickDay = Handler<Day>()
  /// Where the pages are as a finger moves them, for the month's name.
  @State private var position = PagerPosition(pages: span)

  private static let span = 24

  init(
    members: [GroupMember], groupID: String, meID: String?, changed: ChangedDays? = nil,
    picked: Binding<Day?>, onTogether: @escaping (TogetherList) -> Void
  ) {
    self.members = members
    self.groupID = groupID
    self.meID = meID
    self.changed = changed
    _picked = picked
    self.onTogether = onTogether
    _rowID = State(initialValue: changed?.row)
    _month = State(initialValue: (changed?.first ?? Day.today).firstOfMonth)
  }

  var body: some View {
    let rows = members.rows
    let row =
      rows.first { $0.id == rowID } ?? rows.first { $0.member.userID == rowID?.userID }
      ?? rows.first { $0.member.userID != meID } ?? rows.first
    let shown = month ?? Day.today.firstOfMonth
    VStack(alignment: .leading, spacing: 12) {
      people(rows, picked: row)
      HStack {
        MonthTitleButton(
          month: shown, first: Day.today.firstOfMonth.addingMonths(-Self.span),
          last: Day.today.firstOfMonth.addingMonths(Self.span)
        ) { picked in
          month = picked
        } label: {
          RollingMonthTitle(position: position) {
            Day.today.firstOfMonth.addingMonths($0 - Self.span)
          }
          .foregroundStyle(colors.textPrimary)
        }
        Spacer()
        if shown != Day.today.firstOfMonth {
          TodayButton(unit: "月") {
            withAnimation(Springs.standard) { month = Day.today.firstOfMonth }
          }
        }
      }
      .frame(minHeight: Metrics.touch)
      .padding(.horizontal, 16)
      if let row {
        let marks = RowMarks(row, changed: changed, me: members.first { $0.userID == meID })
        VStack(spacing: 4) {
          WeekdayRow(week: settings.device.week)
          pager(row: row, marks: marks)
        }
        .padding(.horizontal, 16)
        if !marks.note.isEmpty {
          Text(marks.note)
            .font(.footnote)
            .foregroundStyle(colors.textTertiary)
            .padding(.horizontal, 20)
        }
      }
      together(in: shown)
        .padding(.horizontal, 16)
    }
    .handles(pickDay) { picked = picked == $0 ? nil : $0 }
  }

  /// The row of people, scrolled sideways once they outgrow it.
  private func people(_ rows: [MemberRow], picked: MemberRow?) -> some View {
    ScrollView(.horizontal) {
      HStack(spacing: 8) {
        ForEach(rows) { row in
          MemberRowChip(row: row, groupID: groupID, picked: row.id == picked?.id) {
            rowID = row.id
          }
        }
      }
      .padding(.horizontal, 16)
    }
    .scrollIndicators(.hidden)
    .accessibilityLabel("表示する人")
  }

  /// The row's months side by side, a swipe turning one.
  private func pager(row: MemberRow, marks: RowMarks) -> some View {
    let thisMonth = Day.today.firstOfMonth
    let months = (-Self.span...Self.span).map { thisMonth.addingMonths($0) }
    return ScrollView(.horizontal) {
      LazyHStack(spacing: 0) {
        ForEach(months, id: \.self) { month in
          grid(month, row: row, marks: marks)
            .containerRelativeFrame(.horizontal)
        }
      }
      .scrollTargetLayout()
    }
    .scrollTargetBehavior(.paging)
    .scrollPosition(id: $month)
    .onScrollGeometryChange(for: CGFloat.self) { geometry in
      geometry.contentOffset.x / max(geometry.containerSize.width, 1)
    } action: { _, pages in
      position.pages = pages
    }
    .scrollIndicators(.hidden)
    .frame(height: MonthPage.height(cell: cellHeight))
  }

  private func grid(_ month: Day, row: MemberRow, marks: RowMarks) -> some View {
    let weeks = monthWeeks(month, weekStart: settings.device.week.start)
    let last = month.addingMonths(1).adding(days: -1)
    let shown = row.calendar.shown(from: month, through: last)
    let framed = Together.days(of: marks.framed, from: month, through: last).days
    // Their marks in their own shape, with names and days off shown.
    var theirLook = look.drawing(row.member.markLook)
    theirLook.options = MarkOptions(.init(names: true, off: .highlight))
    return VStack(spacing: 4) {
      ForEach(weeks, id: \.self) { week in
        HStack(spacing: 4) {
          ForEach(week, id: \.self) { day in
            let outside = day.month != month.month
            let entry = shown[day]
            let pattern = entry.flatMap { row.calendar.patternsByID[$0.shift] }
            let bothOff = framed.contains(day)
            DayCell(
              day: day, entry: entry, note: nil, pattern: pattern, outside: outside,
              isToday: day == Day.today,
              isHoliday: day.holidayName != nil,
              colorsHoliday: settings.device.week.holiday, isSelected: day == picked,
              blankMeaning: row.calendar.blanks.blank(on: day),
              changed: !outside && marks.dotted.contains(day),
              onSelect: outside ? nil : pickDay
            )
            .overlay {
              if bothOff, day != picked {
                RoundedRectangle(cornerRadius: Radius.md)
                  .strokeBorder(colors.accentBorder, lineWidth: 1.5)
              }
            }
            .accessibilityValue(bothOff ? "自分も休み" : "")
          }
        }
      }
    }
    .environment(\.look, theirLook)
    .frame(maxHeight: .infinity, alignment: .top)
  }

  /// The month's みんな休み, which lists its days.
  private func together(in month: Day) -> some View {
    let days = month.daysOfMonth
    let together = Together.days(of: members, from: days[0], through: days[days.count - 1])
    let title = "\(month == Day.today.firstOfMonth ? "今月" : month.monthText)のみんな休み"
    return TogetherSummary(label: title, together: together) {
      onTogether(TogetherList(title: title, days: together.days))
    }
  }
}

/// The marks a row's days have in 1人ずつ beside their shifts.
private struct RowMarks {
  /// The days a line of shifts changed of this row names.
  var dotted: Set<Day> = []
  /// Whose days off together are framed, on a row of another's shifts:
  /// the viewer's and theirs.
  var framed: [GroupMember] = []

  init(_ row: MemberRow, changed: ChangedDays?, me: GroupMember?) {
    if let changed, changed.row == row.id { dotted = changed.days }
    if let me, me.id != row.member.id, me.countsDaysOff, row.calendar.ofShifts {
      framed = [me, row.member]
    }
  }

  /// What they mean, said under the month.
  var note: String {
    (dotted.isEmpty ? "" : "点のついた日は、変わった日です。")
      + (framed.isEmpty ? "" : "薄い枠の日は、自分も休みの日です。")
  }
}
