import Foundation
import PochicalKit
import Testing

struct DeviceCalendarVectors: Decodable {
  struct PatternCase: Decodable, Sendable {
    let name: String
    let time: [String]?
  }

  struct DayCase: Decodable, Sendable {
    let shift: String
    let start: String?
    let end: String?
  }

  struct Event: Decodable, Sendable, Equatable {
    let day: String
    let title: String
    let start: Int?
    let end: Int?
    var notes: String? = nil
  }

  struct Case: VectorCase {
    let name: String
    let month: String
    /// A シフトの期間's first day; the month without it.
    let start: Int?
    let patterns: [String: PatternCase]
    let days: [String: DayCase]
    let notes: [String: String]?
    let people: [String: [String]]?
    let shown: [String]
    let expected: [Event]
  }

  struct FirstPattern: Decodable, Sendable {
    let time: [String]?
    let off: Bool?
    let nextDay: String?
  }

  struct FirstCase: VectorCase {
    let name: String
    let patterns: [String: FirstPattern]
    let expected: [String]
  }

  struct PickCase: VectorCase {
    let name: String
    let patterns: [String: FirstPattern]
    let chosen: [String: Bool]
    let pick: Pick?
    let expectedChosen: [String: Bool]
    let expectedShown: [String]
  }

  struct Pick: Decodable, Sendable {
    let id: String
    let on: Bool
  }

  struct MarkCase: VectorCase {
    let name: String
    let day: String
    let user: String
    let calendar: String?
    let notes: String?
    let expected: String
  }

  struct Mark: Decodable, Sendable, Equatable {
    let day: String
    let user: String
    /// Left out for "".
    var calendar: String? = nil
  }

  struct ReadCase: VectorCase {
    let name: String
    let notes: String
    let expected: Mark?
  }

  struct OpenCase: VectorCase {
    let name: String
    let url: String
    let expected: String?
  }

  let events: [Case]
  let shownAtFirst: [FirstCase]
  let picks: [PickCase]
  let marks: [MarkCase]
  let marksRead: [ReadCase]
  let daysOpened: [OpenCase]
  let calendarsOpened: [OpenCase]

  struct Span: Decodable, Sendable, Equatable {
    let first: String
    let last: String
  }

  struct SpanCase: VectorCase {
    let name: String
    let today: String
    let start: Int?
    let ahead: Int
    let expected: Span
  }

  struct There: Decodable, Sendable {
    let id: String
    let calendar: String
    let day: String
    let title: String
    let start: Int?
    let end: Int?
    let notes: String
  }

  struct Changes: Decodable, Sendable, Equatable {
    let remove: [String]
    let add: [String]
  }

  struct ReflectionCase: VectorCase {
    let name: String
    let user: String
    let calendar: String
    let wanted: [Event]
    let there: [There]
    let expected: Changes
  }

  let reflected: [SpanCase]
  let reflections: [ReflectionCase]
}

private func patterns(_ cases: [String: DeviceCalendarVectors.FirstPattern]) -> [Pattern] {
  cases.map { id, pattern in
    Pattern(
      id: id, name: id, emoji: "", symbol: "", icon: "", color: 0,
      time: pattern.time.map { ShiftTime(start: $0[0], end: $0[1]) },
      countsAsOff: pattern.off ?? false, nextDay: pattern.nextDay)
  }
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).events)
func shiftsAsEvents(_ vector: DeviceCalendarVectors.Case) throws {
  let patterns = Dictionary(
    uniqueKeysWithValues: vector.patterns.map { id, pattern in
      (
        id,
        Pattern(
          id: id, name: pattern.name, emoji: "", symbol: "", icon: "", color: 0,
          time: pattern.time.map { ShiftTime(start: $0[0], end: $0[1]) })
      )
    })
  var days: [Day: DayEntry] = [:]
  for (key, day) in vector.days {
    days[try #require(Day(key))] = DayEntry(shift: day.shift, start: day.start, end: day.end)
  }
  let notes = Dictionary(
    uniqueKeysWithValues: (vector.notes ?? [:]).compactMap { key, memo in Day(key).map { ($0, memo) } })
  let people = Dictionary(
    uniqueKeysWithValues: (vector.people ?? [:]).compactMap { key, names in Day(key).map { ($0, names) } })
  let events = ShiftEvents.page(
    Period(of: try #require(Day(vector.month)), start: vector.start ?? 1), days: days, patterns: patterns, shown: Set(vector.shown),
    notes: notes, people: people)
  #expect(
    events.map {
      .init(day: $0.day.key, title: $0.title, start: $0.start, end: $0.end, notes: $0.notes)
    } == vector.expected)
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).shownAtFirst)
func patternsShownAtFirst(_ vector: DeviceCalendarVectors.FirstCase) {
  #expect(ShiftEvents.shownAtFirst(patterns(vector.patterns)) == Set(vector.expected))
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).picks)
func patternsPicked(_ vector: DeviceCalendarVectors.PickCase) {
  let all = patterns(vector.patterns)
  var putting = CalendarAdd()
  putting.calendars["oshi"] = vector.chosen
  if let pick = vector.pick {
    putting.pick(pick.id, pick.on, of: all, in: "oshi")
  }
  #expect((putting.calendars["oshi"] ?? [:]) == vector.expectedChosen)
  #expect(putting.shown(of: all, in: "oshi") == Set(vector.expectedShown))
  // Another calendar's picks are its own.
  #expect(putting.shown(of: all, in: "") == ShiftEvents.shownAtFirst(all))
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).marks)
func eventsMarked(_ vector: DeviceCalendarVectors.MarkCase) throws {
  let mark = EventMark(
    day: try #require(Day(vector.day)), user: vector.user, calendar: CalendarID(vector.calendar ?? ""))
  #expect(mark.appended(to: vector.notes) == vector.expected)
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).marksRead)
func marksRead(_ vector: DeviceCalendarVectors.ReadCase) {
  let mark = EventMark(notes: vector.notes)
  #expect(
    mark.map {
      .init(day: $0.day.key, user: $0.user, calendar: $0.calendar == "" ? nil : $0.calendar.id)
    } == vector.expected)
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).daysOpened)
func daysOpened(_ vector: DeviceCalendarVectors.OpenCase) throws {
  #expect(openedDay(of: try #require(URL(string: vector.url)))?.key == vector.expected)
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).calendarsOpened)
func calendarsOpened(_ vector: DeviceCalendarVectors.OpenCase) throws {
  #expect(openedCalendar(of: try #require(URL(string: vector.url)))?.rawValue == vector.expected)
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).reflected)
func daysReflected(_ vector: DeviceCalendarVectors.SpanCase) throws {
  let span = ShiftPeriod(start: vector.start ?? 1)
    .reflected(from: try #require(Day(vector.today)), ahead: vector.ahead)
  #expect(.init(first: span.first.key, last: span.last.key) == vector.expected)
}

/// Once the device is another user's, the user's before go from today's
/// month and every calendar's pages kept: a period's page starting before
/// the month reaches back, the month's own reaches on past a period's.
@Test func theDaysAnotherUsersEventsGoFrom() throws {
  let today = try #require(Day("2026-10-10"))
  let fromThe15th = ShiftPeriod(start: 15).reflected(from: today)
  let removed = Period.reflectedByAnyone([fromThe15th], from: today)
  #expect(removed.first == fromThe15th.first)
  #expect(removed.first < today.firstOfMonth)
  #expect(removed.last == ShiftPeriod().reflected(from: today).last)
  // With no calendar kept, the month's own.
  #expect(Period.reflectedByAnyone([], from: today) == ShiftPeriod().reflected(from: today))
  // A later page kept reaches past the month's.
  let fromThe5th = ShiftPeriod(start: 5).reflected(from: today)
  #expect(Period.reflectedByAnyone([fromThe5th], from: today).last == fromThe5th.last)
  #expect(Period.reflectedByAnyone([fromThe5th], from: today).first == today.firstOfMonth)
}

@Test(arguments: try vectors("device-calendar", as: DeviceCalendarVectors.self).reflections)
func eventsReflected(_ vector: DeviceCalendarVectors.ReflectionCase) throws {
  let wanted = try vector.wanted.map {
    ShiftEvent(day: try #require(Day($0.day)), title: $0.title, start: $0.start, end: $0.end, notes: $0.notes)
  }
  let there = try vector.there.map {
    PutEvent(
      id: $0.id, inTarget: $0.calendar == vector.calendar,
      event: ShiftEvent(
        day: try #require(Day($0.day)), title: $0.title, start: $0.start, end: $0.end, notes: $0.notes))
  }
  let changes = ShiftEvents.reflection(of: wanted, by: vector.user, calendar: "", over: there)
  #expect(.init(remove: changes.remove, add: changes.add.map(\.day.key)) == vector.expected)
}

@Test func anEventsMarkOpensItsDay() throws {
  let day = try #require(Day("2026-09-24"))
  #expect(openedDay(of: try #require(URL(string: EventMark(day: day, user: "u7Hk2Qx", calendar: "oshi").link))) == day)
}

/// A link opens its day in its calendar, the `""` one and someone else's
/// too.
@Test func aWidgetsLinkOpensItsDayInItsCalendar() throws {
  let day = try #require(Day("2026-09-24"))
  for calendar in ["", "oshi", ayas] {
    let link = dayLink(day, calendar: calendar)
    #expect(openedDay(of: link) == day)
    #expect(openedCalendar(of: link) == calendar)
  }
}
