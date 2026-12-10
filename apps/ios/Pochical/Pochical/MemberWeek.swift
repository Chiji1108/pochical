import PochicalDesign
import PochicalKit
import SwiftUI

/// Today and the six days after it, as the hub shows everyone's shifts, so
/// a weekend is always in sight.
func upcomingWeek() -> [Day] {
  let today = Day.today
  return (0..<7).map { today.adding(days: $0) }
}

/// How far ahead the hub looks for the next day everyone is off.
let nextTogetherDays = 60

/// The width of the members' faces beside a week, as /design's columns:
/// room around a face on the hub's card and more on the month's blocks,
/// so none touches the block's edge.
private func facesWidth(compact: Bool) -> CGFloat {
  compact ? 28 : 34
}

/// The weekdays over a group's weeks, from the day the week starts on, or
/// over `days` each its own, as the hub's run from today.
struct GroupWeekdays: View {
  @Environment(\.english) private var english
  @Environment(Settings.self) private var settings
  @Environment(\.themeColors) private var colors
  /// Over the hub's card, beside its narrower faces.
  var compact = false
  var days: [Day]?

  var body: some View {
    let week = settings.device.week
    HStack(spacing: 0) {
      Color.clear.frame(width: facesWidth(compact: compact), height: 1)
      ForEach(0..<7, id: \.self) { index in
        let weekday = days.map { $0[index].weekday } ?? week.weekday(atColumn: index)
        // Run from today, a column's letter could not tell T from T.
        Text(
          days.map { $0[index].weekdayHead(english: english) }
            ?? Day.weekdayLetter(weekday, english: english)
        )
        .font(.system(size: 10))
          .foregroundStyle(colors.color(week.tone(weekday), plain: colors.textQuaternary))
          .frame(maxWidth: .infinity)
      }
    }
    .accessibilityHidden(true)
  }
}

/// A week of a group's shifts (/design's WeekBlock): its dates across,
/// then each of the members' rows, their face and each day's mark. A day
/// off is on its tile, a day everyone is off (みんな休み) one band down its
/// column, date and all, and the picked day framed the same way. Each
/// member's marks are in their own shape, in the viewer's colors.
struct GroupWeek: View, @MainActor Equatable {
  let days: [Day]
  let members: [GroupMember]
  /// The month the week is shown under; its other days are faded.
  var month: Day?
  var picked: Day?
  /// Picks a day, to show everyone's that day; nil leaves days alone.
  var onPick: Handler<Day>?
  /// The hub's card draws its rows tighter.
  var compact = false
  /// Today in the accent; not where it is always the first column.
  var marksToday = true
  /// Today as the week is made, so a week left as it was still moves
  /// today's mark once a new day has come and the list is made again.
  var today = Day.today
  let drawing: DayDrawing

  /// What the week shows, and how: a week the same as before is not made
  /// again as the list around it changes, the members' days read anew
  /// each time. `onPick` is the page's own, the same throughout.
  static func == (a: GroupWeek, b: GroupWeek) -> Bool {
    a.days == b.days && a.members == b.members && a.month == b.month && a.picked == b.picked
      && a.onPick === b.onPick && a.compact == b.compact && a.marksToday == b.marksToday
      && a.today == b.today && a.drawing == b.drawing
  }

  private var colors: ThemeColors { drawing.colors }

  var body: some View {
    let rows = members.rows
    let shown = rows.map { $0.calendar.shown(from: days[0], through: days[6]) }
    let together = Set(Together.days(of: members, from: days[0], through: days[6]).days)
    HStack(alignment: .top, spacing: 0) {
      VStack(spacing: 0) {
        Color.clear.frame(height: dateHeight)
        ForEach(rows) { row in
          MemberAvatar(
            name: row.member.name, photoID: row.member.photoID, size: compact ? 20 : 24,
            userID: row.member.userID)
            .opensLegend(of: row)
            .frame(height: rowHeight)
            .accessibilityLabel(row.spokenName)
        }
      }
      .frame(width: facesWidth(compact: compact))
      ForEach(days, id: \.self) { day in
        let column = VStack(spacing: 0) {
          // A month's 1st says its month, where the week runs into it.
          Text(day.day == 1 && day != days[0] ? day.slashText : "\(day.day)")
            .font(.system(size: 11, weight: marksToday && day == today ? .heavy : .semibold))
            .foregroundStyle(dateColor(day, today: today))
            .frame(height: dateHeight)
          ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
            let entry = shown[index][day]
            let pattern = entry.flatMap { row.calendar.patternsByID[$0.shift] }
            let change = entry.flatMap {
              timeChange(start: $0.start, end: $0.end, standard: pattern?.time)
            }
            cell(
              pattern, blank: row.calendar.blanks.blank(on: day), change: change,
              tiled: pattern?.countsAsOff == true && !together.contains(day))
              .marks(drawnAs: row.member.markLook)
          }
        }
        .frame(maxWidth: .infinity)
        // みんな休み: the day's tiles joined down the column.
        .background {
          if together.contains(day) {
            RoundedRectangle(cornerRadius: Radius.sm)
              .fill(colors.accentContainer)
              .padding(.horizontal, 3)
          }
        }
        .overlay {
          if day == picked {
            RoundedRectangle(cornerRadius: Radius.sm)
              .strokeBorder(colors.accentDefault, lineWidth: 1.5)
              .padding(.horizontal, 3)
          }
        }
        .opacity(month.map { $0.month == day.month } ?? true ? 1 : 0.35)
        .contentShape(.rect)
        // One element saying the whole day, who has which shift included
        // (spec/shift-patterns.md, Screen readers).
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken(day, rows: rows, shown: shown, together: together.contains(day)))
        .accessibilityInputLabels(["\(day.day)日", day.monthDayText])
        .accessibilityAddTraits(day == picked ? .isSelected : [])
        if let onPick {
          Button { onPick(day) } label: { column }
            .buttonStyle(.plain)
        } else {
          column
        }
      }
    }
  }

  private func spoken(_ day: Day, rows: [MemberRow], shown: [[Day: DayEntry]], together: Bool)
    -> String
  {
    spokenGroupDay(
      day, isToday: day == today, holiday: day.holidayName, together: together,
      shifts: rows.enumerated().map { index, row in
        let entry = shown[index][day]
        let pattern = entry.flatMap { row.calendar.patternsByID[$0.shift] }
        return SpokenShift(
          member: row.spokenName, pattern: pattern?.name,
          blank: row.calendar.blanks.blank(on: day),
          change: entry.flatMap {
            timeChange(start: $0.start, end: $0.end, standard: pattern?.time)
          })
      })
  }

  /// Today in the accent; else Sundays, Saturdays and holidays in their
  /// colors as the calendar has them.
  private func dateColor(_ day: Day, today: Day) -> Color {
    if marksToday, day == today {
      return colors.accentDefault
    }
    let tone = drawing.week.tone(day.weekday, holiday: day.holidayName != nil)
    return colors.color(tone, plain: colors.textPrimary)
  }

  private var dateHeight: CGFloat { compact ? 24 : 26 }
  private var rowHeight: CGFloat { compact ? 26 : 30 }

  /// A member's shift on the day, else a dot where it is not entered, 休み
  /// in quiet words for a blank day off, nothing for a calendar of plans'
  /// (spec/calendar.md, Days left blank).
  private func cell(_ pattern: Pattern?, blank: Blank, change: TimeChange?, tiled: Bool)
    -> some View
  {
    // A stack keeps its row's height with nothing in it.
    ZStack {
      if let pattern {
        ShiftMark(pattern: pattern, size: 18, change: change)
      } else if blank == .unentered {
        Circle().fill(colors.fillSecondary).frame(width: 6, height: 6)
      } else if let words = blank.words {
        Text(words)
          .font(.system(size: 9))
          .foregroundStyle(colors.textDisabled)
          .lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, minHeight: rowHeight, maxHeight: rowHeight)
    .background {
      if tiled {
        RoundedRectangle(cornerRadius: Radius.sm)
          .fill(colors.accentContainer)
          .padding(.horizontal, 3)
          .padding(.vertical, 2)
      }
    }
  }
}

/// In place of a group's tables while no one shows it a calendar: on the
/// hub's card and the month's page alike (spec/shift-patterns.md, Calendars
/// in a group).
struct NoCalendarShown: View {
  @Environment(\.themeColors) private var colors

  var body: some View {
    Text("まだ誰もカレンダーを見せていません")
      .font(.subheadline)
      .foregroundStyle(colors.textSecondary)
      .multilineTextAlignment(.center)
      .padding(16)
      .frame(maxWidth: .infinity)
  }
}

/// The next seven days for everyone in the group on the hub's card
/// (/design's MemberTable, compact), then the next day everyone is off.
struct MemberWeek: View {
  @Environment(\.english) private var english
  @Environment(Settings.self) private var settings
  @Environment(\.themeColors) private var colors
  @Environment(\.look) private var look
  let members: [GroupMember]
  /// Opens the group's month, on a day when one is given.
  let onOpen: (Day?) -> Void

  var body: some View {
    VStack(spacing: 4) {
      if members.showNoCalendar {
        NoCalendarShown()
      } else {
        week
        next(today: Day.today)
      }
    }
    // Only a frame on the screen's own ground: the card's ground is lifted
    // in dark mode, where the week would float.
    .padding(EdgeInsets(top: 8, leading: 4, bottom: 12, trailing: 8))
    .background(colors.backgroundBase, in: RoundedRectangle(cornerRadius: Radius.xxl))
    .overlay(RoundedRectangle(cornerRadius: Radius.xxl).strokeBorder(colors.separator))
  }

  private var week: some View {
    let days = upcomingWeek()
    return Button {
      onOpen(nil)
    } label: {
      VStack(spacing: 4) {
        GroupWeekdays(compact: true, days: days)
        GroupWeek(
          days: days, members: members, compact: true, marksToday: false, drawing: drawing
        )
        .equatable()
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    // Its days are read one at a time, each with who has which shift;
    // 月で見る by the heading opens the month for a screen reader.
    .accessibilityElement(children: .contain)
  }

  /// What the days are drawn with, for the rows and weeks to compare.
  private var drawing: DayDrawing {
    DayDrawing(colors: colors, look: look, english: english, week: settings.device.week)
  }

  /// 次のみんな休み: the first day from today, within `nextTogetherDays`,
  /// everyone is off, which opens on the month; else なし, or 未入力の日あり
  /// when days someone has not entered may yet be one.
  @ViewBuilder private func next(today: Day) -> some View {
    let ahead = Together.days(
      of: members, from: today, through: today.adding(days: nextTogetherDays - 1))
    let next = ahead.days.first
    // Days someone has not entered may yet be one, so it does not say
    // there are none.
    let label = next.map { "\($0.fullText)・\(fromToday($0, today: today))" }
      ?? (ahead.unsure ? "未入力の日あり" : "なし")
    let row = HStack(spacing: 8) {
      Text("次のみんな休み")
        .foregroundStyle(colors.textSecondary)
      Spacer()
      Text(label)
        .fontWeight(.semibold)
        .foregroundStyle(next == nil ? colors.textTertiary : colors.accentDefault)
      if next != nil {
        Image(systemName: "chevron.right")
          .imageScale(.small)
          .foregroundStyle(colors.textQuaternary)
      }
    }
    .font(.footnote)
    .padding(EdgeInsets(top: 12, leading: 12, bottom: 2, trailing: 8))
    .overlay(alignment: .top) {
      Rectangle().fill(colors.separator).frame(height: 1)
    }
    .padding(.top, 2)
    if let next {
      Button { onOpen(next) } label: { row.contentShape(.rect) }
        .buttonStyle(.plain)
    } else {
      row.accessibilityElement(children: .combine)
    }
  }

  /// How far a day is from today, the way people say it: 今日, 明日, 3日後.
  private func fromToday(_ day: Day, today: Day) -> String {
    switch day.days(since: today) {
    case 0: "今日"
    case 1: "明日"
    case let count: "\(count)日後"
    }
  }
}

