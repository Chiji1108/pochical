import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData
import Testing

@testable import PochicalKit

/// A database the app before calendars left keeps every day, pattern and
/// order, its own and its groups', under the `""` calendar, nothing in
/// them rewritten.
@Test func aDatabaseBeforeCalendarsKeepsEverythingUnderTheEmptyCalendar() throws {
  let database = try DatabaseQueue()
  try migrator.migrate(database, upTo: "Take shifts changed among the chats' lines")
  try database.write { db in
    try db.execute(
      sql: """
        INSERT INTO "days" ("date", "pattern", "start", "note", "people")
          VALUES ('2026-10-01', 'day', '07:00', 'メモ', 'c1');
        INSERT INTO "patterns" (
          "id", "name", "emoji", "symbol", "icon", "color", "start", "end", "countsAsOff",
          "nextDay", "archived"
        ) VALUES ('day', '日勤', '☀️', '日', 'sun', 1, '09:00', '18:00', 0, NULL, 0),
          ('off', '休み', '🌙', '休', 'moon', 2, NULL, NULL, 1, NULL, 1);
        INSERT INTO "patternOrder" ("position", "patternID") VALUES (0, 'off'), (1, 'day');
        INSERT INTO "repeatOrders" (
          "position", "start", "anchor", "sequence", "holidaysOff", "holidayShift",
          "holidayCountry"
        ) VALUES (0, '2026-11-01', NULL, 'day off', 1, 'off', 'JP');
        INSERT INTO "groupMembers" ("groupID", "userID", "displayName", "joinedAtMs")
          VALUES ('g', 'u', 'しんご', 1);
        INSERT INTO "memberDays" ("groupID", "userID", "date", "pattern", "end")
          VALUES ('g', 'u', '2026-10-02', 'night', '10:00');
        INSERT INTO "memberPatterns" (
          "groupID", "userID", "id", "name", "emoji", "symbol", "icon", "color", "start", "end",
          "countsAsOff", "nextDay"
        ) VALUES ('g', 'u', 'night', '夜勤', '🌙', '夜', 'moon', 3, '16:30', '09:30', 0, NULL);
        INSERT INTO "memberOrders" (
          "groupID", "userID", "position", "start", "anchor", "sequence", "holidaysOff",
          "holidayShift", "holidayCountry"
        ) VALUES ('g', 'u', 0, '2026-11-01', NULL, 'night', 0, NULL, 'JP');
        """)
  }
  try migrator.migrate(database)
  try database.read { db in
    #expect(
      try DayRow.fetchAll(db)
        == [
          DayRow(
            date: "2026-10-01", pattern: "day", start: "07:00", end: nil, note: "メモ",
            people: "c1", calendarID: "")
        ])
    #expect(try PatternRow.base.fetchAll(db).map(\.id).sorted() == ["day", "off"])
    #expect(try OwnValues.patterns(in: db).map(\.id) == ["off", "day"])
    #expect(try OwnValues.patterns(in: db).first?.archived == true)
    #expect(
      try OwnValues.repeatOrders(in: db)
        == [
          RepeatOrder(
            sequence: ["day", "off"], start: Day("2026-11-01")!, holidaysOff: true,
            holidayShift: "off", holidayCountry: "JP")
        ])
    #expect(try OwnValues.blanks(in: db) == .unentered)
    #expect(try MemberDayRow.fetchAll(db).map(\.calendarID) == [""])
    #expect(try MemberPatternRow.fetchAll(db).map(\.calendarID) == [""])
    #expect(try MemberOrderRow.fetchAll(db).map(\.calendarID) == [""])
    #expect(try GroupMemberRow.fetchAll(db).map(\.shownCalendars) == [nil])
    let members = try GroupSync.members(
      of: "g", from: Day("2026-10-01")!, through: Day("2026-10-31")!, in: db)
    #expect(members.first?.calendar.shown(from: Day("2026-10-02")!, through: Day("2026-10-02")!)
      == [Day("2026-10-02")!: DayEntry(shift: "night", end: "10:00")])
  }
}

/// A value of the calendar `calendarID`, at `cursor`.
private func calendarChanges(_ calendarID: String, shift: String, cursor: UInt64)
  -> [Pochical_V1_Change]
{
  var pattern = Pochical_V1_Pattern()
  pattern.name = shift
  pattern.countsAsOff = true
  var patternValue = Pochical_V1_PatternValue()
  patternValue.calendarID = calendarID
  patternValue.id = shift
  patternValue.pattern = pattern
  var order = Pochical_V1_PatternOrder()
  order.calendarID = calendarID
  order.ids = [shift]
  var repeatOrder = Pochical_V1_RepeatOrder()
  repeatOrder.start = "2026-10-10"
  repeatOrder.sequence = [shift]
  repeatOrder.holidayCountry = "JP"
  var orders = Pochical_V1_RepeatOrders()
  orders.calendarID = calendarID
  orders.orders = [repeatOrder]
  var day = Pochical_V1_DayValue()
  day.calendarID = calendarID
  day.date = "2026-10-01"
  day.field = .pattern
  day.value = shift
  var changes = [Pochical_V1_Change(), Pochical_V1_Change(), Pochical_V1_Change(), Pochical_V1_Change()]
  changes[0].pattern = patternValue
  changes[1].patternOrder = order
  changes[2].repeatOrders = orders
  changes[3].day = day
  for index in changes.indices {
    changes[index].cursor = cursor + UInt64(index)
  }
  return changes
}

/// Every reader of the person's own days reads the base calendar alone (but
/// Holdings, which counts every calendar): a second calendar's day, pattern
/// and order, kept beside it, shows nowhere else.
@Test func readersOfThePersonsDaysReadTheBaseCalendarAlone() throws {
  let database = try appDatabase()
  let today = Day("2026-10-05")!
  try database.write { db in
    try Sync.take(calendarChanges("", shift: "off", cursor: 1), in: db)
    try Sync.take(calendarChanges("plans", shift: "live", cursor: 10), in: db)
    var joined = Pochical_V1_Change()
    joined.member.userID = "u"
    joined.member.displayName = "しんご"
    var day = Pochical_V1_Change()
    day.memberDay.userID = "u"
    day.memberDay.day = calendarChanges("plans", shift: "live", cursor: 1)[3].day
    try GroupSync.take([joined, day], of: "g", in: db)
  }
  try database.read { db in
    // Kept, each under its calendar.
    #expect(try DayRow.fetchCount(db) == 2)
    #expect(try PatternRow.fetchCount(db) == 2)
    #expect(try RepeatOrderRow.fetchCount(db) == 2)
    #expect(try MemberDayRow.where { $0.calendarID.eq("plans") }.fetchCount(db) == 1)

    let calendar = try OwnCalendar(db)
    #expect(calendar.patterns.map(\.id) == ["off"])
    #expect(
      calendar.shown(from: Day("2026-10-01")!, through: Day("2026-10-10")!).mapValues(\.shift)
        == [Day("2026-10-01")!: "off", Day("2026-10-10")!: "off"])
    #expect(try OwnValues.patterns(in: db).map(\.id) == ["off"])
    #expect(try OwnValues.repeatOrders(in: db).map(\.sequence) == [["off"]])
    #expect(
      try OwnValues.ownDays(from: Day("2026-10-01")!, through: Day("2026-10-31")!, in: db)
        == [Day("2026-10-01")!: OwnDay(shift: "off")])
    // What the account holds counts every calendar, as the server does.
    #expect(try Holdings.onDevice(in: db).shiftDays == 2)

    let entry = calendar.widgetEntry(
      at: today.date(at: 12 * 60, in: .current), week: DeviceSettings.Week())
    #expect(entry.offs.next?.day.date == Day("2026-10-10")!)
    #expect(entry.upcoming.allSatisfy { $0.pattern?.id != "live" })

    let members = try GroupSync.members(
      of: "g", from: Day("2026-10-01")!, through: Day("2026-10-31")!, in: db)
    #expect(members.map(\.userID) == ["u"])
    #expect(
      members.first?.calendar.shown(from: Day("2026-10-01")!, through: Day("2026-10-31")!)
        == [:])
  }
}

/// What the server sends of the user's calendars is kept as it came, and
/// the base calendar's blank days go back as its whole value, what this
/// app does not set kept as it was.
@Test func aCalendarsValueIsKeptAndItsBlanksGoBackWhole() throws {
  let database = try appDatabase()
  try database.write { db in
    var calendar = Pochical_V1_Calendar()
    calendar.name = "シフト"
    calendar.notifyChanges = false
    calendar.planSet = "p"
    var value = Pochical_V1_CalendarValue()
    value.calendar = calendar
    value.hlc.physicalMs = 5_000
    var order = Pochical_V1_CalendarOrder()
    order.ids = ["", "plans"]
    var shares = Pochical_V1_CalendarShares()
    shares.groupID = "g"
    shares.calendarIds = []
    var changes = [Pochical_V1_Change(), Pochical_V1_Change(), Pochical_V1_Change()]
    changes[0].calendar = value
    changes[1].calendarOrder = order
    changes[2].calendarShares = shares
    try Sync.take(changes, in: db)
    #expect(try OwnValues.blanks(in: db) == .unentered)
    #expect(try CalendarOrderRow.order(by: \.position).fetchAll(db).map(\.calendarID) == ["", "plans"])
    #expect(try CalendarShareRow.fetchAll(db) == [CalendarShareRow(groupID: "g", calendarIDs: "[]")])
    // The "" calendar's id stays apart from none.
    shares.calendarIds = [""]
    changes[2].calendarShares = shares
    changes[2].cursor = 9
    try Sync.take([changes[2]], in: db)
    #expect(try CalendarShareRow.fetchAll(db) == [CalendarShareRow(groupID: "g", calendarIDs: #"[""]"#)])

    try OwnValues.setBlanks(.off, now: 6_000, in: db)
    #expect(try OwnValues.blanks(in: db) == .off)
    let (frames, _) = try Sync.frames(after: 0, in: db)
    #expect(frames.count == 1)
    let sent = try #require(frames.first?.calendarEdits.edits.first?.calendar)
    #expect(sent.id == "")
    #expect(sent.calendar.blanks == .off)
    #expect(sent.calendar.name == "シフト")
    #expect(sent.calendar.notifyChanges == false)
    #expect(sent.calendar.planSet == "p")
    // Choosing it again sends nothing.
    try OwnValues.setBlanks(.off, now: 7_000, in: db)
    #expect(try Sync.frames(after: 0, in: db).0.first?.calendarEdits.edits.first?.calendar.hlc == sent.hlc)
    #expect(sent.hlc.physicalMs > 5_000)
  }
}

/// Under 休み the calendar's blank days inside what is entered are off: the
/// summary counts them, the widgets take one as the next day off, and
/// 完了 asks nothing.
@Test func theBaseCalendarsBlanksAreReadByItsReaders() throws {
  let database = try appDatabase()
  try database.write { db in
    try Sync.take(calendarChanges("", shift: "day", cursor: 1), in: db)
    var pattern = Pochical_V1_PatternValue()
    pattern.id = "day"
    pattern.pattern.name = "日勤"
    var change = Pochical_V1_Change()
    change.pattern = pattern
    change.cursor = 20
    try Sync.take([change], in: db)
    try OwnValues.setBlanks(.off, now: 1_000, in: db)
  }
  try database.read { db in
    let calendar = try OwnCalendar(db)
    #expect(calendar.blanks.stretch == Stretch(first: Day("2026-10-01")!, last: nil))
    let summary = calendar.summary(of: Period(of: Day("2026-10-01")!, start: 1))
    // 10/1 and 10/10 to 10/31 are 日勤; 10/2 to 10/9 are off.
    #expect(summary.daysOff == 8)
    #expect(summary.blankOff == 8)
    #expect(summary.unfilled == 0)
    let entry = calendar.widgetEntry(
      at: Day("2026-10-01")!.date(at: 12 * 60, in: .current), week: DeviceSettings.Week())
    #expect(entry.offs.next?.day.date == Day("2026-10-02")!)
    #expect(entry.upcoming[1].blank == .off)
    #expect(entry.upcoming[1].off)
  }
}

/// A group reads a member's blank days by their `""` calendar's value, the
/// stretch made from every day it holds of them, not only the days read:
/// a blank day off counts toward みんな休み, and one whose calendar is of
/// plans is left out of it.
@Test func aGroupReadsItsMembersBlankDays() throws {
  let database = try appDatabase()
  func member(_ userID: String, blanks: Pochical_V1_Calendar.Blanks, days: [String: String], cursor: UInt64)
    -> [Pochical_V1_Change]
  {
    var joined = Pochical_V1_Change()
    joined.member.userID = userID
    joined.member.displayName = userID
    joined.member.joinedAtMs = Int64(cursor)
    var pattern = Pochical_V1_Change()
    pattern.memberPattern.userID = userID
    pattern.memberPattern.pattern.id = "work"
    pattern.memberPattern.pattern.pattern.name = "日勤"
    var calendar = Pochical_V1_Change()
    calendar.memberCalendar.userID = userID
    calendar.memberCalendar.calendar.calendar.blanks = blanks
    let entered = days.map { date, shift in
      var day = Pochical_V1_Change()
      day.memberDay.userID = userID
      day.memberDay.day.date = date
      day.memberDay.day.field = .pattern
      day.memberDay.day.value = shift
      return day
    }
    var changes = [joined, pattern, calendar] + entered
    for index in changes.indices {
      changes[index].cursor = cursor + UInt64(index)
    }
    return changes
  }
  try database.write { db in
    try GroupSync.take(
      member("aya", blanks: .off, days: ["2026-09-30": "work", "2026-11-02": "work"], cursor: 1)
        + member("ken", blanks: .unspecified, days: [:], cursor: 10), of: "g", in: db)
  }
  let day = Day("2026-10-15")!
  try database.read { db in
    let members = try GroupSync.members(of: "g", from: day, through: day, in: db)
    #expect(members.map { $0.calendar.blanks.blank(on: day) } == [.off, .unentered])
    #expect(members.first?.calendar.offDays(from: day, through: day) == [day: true])
    #expect(Together.days(of: members, from: day, through: day).unsure)
  }
  try database.write { db in
    try GroupSync.take(member("ken", blanks: .none, days: [:], cursor: 20), of: "g", in: db)
  }
  try database.read { db in
    let members = try GroupSync.members(of: "g", from: day, through: day, in: db)
    // ken's calendar is of plans: aya alone is left, and one shares no day off.
    #expect(Together.counted(members).map(\.userID) == ["aya"])
    #expect(Together.days(of: members, from: day, through: day) == ([], false))
  }
}
