import SQLiteData

extension OwnValues {
  /// The calendar's own days from `from` through `through`, as the day
  /// logic reads them (DayEntry.swift).
  public static func ownDays(
    from: Day, through: Day, of calendar: CalendarID, in db: Database
  ) throws -> [Day: OwnDay] {
    let rows = try DayRow.of(calendar).where { $0.date >= from.key && $0.date <= through.key }
      .fetchAll(db)
    var days: [Day: OwnDay] = [:]
    for row in rows {
      if let day = Day(row.date) {
        days[day] = row.ownDay
      }
    }
    return days
  }

  /// The dates' memos, of `days` alone when it names some, whichever
  /// calendars the person keeps: kept as the `""` calendar's
  /// (spec/shift-patterns.md, A day's memo).
  static func notes(in db: Database, days: ClosedRange<Day>? = nil) throws -> [Day: String] {
    var rows = DayRow.of("").where { $0.note.isNot(nil) }
    if let days {
      rows = rows.where { $0.date >= days.lowerBound.key && $0.date <= days.upperBound.key }
    }
    var notes: [Day: String] = [:]
    for row in try rows.fetchAll(db) {
      if let day = Day(row.date) {
        notes[day] = row.note
      }
    }
    return notes
  }

  /// The calendar's patterns in their order. One the order does not name
  /// yet comes after those it does.
  public static func patterns(of calendar: CalendarID, in db: Database) throws -> [Pattern] {
    try ordered(
      PatternRow.of(calendar).fetchAll(db), by: PatternOrderRow.of(calendar).fetchAll(db))
  }

  /// The person's coworkers in their order, as `ordered(_:by:)` has it.
  public static func coworkers(in db: Database) throws -> [Coworker] {
    try ordered(CoworkerRow.fetchAll(db), by: CoworkerOrderRow.fetchAll(db))
  }

  /// The calendar's repeating orders, in their timeline's order.
  public static func repeatOrders(of calendar: CalendarID, in db: Database) throws
    -> [RepeatOrder]
  {
    try RepeatOrderRow.of(calendar).order(by: \.position).fetchAll(db).compactMap(\.order)
  }
}

/// The patterns in the order `order` gives. One it does not name yet comes
/// after those it does.
func ordered(_ rows: [PatternRow], by order: [PatternOrderRow]) -> [Pattern] {
  let place = Dictionary(
    order.map { ($0.patternID, $0.position) }, uniquingKeysWith: { first, _ in first })
  return rows
    .sorted { (place[$0.id] ?? .max, $0.id) < (place[$1.id] ?? .max, $1.id) }
    .map(\.pattern)
}

/// Someone the person notes on a day (一緒に働く人): a name, not an app user.
public struct Coworker: Hashable, Sendable, Identifiable {
  public let id: String
  public let name: String
}

/// The coworkers in the order `order` gives; one it does not name yet comes
/// after those it does.
public func ordered(_ rows: [CoworkerRow], by order: [CoworkerOrderRow]) -> [Coworker] {
  let place = Dictionary(
    order.map { ($0.coworkerID, $0.position) }, uniquingKeysWith: { first, _ in first })
  return rows
    .sorted { (place[$0.id] ?? .max, $0.name) < (place[$1.id] ?? .max, $1.name) }
    .map { Coworker(id: $0.id, name: $0.name) }
}

extension DayRow {
  var ownDay: OwnDay {
    OwnDay(shift: pattern, start: start, end: end, people: people.map(ids))
  }
}

/// Ids as the wire joins them, separated by spaces.
private func ids(_ joined: String) -> [String] {
  joined.split(separator: " ").map(String.init)
}

extension PatternRow {
  var pattern: Pattern {
    let time = start.flatMap { start in end.map { ShiftTime(start: start, end: $0) } }
    return Pattern(
      id: id, name: name, emoji: emoji, symbol: symbol, icon: icon, color: color, time: time,
      countsAsOff: countsAsOff, nextDay: nextDay, archived: archived)
  }
}

extension RepeatOrderRow {
  /// Nil for a start that names no day, which the server never sends.
  public var order: RepeatOrder? {
    guard let start = Day(start) else {
      return nil
    }
    return RepeatOrder(
      sequence: ids(sequence), start: start, anchor: anchor.flatMap(Day.init),
      holidaysOff: holidaysOff, holidayShift: holidayShift, holidayCountry: holidayCountry)
  }
}
