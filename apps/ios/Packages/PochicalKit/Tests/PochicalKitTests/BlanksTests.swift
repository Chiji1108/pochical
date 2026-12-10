import Foundation
import PochicalDesign
import Testing

@testable import PochicalKit

/// spec/vectors/blanks.json: what a calendar's blank day means, read
/// through the person's own calendar as the app reads it.
struct BlanksVectors: Decodable, Sendable {
  struct StretchCase: VectorCase {
    let name: String
    let patterns: [String]
    let own: [String: String]
    let orders: [VectorOrder]
    let expected: [Day?]
  }

  struct BlankPattern: Decodable, Sendable {
    let id: String
    let countsAsOff: Bool
    let archived: Bool?
  }

  struct Summary: VectorCase {
    struct Count: Decodable, Sendable, Equatable {
      let id: String
      let days: Int
    }

    struct Expected: Decodable, Sendable {
      let daysOff: Int?
      let plans: Int?
      let counts: [Count]
      let blankOff: Int
      let unfilled: Int
    }

    let name: String
    let blanks: String
    let first: Day
    let last: Day
    let patterns: [BlankPattern]
    let shown: [String: String]
    let expected: Expected
  }

  struct NextOff: VectorCase {
    struct Expected: Decodable, Sendable {
      let today: Bool
      let next: Day?
      let none: String?
    }

    /// Someone the widget is set to.
    struct With: Decodable, Sendable {
      let name: String
      let blanks: String
      let shown: [String: String]
    }

    let name: String
    let blanks: String
    let today: Day
    let patterns: [BlankPattern]
    let shown: [String: String]
    let with: [With]?
    let group: Bool?
    let expected: Expected
  }

  struct Gaps: VectorCase {
    let name: String
    let blanks: String
    let days: [Day]
    let page: [Day]
    let expected: [Day]
  }

  let stretch: [StretchCase]
  let summary: [Summary]
  let nextOff: [NextOff]
  let gaps: [Gaps]
}

/// The vectors' words for a calendar's blanks.
private func blank(_ words: String) -> Blank {
  switch words {
  case "off": .off
  case "none": .nothing
  default: .unentered
  }
}

/// The person's calendar holding `own` days and `orders`, its patterns
/// `patterns`, under `blanks`.
private func calendar(
  own: [String: String], patterns: [BlanksVectors.BlankPattern], orders: [VectorOrder] = [],
  blanks: String
) -> OwnCalendar {
  OwnCalendar(
    days: own.map { DayRow(date: $0.key, pattern: $0.value, start: nil, end: nil, note: nil, people: nil, calendarID: "") },
    patterns: patterns.map {
      PatternRow(
        id: $0.id, name: $0.id, emoji: "", symbol: $0.id, icon: "", color: 0, start: nil, end: nil,
        countsAsOff: $0.countsAsOff, nextDay: nil, archived: $0.archived ?? false, calendarID: "")
    },
    patternOrder: patterns.enumerated().map { PatternOrderRow(position: $0.offset, patternID: $0.element.id, calendarID: "") },
    orders: orders.enumerated().map { position, order in
      RepeatOrderRow(
        position: position, start: order.start.key, anchor: order.anchor?.key,
        sequence: order.sequence.joined(separator: " "), holidaysOff: order.holidaysOff ?? false,
        holidayShift: order.holidayShift, holidayCountry: "JP", calendarID: "")
    },
    blanks: blank(blanks))
}

@Test(arguments: try vectors("blanks", as: BlanksVectors.self).stretch)
func stretch(_ vector: BlanksVectors.StretchCase) {
  let patterns = vector.patterns.map { BlanksVectors.BlankPattern(id: $0, countsAsOff: false, archived: nil) }
  let stretch = calendar(own: vector.own, patterns: patterns, orders: vector.orders, blanks: "off")
    .blanks.stretch
  #expect([stretch?.first, stretch?.last] == vector.expected)
}

@Test(arguments: try vectors("blanks", as: BlanksVectors.self).summary)
func blanksSummary(_ vector: BlanksVectors.Summary) {
  let summary = calendar(own: vector.shown, patterns: vector.patterns, blanks: vector.blanks)
    .summary(of: Period(first: vector.first, last: vector.last))
  #expect(summary.daysOff == vector.expected.daysOff)
  #expect(summary.plans == vector.expected.plans)
  #expect(summary.counts.map { BlanksVectors.Summary.Count(id: $0.pattern, days: $0.days) } == vector.expected.counts)
  #expect(summary.blankOff == vector.expected.blankOff)
  #expect(summary.unfilled == vector.expected.unfilled)
}

@Test(arguments: try vectors("blanks", as: BlanksVectors.self).nextOff)
func nextOff(_ vector: BlanksVectors.NextOff) {
  let own = calendar(own: vector.shown, patterns: vector.patterns, blanks: vector.blanks)
  // Each one set to as a group holds them, the person's patterns theirs.
  let people = (vector.with ?? []).map { them in
    GroupMember(
      userID: them.name, name: them.name,
      calendars: [
        MemberCalendar(
          id: "", name: nil, patterns: own.patterns,
          days: Dictionary(
            uniqueKeysWithValues: them.shown.compactMap { date, id in Day(date).map { ($0, id) } }),
          blanks: blank(them.blanks))
      ])
  }
  let shown =
    vector.group == true
    ? WidgetWith(kind: .group, name: "group", groupID: "g")
    : WidgetWith(kind: .person, name: people.first?.name ?? "", groupID: "g")
  let companion = people.isEmpty
    ? nil
    : WidgetCompanion(
      with: shown, people: people, me: WidgetWith(kind: .person, name: "", groupID: "g"))
  let entry = own.widgetEntry(
    of: "", at: vector.today.date(at: 12 * 60, in: .current), week: DeviceSettings.Week(),
    companion: companion)
  #expect(entry.offs.today == vector.expected.today)
  #expect(entry.offs.next?.day.date == vector.expected.next)
  if vector.expected.none == "uncounted" {
    #expect(entry.offs.none == .uncounted)
  }
}

@Test(arguments: try vectors("blanks", as: BlanksVectors.self).gaps)
func blanksGaps(_ vector: BlanksVectors.Gaps) {
  let days = Dictionary(uniqueKeysWithValues: vector.days.map { ($0, DayEntry(shift: "day")) })
  let page = Period(first: vector.page[0], last: vector.page[1])
  #expect(gapDays(in: page, days: days, blanks: blank(vector.blanks)) == vector.expected)
}
