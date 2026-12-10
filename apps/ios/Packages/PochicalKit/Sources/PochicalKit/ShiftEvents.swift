import Foundation
import PochicalDesign

/// A day's shift as an event in the device's calendar (spec/calendar.md,
/// Adding a month to the device calendar): its name, at its time on that
/// day, or all day when it has none, the day's memo and people in its notes
/// when asked for.
public struct ShiftEvent: Hashable, Sendable {
  public let day: Day
  public let title: String
  /// Minutes from the day's midnight; none is all day.
  public let start: Int?
  /// Minutes from the day's midnight, past 24 hours for a shift that ends
  /// the next day.
  public let end: Int?
  /// The event's notes: the day's memo and who works it, when asked for;
  /// none without either.
  public var notes: String? = nil

  public init(day: Day, title: String, start: Int?, end: Int?, notes: String? = nil) {
    self.day = day
    self.title = title
    self.start = start
    self.end = end
    self.notes = notes
  }
}

/// An event Pochical put in for the user, as it is in a calendar now: its
/// id there, whether it is in the calendar events are being put in, and
/// what it says. Its day is its mark's, its hours are counted from that
/// day's midnight by the clock, none for one all day on that day (one all
/// day on another has its own start and end), and its notes are all of
/// them, the mark too.
public struct PutEvent<ID: Sendable>: Sendable {
  public let id: ID
  public let inTarget: Bool
  public let event: ShiftEvent

  public init(id: ID, inTarget: Bool, event: ShiftEvent) {
    self.id = id
    self.inTarget = inTarget
    self.event = event
  }
}

/// Pochical's mark on an event it puts in: the site's link to the event's
/// day and whose shift it is, `https://pochical.app/day/YYYY-MM-DD#by=<user id>`
/// (`siteDayLink`), user ids being of letters and digits alone, then for a
/// calendar but `""` which one, `&calendar=<calendar id>`, in the
/// fragment, which a browser opening the link never sends to the site. It goes
/// in the event's notes, which every calendar keeps, Google's sync too,
/// where a link or a property of the app's own may not survive, and which
/// calendars make a link opening the day in the app (spec/calendar.md,
/// Adding a month to the device calendar).
public struct EventMark: Hashable, Sendable {
  public let day: Day
  public let user: String
  /// The calendar of the person's the event is of.
  public let calendar: CalendarID

  public init(day: Day, user: String, calendar: CalendarID) {
    self.day = day
    self.user = user
    self.calendar = calendar
  }

  public var link: String {
    let named = calendar == "" ? "" : "&calendar=\(calendar.rawValue)"
    return "\(siteDayLink(day).absoluteString)#by=\(user)\(named)"
  }

  /// The notes an event goes in with: its own, then the mark on a line of
  /// its own.
  public func appended(to notes: String?) -> String {
    [notes, link].compactMap(\.self).joined(separator: "\n")
  }

  /// The mark on a line of its own in an event's notes, whoever's; nil
  /// for an event not Pochical's. The last such line, as the mark goes in
  /// last, after a memo that may hold one copied from another event.
  /// Lines end at a line feed, each taken without the spaces, tabs and
  /// carriage return around it, as Android reads them.
  public init?(notes: String?) {
    let found = notes?.components(separatedBy: "\n").reversed().lazy.compactMap { line -> EventMark? in
      let line = line.trimmingCharacters(in: CharacterSet(charactersIn: " \t\r"))
      guard line.hasPrefix(siteDayLinks) else { return nil }
      return line.dropFirst(siteDayLinks.count)
        .wholeMatch(of: /(\d{4}-\d{2}-\d{2})#by=([A-Za-z0-9]+)(?:&calendar=([^&=#\s]+))?/)
        .flatMap { match in
          Day(String(match.1)).map {
            EventMark(day: $0, user: String(match.2), calendar: CalendarID(rawValue: match.3.map(String.init) ?? ""))
          }
        }
    }.first
    guard let found else { return nil }
    self = found
  }
}

public enum ShiftEvents {
  /// The page's days with a shift of `shown` as events, each at the day's
  /// own time, else its pattern's. `notes` and `people`, given only when
  /// asked for, are each day's memo and the names of those on it: they go
  /// in a shift's event's notes, and a day with a memo and no shift's
  /// event gets one of its own, all day, named by the memo.
  public static func page(
    _ page: Period, days: [Day: DayEntry], patterns: [PatternID: Pattern], shown: Set<PatternID>,
    notes: [Day: String] = [:], people: [Day: [String]] = [:]
  ) -> [ShiftEvent] {
    page.days.compactMap { day in
      shiftEvent(on: day, days: days, patterns: patterns, shown: shown, notes: notes,
        people: people)
        ?? notes[day].flatMap { memo in memoEvent(memo, on: day) }
    }
  }

  /// The patterns put in until the person picks otherwise: those with a
  /// time, and of those without, not the days off and not a pattern that
  /// follows another as its next day, like 明け after 夜勤, whose night
  /// shows on that day already.
  public static func shownAtFirst(_ patterns: [Pattern]) -> Set<PatternID> {
    let following = Set(patterns.compactMap(\.nextDay))
    return Set(
      patterns.filter { pattern in
        pattern.time != nil || !(pattern.countsAsOff || following.contains(pattern.id))
      }
      .map(\.id))
  }

  /// What putting `wanted` in as `user`'s, of their calendar `calendar`,
  /// changes, `there` being the events of those days carrying the user's
  /// mark of that calendar now (spec/calendar.md, Reflecting
  /// automatically): an event in the calendar picked that says what a
  /// wanted one of its day would with its mark on stays, the first of
  /// several, so nothing that did not change is written again; the others
  /// there are taken out, and the wanted ones none stays for go in.
  public static func reflection<ID>(
    of wanted: [ShiftEvent], by user: String, calendar: CalendarID, over there: [PutEvent<ID>]
  ) -> (remove: [ID], add: [ShiftEvent]) {
    var left = there
    var add: [ShiftEvent] = []
    for event in wanted {
      let mark = EventMark(day: event.day, user: user, calendar: calendar)
      let notes = noteLines(mark.appended(to: event.notes))
      let kept = left.firstIndex { found in
        found.inTarget && found.event.day == event.day && found.event.title == event.title
          && found.event.start == event.start && found.event.end == event.end
          && noteLines(found.event.notes) == notes
      }
      if let kept {
        left.remove(at: kept)
      } else {
        add.append(event)
      }
    }
    return (left.map(\.id), add)
  }

  /// An event's notes as they are compared: line by line as the mark is
  /// read, lines ending at a line feed, each without the spaces, tabs and
  /// carriage return around it, and empty lines at the ends aside, so a
  /// calendar whose sync ends lines its own way does not make them differ.
  private static func noteLines(_ notes: String?) -> [String] {
    let lines = (notes ?? "").components(separatedBy: "\n")
      .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: " \t\r")) }
    guard let first = lines.firstIndex(where: { !$0.isEmpty }),
      let last = lines.lastIndex(where: { !$0.isEmpty })
    else { return [] }
    return Array(lines[first...last])
  }

  private static func shiftEvent(
    on day: Day, days: [Day: DayEntry], patterns: [PatternID: Pattern], shown: Set<PatternID>,
    notes: [Day: String], people: [Day: [String]]
  ) -> ShiftEvent? {
    guard let entry = days[day], let pattern = patterns[entry.shift], shown.contains(entry.shift)
    else { return nil }
    let said = notesOf(memo: notes[day], people: people[day] ?? [])
    guard let (start, end) = hours(of: entry, pattern) else {
      return ShiftEvent(day: day, title: pattern.name, start: nil, end: nil, notes: said)
    }
    return ShiftEvent(day: day, title: pattern.name, start: start, end: end, notes: said)
  }

  /// The day's own hours, else its pattern's, in minutes from its
  /// midnight; a shift ending at or before its start ends the next day.
  private static func hours(of entry: DayEntry, _ pattern: Pattern) -> (Int, Int)? {
    guard let start = (entry.start ?? pattern.time?.start).flatMap(minutes),
      let end = (entry.end ?? pattern.time?.end).flatMap(minutes)
    else { return nil }
    return (start, end > start ? end : end + 24 * 60)
  }

  /// A memo on a day with no shift's event: all day, named by its first
  /// line, the whole memo in its notes when it runs longer.
  private static func memoEvent(_ memo: String, on day: Day) -> ShiftEvent? {
    let lines = memo.split(separator: "\n", omittingEmptySubsequences: true)
    guard let first = lines.first else { return nil }
    return ShiftEvent(
      day: day, title: String(first), start: nil, end: nil, notes: lines.count > 1 ? memo : nil)
  }

  /// The memo, then 一緒に働く人：A、B on a line of its own.
  private static func notesOf(memo: String?, people: [String]) -> String? {
    let lines = [
      memo.flatMap { $0.isEmpty ? nil : $0 },
      people.isEmpty ? nil : "一緒に働く人：\(people.joined(separator: "、"))",
    ].compactMap(\.self)
    return lines.isEmpty ? nil : lines.joined(separator: "\n")
  }

  /// "HH:MM" as minutes from midnight.
  private static func minutes(_ time: String) -> Int? {
    let parts = time.split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2 else { return nil }
    return parts[0] * 60 + parts[1]
  }
}

extension ShiftPeriod {
  /// The days 自動で反映 keeps in the device's calendar: from the first of
  /// the page holding `today` through the last of the page `ahead` pages
  /// on (spec/calendar.md, Reflecting automatically).
  public func reflected(from today: Day, ahead: Int = Days.reflectedMonthsAhead) -> Period {
    let month = month(holding: today)
    return Period(first: page(month).first, last: page(month.addingMonths(ahead)).last)
  }
}

extension Period {
  /// The days 自動で反映 takes the user's before out of once the device is
  /// another user's (spec/calendar.md, Reflecting automatically): from the
  /// first of today's month, or of any calendar's today's page that starts
  /// before it, through the last of the latest page kept, `kept` each
  /// calendar's days reflected.
  public static func reflectedByAnyone(_ kept: [Period], from today: Day) -> Period {
    let spans = kept + [ShiftPeriod().reflected(from: today)]
    return Period(
      first: spans.map(\.first).min() ?? today, last: spans.map(\.last).max() ?? today)
  }
}

extension OwnCalendar {
  /// Each day's memo in `span`.
  public func memos(in span: Period) -> [Day: String] {
    Dictionary(uniqueKeysWithValues: span.days.compactMap { day in note(on: day).map { (day, $0) } })
  }

  /// Each day's people by name, of the days `shown`, those still among
  /// the coworkers.
  public func peopleNames(on shown: [Day: DayEntry]) -> [Day: [String]] {
    let names = Dictionary(coworkers.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
    return shown.compactMapValues { entry in
      let on = (entry.people ?? []).compactMap { names[$0] }
      return on.isEmpty ? nil : on
    }
  }

  /// What 端末カレンダーに追加 puts in for the days of `span` of this, the
  /// calendar `calendar`, as `putting` has it: its patterns picked, and the
  /// memos and people when asked for; no memos when not `withNotes`, as
  /// those go in once, with the first of several calendars
  /// (spec/calendar.md, Reflecting automatically).
  public func shiftEvents(
    in span: Period, of calendar: CalendarID, putting: CalendarAdd, withNotes: Bool = true
  ) -> [ShiftEvent] {
    let shown = shown(from: span.first, through: span.last)
    return ShiftEvents.page(
      span, days: shown, patterns: patternsByID,
      shown: putting.shown(of: patterns, in: calendar),
      notes: putting.notes && withNotes ? memos(in: span) : [:],
      people: putting.people ? peopleNames(on: shown) : [:])
  }
}
