import Foundation
import PochicalDesign

// What the home and lock screen widgets show, worked out ahead of time
// (spec/widgets.md; /design's widgetEntry in packages/prototype/src/lib/design-widgets.ts):
// WidgetKit's TimelineEntry draws only from this, never from the person's
// database. How each field is worked out is pinned by spec/vectors/widgets.json.

/// One day of a widget's entry.
public struct WidgetDay: Hashable, Sendable {
  public var date: Day
  public var tone: DayTone
  /// A national holiday while 祝日 coloring is on: the one date a grid of
  /// days colors, Sundays and Saturdays being colored in the weekdays.
  public var holiday: Bool
  /// The day's pattern, absent where nothing is entered.
  public var pattern: Pattern?
  /// What a day with no pattern is (spec/widgets.md, `blank`): not
  /// entered, shown 予定なし or a dash; a day off left blank; or a plans
  /// calendar's day with nothing on it. Nil on a day with one.
  public var blank: Blank?
  /// A day off (休み, 有休), drawn on its tile as the calendar does, or a
  /// blank day off.
  public var off: Bool
  /// "9:00 – 18:00", for a shift with a time: read aloud, not shown.
  public var time: String?
  /// The day's own start and end, else its pattern's, "HH:MM", for a shift
  /// with hours: いまのシフト counts by them.
  public var hours: ShiftTime?
  /// What is shown instead, only on a day whose hours differ from its
  /// pattern's: 早出 7:00〜, 残業 〜20:00, or the hours alone.
  public var change: String?
  /// 早出 and 残業, drawn on the mark's corners.
  public var timeChange: TimeChange?
  /// Whether the day has a memo, which the calendar's stroke says. Its
  /// words never come into an entry, nor do the day's people.
  public var noted: Bool
}

/// A shift with hours as a stretch of the clock: from its day's start to
/// its end, the next day where the end comes at or before the start.
public struct WidgetSpan: Hashable, Sendable {
  public var day: WidgetDay
  public var start: Date
  public var end: Date
}

/// いまのシフト at `at`: the shift on, else the next with hours, as far as
/// widgetRules.shiftLookaheadDays. Days off and shifts without hours are
/// time off. `refresh` is when the entry is made again.
public struct WidgetNow: Hashable, Sendable {
  public var at: Date
  public var on: WidgetSpan?
  public var next: WidgetSpan?
  /// Whole days to the next shift's day, when it is more than
  /// countdownHours away; within them the words count down instead.
  public var nextInDays: Int?
  public var refresh: Date
}

/// Why no day off is ahead.
public enum WidgetNoOff: Hashable, Sendable {
  case notEntered
  case waiting([String])
  case apart
  /// Set to a group the person is alone in: no day off is shared.
  case alone
  /// Set to a group whose others show no calendar of shifts, which alone
  /// count days off: none is shared.
  case uncounted
}

/// 次の休み: whether today is off, and the next day off after it, as far
/// as days are entered; with someone picked, only days all are off.
public struct WidgetOffs: Hashable, Sendable {
  public var today: Bool
  public var next: (day: WidgetDay, inDays: Int)? {
    nextDay.map { ($0, nextInDays ?? 0) }
  }
  var nextDay: WidgetDay?
  var nextInDays: Int?
  /// Only when nothing is ahead, today included.
  public var none: WidgetNoOff?

  /// The day 次の休み opens, by how many days on it is: today on a day
  /// off, else the next day off, else today with none ahead
  /// (spec/widgets.md, Opening the app; spec/shortcuts.md).
  public var opensInDays: Int {
    today ? 0 : next?.inDays ?? 0
  }
}

/// Someone a widget is set to, by name, with whether they are off on a
/// day, a blank day off among them, nil where they have not entered it.
public struct WidgetPerson: Sendable {
  public var name: String
  /// Whether their days count toward days off together: a group's みんな休み
  /// leaves out someone who shows it no calendar of shifts.
  public var sharesDaysOff: Bool
  public var offOn: @Sendable (Day) -> Bool?

  public init(
    name: String, sharesDaysOff: Bool = true, offOn: @escaping @Sendable (Day) -> Bool?
  ) {
    self.name = name
    self.sharesDaysOff = sharesDaysOff
    self.offOn = offOn
  }
}

public struct WidgetEntry: Sendable {
  /// When the entry is for, a new one each day at midnight.
  public var date: Day
  public var now: WidgetNow
  /// The person has entered no day at all yet: the widgets then say where
  /// their days will come from.
  public var nothingEntered: Bool
  public var today: WidgetDay
  public var offs: WidgetOffs
  /// Today and the six days after it.
  public var upcoming: [WidgetDay]
  /// This week and the next, from the person's week start.
  public var twoWeeks: [WidgetDay]
  /// Today's month.
  public var month: WidgetMonth
  /// The month after: カレンダー's extra large shows it beside or under
  /// this one.
  public var nextMonth: WidgetMonth
  /// Who the widget is set to, as it shows them.
  public var with: WidgetWith?
  /// これから set to someone: their days beside the person's.
  public var pair: WidgetPair?
  /// The group of someone picked whom the person or they have left: the
  /// widget asks for them to be picked again.
  public var pickAgain: String?
  /// The person's calendar it is of, which its days open the app on
  /// (spec/widgets.md, Opening the app).
  public var calendarID: CalendarID
}

/// A month as the calendar lays it out.
public struct WidgetMonth: Sendable {
  /// Its first day.
  public var first: Day
  /// Whole weeks covering it, from the person's week start.
  public var weeks: [[WidgetDay]]

  /// The month `first` begins, each day drawn by `day`.
  init(_ first: Day, week: DeviceSettings.Week, day: (Day) -> WidgetDay) {
    self.first = first
    weeks = monthWeeks(first, weekStart: week.start).map { $0.map(day) }
  }
}

/// Someone or a group a widget is set to, by the name and picture they
/// have in the group they were picked under.
public struct WidgetWith: Hashable, Sendable {
  public enum Kind: Hashable, Sendable { case person, group }
  public var kind: Kind
  public var name: String
  public var groupID: String
  /// A person's photo in the group; empty for none.
  public var photoID = ""
  /// A group's mark.
  public var mark = GroupMarkValue()
}

/// これから's days beside someone's: theirs under each of the person's.
public struct WidgetPair: Sendable {
  public var with: WidgetWith
  /// The person's own name and photo in that group.
  public var me: WidgetWith
  /// One for each of `upcoming`.
  public var days: [WidgetPairDay]
  /// The shape they draw their marks in, as the group's tables draw them.
  public var theirLook: MarkLook?
}

public struct WidgetPairDay: Sendable {
  /// Their day, nil where they have not entered it; a blank day off or of
  /// plans has its `blank`.
  public var theirs: WidgetDay?
  /// Both are off: one band down the column.
  public var together: Bool
}

/// Who a widget is set to, with what the group holds of their days.
public struct WidgetCompanion: Sendable {
  public var with: WidgetWith
  /// Whose days count with the person's: the one picked, or the rest of
  /// the group.
  public var people: [GroupMember]
  /// The person as that group has them.
  public var me: WidgetWith
}

extension WidgetDay {
  /// A day as the calendar shows it, from what it holds and its pattern,
  /// a blank one by what `blanks` says it is.
  public init(
    _ date: Day, entry: DayEntry?, pattern: Pattern?, noted: Bool, week: DeviceSettings.Week,
    holiday isHoliday: Bool, blanks: BlankDays = .unentered
  ) {
    let shown = entry.flatMap { _ in pattern }
    let standard = shown?.time
    let moved = PochicalKit.timeChange(start: entry?.start, end: entry?.end, standard: standard)
    let hours = standard.map {
      ShiftTime(start: entry?.start ?? $0.start, end: entry?.end ?? $0.end)
    }
    let time = hours.map { widgetHoursText($0.start, $0.end) }
    self.date = date
    self.holiday = week.holiday && isHoliday
    tone = week.tone(date.weekday, holiday: isHoliday)
    self.pattern = shown
    blank = shown == nil ? blanks.blank(on: date) : nil
    off = blanks.isOff(shown, on: date)
    self.time = time
    self.hours = hours
    change = time.flatMap { widgetChange($0, moved: moved) }
    timeChange = moved
    self.noted = noted
  }
}

/// Hours as the widgets read them aloud: 9:00 – 18:00, a leading zero
/// dropped from the hour, 翌 before an end at or before the start.
public func widgetHoursText(_ start: String, _ end: String) -> String {
  let trim = { (time: String) in time.hasPrefix("0") ? String(time.dropFirst()) : time }
  return "\(trim(start)) – \(end <= start ? "翌" : "")\(trim(end))"
}

/// A day's changed hours in words, from its time and how it moved: 早出
/// 7:00〜, 残業 〜20:00, or the hours alone where both moved, so they keep
/// to one line; the mark's corners say 早出 and 残業.
public func widgetChange(_ time: String, moved: TimeChange?) -> String? {
  guard let moved else { return nil }
  let parts = time.components(separatedBy: " – ")
  let start = parts.first ?? ""
  let end = parts.count > 1 ? parts[1] : ""
  if moved.early != moved.late {
    return moved.early ? "早出 \(start)〜" : "残業 〜\(end)"
  }
  return "\(start)〜\(end)"
}

/// What changed, short enough for a column of これから on one line: the new
/// start for 早出, the new end for 残業, else both ends.
public func widgetColumnHours(_ day: WidgetDay) -> String? {
  guard let time = day.time, day.change != nil else { return nil }
  let parts = time.components(separatedBy: " – ")
  let start = parts.first ?? ""
  let end = parts.count > 1 ? parts[1] : ""
  let early = day.timeChange?.early ?? false
  let late = day.timeChange?.late ?? false
  if early && !late { return "\(start)〜" }
  if late && !early { return "〜\(end)" }
  return "\(start)〜\(end)"
}

/// Those words for a column they do not fit even shrunk to 8pt: without
/// their :00 (7〜20).
public func widgetWithoutWholeHours(_ words: String) -> String {
  words.replacingOccurrences(of: ":00", with: "")
}

/// The clock time on a day, in the device's time zone.
func clock(_ day: Day, _ time: String, calendar: Calendar) -> Date {
  let parts = time.split(separator: ":").compactMap { Int($0) }
  return day.date(at: (parts.first ?? 0) * 60 + (parts.dropFirst().first ?? 0), in: calendar)
}

/// A working day's shift as a stretch of the clock; none for a day off or
/// a shift without hours.
func span(of day: WidgetDay, calendar: Calendar) -> WidgetSpan? {
  guard !day.off, let hours = day.hours else { return nil }
  let start = clock(day.date, hours.start, calendar: calendar)
  var end = clock(day.date, hours.end, calendar: calendar)
  if end <= start {
    end = clock(day.date.adding(days: 1), hours.end, calendar: calendar)
  }
  return WidgetSpan(day: day, start: start, end: end)
}

/// いまのシフト at `at`, `dayAt` giving each day by how many days it is
/// from today: yesterday's shift may still be on past midnight.
public func widgetNow(at: Date, today: Day, calendar: Calendar, dayAt: (Int) -> WidgetDay)
  -> WidgetNow
{
  let spans = (-1...Widgets.shiftLookaheadDays).compactMap {
    span(of: dayAt($0), calendar: calendar)
  }
  let on = spans.first { $0.start <= at && at < $0.end }
  let next = spans.first { $0.start > at }
  let midnight = clock(today.adding(days: 1), "00:00", calendar: calendar)
  let countdown = TimeInterval(Widgets.countdownHours * 3600)
  var turns = [midnight, on?.end, next?.start].compactMap(\.self)
  if let next { turns.append(next.start.addingTimeInterval(-countdown)) }
  let refresh = turns.filter { $0 > at && $0 < midnight }.min() ?? midnight
  let far = next.map { $0.start.timeIntervalSince(at) > countdown } ?? false
  return WidgetNow(
    at: at, on: on, next: next,
    nextInDays: far ? next.map { $0.day.date.days(since: today) } : nil, refresh: refresh)
}

/// 次の休み from today, `dayAt` giving each day by how many days on it is,
/// with `people` those the widget is set to; `group` when it is set to a
/// group, which leaves out those who show no calendar of shifts, as the
/// group's みんな休み does, and with no one else counted in it shares no day
/// off, as the group's own screens show no みんな休み for one member. A blank day off
/// counts as off, the person's and theirs alike, as their groups read
/// them, so the widget and the group's 次のみんな休み agree.
public func widgetOffs(
  today: WidgetDay, people: [WidgetPerson], group: Bool = false, dayAt: (Int) -> WidgetDay
) -> WidgetOffs {
  if group && people.isEmpty {
    return WidgetOffs(today: false, nextDay: nil, nextInDays: nil, none: .alone)
  }
  let people = group ? people.filter(\.sharesDaysOff) : people
  if group && people.isEmpty {
    return WidgetOffs(today: false, nextDay: nil, nextInDays: nil, none: .uncounted)
  }
  func theirs(_ day: WidgetDay) -> [Bool?] { people.map { $0.offOn(day.date) } }
  func mine(_ day: WidgetDay) -> Bool? {
    day.blank == .unentered ? nil : day.off
  }
  func together(_ day: WidgetDay) -> Bool {
    Together.allOff([mine(day)] + theirs(day))
  }
  var looked = [today]
  var next: (WidgetDay, Int)?
  for inDays in 1...Widgets.offLookaheadDays {
    let day = dayAt(inDays)
    looked.append(day)
    if together(day) {
      next = (day, inDays)
      break
    }
  }
  let offToday = together(today)
  var none: WidgetNoOff?
  if next == nil, !offToday {
    var waiting: [String] = []
    for day in looked where mine(day) == true && Together.mayAllBeOff(theirs(day)) {
      for (index, off) in theirs(day).enumerated()
      where off == nil && !waiting.contains(people[index].name) {
        waiting.append(people[index].name)
      }
    }
    if !waiting.isEmpty {
      none = .waiting(waiting)
    } else {
      let entered = looked.contains { $0.pattern != nil }
      none = entered && !people.isEmpty ? .apart : .notEntered
    }
  }
  return WidgetOffs(today: offToday, nextDay: next?.0, nextInDays: next?.1, none: none)
}

extension OwnCalendar {
  /// The person's widget entry at `now`, their own days alone, this
  /// being their calendar `id`.
  public func widgetEntry(
    of id: CalendarID, at now: Date, week: DeviceSettings.Week, calendar: Calendar = .current,
    holiday: (Day) -> Bool = { $0.holidayName != nil }, companion: WidgetCompanion? = nil
  ) -> WidgetEntry {
    let today = Day(now, in: calendar)
    let reach = max(Widgets.offLookaheadDays, Widgets.shiftLookaheadDays)
    let firstShown = min(today.adding(days: -1), monthWeeks(today, weekStart: week.start)[0][0])
    let next = today.firstOfMonth.addingMonths(1)
    let lastShown = max(
      today.adding(days: reach), monthWeeks(next, weekStart: week.start).last?.last ?? today)
    let shown = self.shown(from: firstShown, through: lastShown.adding(days: 14))
    func day(_ date: Day) -> WidgetDay {
      let entry = shown[date]
      return WidgetDay(
        date, entry: entry, pattern: entry.flatMap { patternsByID[$0.shift] },
        noted: note(on: date) != nil, week: week, holiday: holiday(date), blanks: blanks)
    }
    let todayDay = day(today)
    let weekStart = today.adding(days: -(((today.weekday - week.start) % 7 + 7) % 7))
    let reached = today.adding(days: Widgets.offLookaheadDays)
    // Whose days count with the person's, each off or not on a day, nil
    // where not entered.
    let people = (companion?.people ?? []).map { member in
      let offs = member.offDays(from: today, through: reached)
      return WidgetPerson(name: member.name, sharesDaysOff: member.countsDaysOff) { offs[$0] }
    }
    let upcoming = (0..<7).map { day(today.adding(days: $0)) }
    return WidgetEntry(
      date: today,
      now: widgetNow(at: now, today: today, calendar: calendar) { day(today.adding(days: $0)) },
      nothingEntered: !hasEnteredDays,
      today: todayDay,
      offs: widgetOffs(today: todayDay, people: people, group: companion?.with.kind == .group) {
        day(today.adding(days: $0))
      },
      upcoming: upcoming,
      twoWeeks: (0..<14).map { day(weekStart.adding(days: $0)) },
      month: WidgetMonth(today.firstOfMonth, week: week, day: day),
      nextMonth: WidgetMonth(next, week: week, day: day),
      with: companion?.with,
      pair: companion.flatMap { pair($0, upcoming: upcoming, week: week, holiday: holiday) },
      calendarID: id)
  }

  /// これから beside the one picked: the days of their first row in the
  /// group's tables under the person's, a day both are off together.
  /// Someone who shows the group nothing is waited on for nothing, so
  /// their days are empty, as a calendar of plans' with nothing on it.
  private func pair(
    _ companion: WidgetCompanion, upcoming: [WidgetDay], week: DeviceSettings.Week,
    holiday: (Day) -> Bool
  ) -> WidgetPair? {
    guard companion.with.kind == .person, let them = companion.people.first,
      let first = upcoming.first, let last = upcoming.last
    else { return nil }
    let calendar = them.calendars.first
    let blanks = calendar?.blanks ?? BlankDays(blanks: .nothing, stretch: nil)
    let shown = calendar?.shown(from: first.date, through: last.date) ?? [:]
    let offs = them.offDays(from: first.date, through: last.date)
    let days = upcoming.map { mine in
      // Their day, a blank one off or of plans as the person's own is;
      // none where they have not entered it.
      let entry = shown[mine.date]
      let theirs =
        entry == nil && blanks.blank(on: mine.date) == .unentered
        ? nil
        : WidgetDay(
          mine.date, entry: entry, pattern: entry.flatMap { calendar?.patternsByID[$0.shift] },
          noted: false, week: week, holiday: holiday(mine.date), blanks: blanks)
      // A blank day off of either counts (spec/widgets.md, `pair`), and
      // they are off when every calendar of shifts they show is.
      let together = mine.off && offs[mine.date] == true
      return WidgetPairDay(theirs: theirs, together: together)
    }
    return WidgetPair(
      with: companion.with, me: companion.me, days: days, theirLook: them.markLook)
  }

  /// Whether the person has entered any day yet, their own or by a
  /// repeating order.
  var hasEnteredDays: Bool {
    own.values.contains { $0.shift != nil && $0.shift != Days.noShift }
      || orders.contains { !$0.sequence.isEmpty }
  }
}

extension WidgetEntry {
  /// The sample week the gallery shows before anything is entered, and
  /// while an entry loads (/design/widgets' ふつう): 日勤, 夜勤 and its 明け,
  /// and days off, coming round.
  public static func sample(
    at now: Date, week: DeviceSettings.Week, calendar: Calendar = .current
  ) -> WidgetEntry {
    let ids = ["day", "day", "night", "after", "off", "off", "day"]
    let patterns = Dictionary(
      uniqueKeysWithValues: Set(ids).compactMap(ReadyPatterns.pattern).map {
        ($0.id, Pattern($0, keeping: []))
      })
    let today = Day(now, in: calendar)
    func day(_ date: Day) -> WidgetDay {
      let id = ids[((date.days(since: today) % ids.count) + ids.count) % ids.count]
      return WidgetDay(
        date, entry: DayEntry(shift: id), pattern: patterns[id], noted: false, week: week,
        holiday: false)
    }
    let weekStart = today.adding(days: -(((today.weekday - week.start) % 7 + 7) % 7))
    let todayDay = day(today)
    return WidgetEntry(
      date: today,
      now: widgetNow(at: now, today: today, calendar: calendar) { day(today.adding(days: $0)) },
      nothingEntered: false, today: todayDay,
      offs: widgetOffs(today: todayDay, people: []) { day(today.adding(days: $0)) },
      upcoming: (0..<7).map { day(today.adding(days: $0)) },
      twoWeeks: (0..<14).map { day(weekStart.adding(days: $0)) },
      month: WidgetMonth(today.firstOfMonth, week: week, day: day),
      nextMonth: WidgetMonth(today.firstOfMonth.addingMonths(1), week: week, day: day),
      // Of no calendar: a tap opens the one there was before calendars,
      // the only one there is before the app has its database.
      calendarID: "")
  }

  /// The day 次の休み opens: the widget's tap, its control and the
  /// shortcut alike.
  public var nextOffDay: Day {
    date.adding(days: offs.opensInDays)
  }

  /// Before the app has made its database: an empty calendar's, as before
  /// anything is entered, until it makes one. No day of it is the sample
  /// week's, which a control or a shortcut would otherwise say.
  public static func nothingYet(
    at now: Date, week: DeviceSettings.Week, calendar: Calendar = .current
  ) -> WidgetEntry {
    // The one there was before calendars, the only one there is then.
    OwnCalendar.empty.widgetEntry(of: "", at: now, week: week, calendar: calendar)
  }
}
