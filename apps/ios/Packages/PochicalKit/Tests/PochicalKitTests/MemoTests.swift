import Foundation
import PochicalProto
import SQLiteData
import Testing

@testable import PochicalKit

// A memo is the date's, of no calendar (spec/shift-patterns.md, A day's
// memo).

/// A database whose person keeps a calendar of plans, "oshi", beside "".
private func twoCalendars() throws -> DatabaseQueue {
  let database = try DatabaseQueue()
  try migrator.migrate(database)
  try database.write { db in
    var change = Pochical_V1_Change()
    change.cursor = 1
    change.calendar.id = "oshi"
    change.calendar.calendar.name = "推し活"
    change.calendar.hlc = try OwnValues.nextClock(now: 1, in: db)
    try Sync.take([change], in: db)
  }
  return database
}

@Test func aMemoShowsInEveryCalendar() throws {
  let day = try #require(Day("2026-12-12"))
  try twoCalendars().write { db in
    try OwnValues.setNote(day, to: "歯医者", now: 2, in: db)
    for id in ["", "oshi"] {
      #expect(try OwnCalendar(db, of: CalendarID(id)).note(on: day) == "歯医者")
      #expect(try OwnCalendar(db, of: CalendarID(id), days: day...day).note(on: day) == "歯医者")
      #expect(try OwnCalendar(db, of: CalendarID(id)).shown(from: day, through: day).isEmpty)
    }
  }
}

@Test func aMemoOutlivesACalendarDeleted() throws {
  let day = try #require(Day("2026-12-12"))
  try twoCalendars().write { db in
    try OwnValues.setNote(day, to: "歯医者", now: 2, in: db)
    var deleted = Pochical_V1_Change()
    deleted.cursor = 2
    deleted.calendar.id = ""
    deleted.calendar.hlc = try OwnValues.nextClock(now: 2, in: db)
    try Sync.take([deleted], in: db)
    #expect(try OwnCalendar(db, of: "oshi").note(on: day) == "歯医者")
    try OwnValues.setNote(day, to: "旅行", now: 3, in: db)
    #expect(try OwnCalendar(db, of: "oshi").note(on: day) == "旅行")
  }
}

@Test func memosGoInTheDeviceCalendarWithOneCalendarAlone() throws {
  let day = try #require(Day("2026-12-12"))
  try twoCalendars().write { db in
    try OwnValues.setNote(day, to: "歯医者", now: 2, in: db)
    let calendar = try OwnCalendar(db, of: "oshi")
    let month = Period(of: day, start: 1)
    var putting = CalendarAdd()
    putting.notes = true
    #expect(calendar.shiftEvents(in: month, of: "oshi", putting: putting).count == 1)
    #expect(
      calendar.shiftEvents(in: month, of: "oshi", putting: putting, withNotes: false).isEmpty)
  }
}
