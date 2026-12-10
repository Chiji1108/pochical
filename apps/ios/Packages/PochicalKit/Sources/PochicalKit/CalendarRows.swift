import Foundation
import PochicalProto
import SQLiteData

// A calendar's rows wherever they are kept: the person's own in the
// tables of their values, someone else's in those their group's socket
// fills (GroupValues.swift), read as the same rows, so everything that
// reads a calendar reads either. Nothing of someone else's is ever in the
// person's own tables.

extension CalendarID {
  /// Its days, of `days` alone when it names some.
  func dayRows(in days: ClosedRange<Day>? = nil, _ db: Database) throws -> [DayRow] {
    let from = days?.lowerBound.key ?? ""
    // Past every "YYYY-MM-DD".
    let through = days?.upperBound.key ?? "~"
    guard let owner else {
      return try DayRow.where { $0.calendarID.eq(id) }
        .where { $0.date >= from && $0.date <= through }.fetchAll(db)
    }
    return try MemberDayRow.where { $0.groupID.eq(owner.groupID) && $0.userID.eq(owner.userID) }
      .where { $0.calendarID.eq(id) && $0.date >= from && $0.date <= through }
      .fetchAll(db).map(\.row)
  }

  /// Its patterns, archived ones among them.
  func patternRows(_ db: Database) throws -> [PatternRow] {
    guard let owner else {
      return try PatternRow.where { $0.calendarID.eq(id) }.fetchAll(db)
    }
    return try MemberPatternRow
      .where { $0.groupID.eq(owner.groupID) && $0.userID.eq(owner.userID) }
      .where { $0.calendarID.eq(id) }.fetchAll(db).map(\.row)
  }

  /// The order of its patterns.
  func patternOrderRows(_ db: Database) throws -> [PatternOrderRow] {
    guard let owner else {
      return try PatternOrderRow.where { $0.calendarID.eq(id) }.fetchAll(db)
    }
    return try MemberPatternOrderRow
      .where { $0.groupID.eq(owner.groupID) && $0.userID.eq(owner.userID) }
      .where { $0.calendarID.eq(id) }.fetchAll(db)
      .map { PatternOrderRow(position: $0.position, patternID: $0.patternID, calendarID: id) }
  }

  /// Its repeating orders, in their timeline's order.
  func orderRows(_ db: Database) throws -> [RepeatOrderRow] {
    guard let owner else {
      return try RepeatOrderRow.where { $0.calendarID.eq(id) }.order(by: \.position).fetchAll(db)
    }
    return try MemberOrderRow
      .where { $0.groupID.eq(owner.groupID) && $0.userID.eq(owner.userID) }
      .where { $0.calendarID.eq(id) }.order(by: \.position).fetchAll(db).map(\.row)
  }

  /// Its value as shown, nil where none is kept.
  func value(_ db: Database) throws -> Pochical_V1_Calendar? {
    let kept: Data? =
      if let owner {
        try MemberCalendarRow
          .where { $0.groupID.eq(owner.groupID) && $0.userID.eq(owner.userID) }
          .where { $0.calendarID.eq(id) }.fetchOne(db)?.calendar
      } else {
        try CalendarRow.find(id).fetchOne(db)?.calendar
      }
    return try kept.map { try Pochical_V1_Calendar(serializedBytes: $0) }
  }
}

extension MemberDayRow {
  var row: DayRow {
    DayRow(
      date: date, pattern: pattern, start: start, end: end, note: nil, people: nil,
      calendarID: calendarID)
  }
}

extension MemberPatternRow {
  var row: PatternRow {
    PatternRow(
      id: id, name: name, emoji: emoji, symbol: symbol, icon: icon, color: color, start: start,
      end: end, countsAsOff: countsAsOff, nextDay: nextDay, archived: archived,
      calendarID: calendarID)
  }
}

extension MemberOrderRow {
  var row: RepeatOrderRow {
    RepeatOrderRow(
      position: position, start: start, anchor: anchor, sequence: sequence,
      holidaysOff: holidaysOff, holidayShift: holidayShift, holidayCountry: holidayCountry,
      calendarID: calendarID)
  }
}
