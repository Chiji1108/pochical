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
    #expect(try PatternRow.of("").fetchAll(db).map(\.id).sorted() == ["day", "off"])
    #expect(try OwnValues.patterns(of: "", in: db).map(\.id) == ["off", "day"])
    #expect(try OwnValues.patterns(of: "", in: db).first?.archived == true)
    #expect(
      try OwnValues.repeatOrders(of: "", in: db)
        == [
          RepeatOrder(
            sequence: ["day", "off"], start: Day("2026-11-01")!, holidaysOff: true,
            holidayShift: "off", holidayCountry: "JP")
        ])
    #expect(try OwnValues.blanks(of: "", in: db) == .unentered)
    #expect(try MemberDayRow.fetchAll(db).map(\.calendarID) == [""])
    #expect(try MemberPatternRow.fetchAll(db).map(\.calendarID) == [""])
    #expect(try MemberOrderRow.fetchAll(db).map(\.calendarID) == [""])
    #expect(try GroupMemberRow.fetchAll(db).map(\.shownCalendars) == [nil])
    let members = try GroupSync.members(
      of: "g", from: Day("2026-10-01")!, through: Day("2026-10-31")!, in: db)
    #expect(members.first?.calendars.first?.shown(from: Day("2026-10-02")!, through: Day("2026-10-02")!)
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

/// Every reader of the person's own days reads the calendar it is given
/// (but Holdings, which counts every calendar): a second calendar's day,
/// pattern and order, kept beside the first, shows only where that one is
/// read, and a group shows of a member the calendars they show it alone.
@Test func eachReaderReadsTheCalendarItIsGiven() throws {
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

    for (id, shift) in [("" as CalendarID, "off"), ("plans", "live")] {
      let calendar = try OwnCalendar(db, of: id)
      #expect(calendar.patterns.map(\.id) == [shift])
      #expect(
        calendar.shown(from: Day("2026-10-01")!, through: Day("2026-10-10")!).mapValues(\.shift)
          == [Day("2026-10-01")!: shift, Day("2026-10-10")!: shift])
      #expect(try OwnValues.patterns(of: id, in: db).map(\.id) == [shift])
      #expect(try OwnValues.repeatOrders(of: id, in: db).map(\.sequence) == [[shift]])
      #expect(
        try OwnValues.ownDays(
          from: Day("2026-10-01")!, through: Day("2026-10-31")!, of: id, in: db)
          == [Day("2026-10-01")!: OwnDay(shift: shift)])
    }
    // What the account holds counts every calendar, as the server does.
    #expect(try Holdings.onDevice(in: db).shiftDays == 2)

    let entry = try OwnCalendar(db, of: "").widgetEntry(
      of: "", at: today.date(at: 12 * 60, in: .current), week: DeviceSettings.Week())
    #expect(entry.offs.next?.day.date == Day("2026-10-10")!)
    #expect(entry.upcoming.allSatisfy { $0.pattern?.id != "live" })

    let members = try GroupSync.members(
      of: "g", from: Day("2026-10-01")!, through: Day("2026-10-31")!, in: db)
    #expect(members.map(\.userID) == ["u"])
    #expect(
      members.first?.calendars.map { $0.shown(from: Day("2026-10-01")!, through: Day("2026-10-31")!) }
        == [[:]])
  }
}

/// The calendars a group is shown, kept by their ids alone before each had
/// settings, are those shown after, with nothing set.
@Test func theCalendarsShownKeptAsIDsAreMigrated() throws {
  let database = try DatabaseQueue()
  try migrator.migrate(database, upTo: "Keep calendars")
  try database.write { db in
    try db.execute(
      sql: #"INSERT INTO "calendarShares" VALUES ('a', '["","plans"]'), ('b', '[]')"#)
  }
  try migrator.migrate(database)
  try database.read { db in
    let rows = try CalendarShareRow.order(by: \.groupID).fetchAll(db)
    #expect(rows.map(\.groupID) == ["a", "b"])
    let shares = try rows.map { try Pochical_V1_CalendarShares(serializedBytes: $0.shares) }
    #expect(shares.map(\.groupID) == ["a", "b"])
    #expect(shares.map { $0.calendars.map(\.calendarID) } == [["", "plans"], []])
    #expect(shares[0].calendars.allSatisfy { !$0.hasNotifyChanges })
  }
}

/// What the server sends of the user's calendars is kept as it came, and
/// a calendar's blank days go back as its whole value, what this
/// app does not set kept as it was.
@Test func aCalendarsValueIsKeptAndItsBlanksGoBackWhole() throws {
  let database = try appDatabase()
  try database.write { db in
    var calendar = Pochical_V1_Calendar()
    calendar.name = "シフト"
    calendar.remind = false
    calendar.planSet = "p"
    var value = Pochical_V1_CalendarValue()
    value.calendar = calendar
    value.hlc.physicalMs = 5_000
    var order = Pochical_V1_CalendarOrder()
    order.ids = ["", "plans"]
    var shares = Pochical_V1_CalendarShares()
    shares.groupID = "g"
    var changes = [Pochical_V1_Change(), Pochical_V1_Change(), Pochical_V1_Change()]
    changes[0].calendar = value
    changes[1].calendarOrder = order
    changes[2].calendarShares = shares
    try Sync.take(changes, in: db)
    #expect(try OwnValues.blanks(of: "", in: db) == .unentered)
    #expect(try CalendarOrderRow.order(by: \.position).fetchAll(db).map(\.calendarID) == ["", "plans"])
    #expect(try CalendarShareRow.fetchAll(db) == [CalendarShareRow(groupID: "g", shares: try shares.serializedData())])
    // The "" calendar stays apart from none, and whether its changes are
    // told as it is, unset or not.
    shares.calendars = [.with { _ in }, .with { $0.calendarID = "plans"; $0.notifyChanges = false }]
    changes[2].calendarShares = shares
    changes[2].cursor = 9
    try Sync.take([changes[2]], in: db)
    let kept = try Pochical_V1_CalendarShares(
      serializedBytes: #require(try CalendarShareRow.fetchAll(db).first).shares)
    #expect(kept == shares)
    #expect(kept.calendars.map(\.calendarID) == ["", "plans"])
    #expect(kept.calendars.map(\.hasNotifyChanges) == [false, true])

    try OwnValues.setBlanks(.off, of: "", now: 6_000, in: db)
    #expect(try OwnValues.blanks(of: "", in: db) == .off)
    let (frames, _) = try Sync.frames(after: 0, in: db)
    #expect(frames.count == 1)
    let sent = try #require(frames.first?.calendarEdits.edits.first?.calendar)
    #expect(sent.id == "")
    #expect(sent.calendar.blanks == .off)
    #expect(sent.calendar.name == "シフト")
    #expect(sent.calendar.hasRemind && !sent.calendar.remind)
    #expect(sent.calendar.planSet == "p")
    // Choosing it again sends nothing.
    try OwnValues.setBlanks(.off, of: "", now: 7_000, in: db)
    #expect(try Sync.frames(after: 0, in: db).0.first?.calendarEdits.edits.first?.calendar.hlc == sent.hlc)
    #expect(sent.hlc.physicalMs > 5_000)
  }
}

/// Under 休み the calendar's blank days inside what is entered are off: the
/// summary counts them, the widgets take one as the next day off, and
/// 完了 asks nothing.
@Test func aCalendarsBlanksAreReadByItsReaders() throws {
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
    try OwnValues.setBlanks(.off, of: "", now: 1_000, in: db)
  }
  try database.read { db in
    let calendar = try OwnCalendar(db, of: "")
    #expect(calendar.blanks.stretch == Stretch(first: Day("2026-10-01")!, last: nil))
    let summary = calendar.summary(of: Period(of: Day("2026-10-01")!, start: 1))
    // 10/1 and 10/10 to 10/31 are 日勤; 10/2 to 10/9 are off.
    #expect(summary.daysOff == 8)
    #expect(summary.blankOff == 8)
    #expect(summary.unfilled == 0)
    let entry = calendar.widgetEntry(
      of: "", at: Day("2026-10-01")!.date(at: 12 * 60, in: .current), week: DeviceSettings.Week())
    #expect(entry.offs.next?.day.date == Day("2026-10-02")!)
    #expect(entry.upcoming[1].blank == .off)
    #expect(entry.upcoming[1].off)
  }
}

/// A group reads a member's blank days by their calendar's value, the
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
    #expect(members.map { $0.calendars[0].blanks.blank(on: day) } == [.off, .unentered])
    #expect(members.first?.offDays(from: day, through: day) == [day: true])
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

/// spec/vectors/calendars.json: the calendars in the order the apps list
/// them, those its page shows and what a tap in its menu makes of them,
/// the one a widget reads, the one the shortcuts read, the
/// switches' defaults, whether a group is told of one's changes, the rows
/// a member has in a group's tables, and the シフトの期間 each pages by.
struct CalendarsVectors: Decodable, Sendable {
  struct ShownCase: VectorCase {
    let name: String
    let kept: [CalendarID]
    let order: [CalendarID]
    let expected: [CalendarID]
  }

  struct TogetherCase: VectorCase {
    let name: String
    let kept: [CalendarID]
    let order: [CalendarID]
    let picked: [CalendarID]?
    let expected: [CalendarID]
  }

  struct CheckedCase: VectorCase {
    let name: String
    let kept: [CalendarID]
    let order: [CalendarID]
    let picked: [CalendarID]
    let tapped: CalendarID
    let expected: [CalendarID]
  }

  struct WidgetCase: VectorCase {
    let name: String
    let kept: [CalendarID]
    let order: [CalendarID]
    let picked: CalendarID?
    let expected: CalendarID
  }

  struct FixedCase: VectorCase {
    let name: String
    /// What each calendar's blank days mean, as blanks.json words them.
    let kept: [CalendarID: String]
    let order: [CalendarID]
    let expected: CalendarID
  }

  struct Switches: Decodable, Sendable, Equatable {
    let remind: Bool
    let deviceCalendar: Bool
  }

  struct SwitchesCase: VectorCase {
    let name: String
    let blanks: String
    let remind: Bool?
    let deviceCalendar: Bool?
    let expected: Switches
  }

  struct NotifyCase: VectorCase {
    let name: String
    let blanks: String
    let set: Bool?
    let expected: Bool
  }

  struct MemberRowsCase: VectorCase {
    struct Shown: Decodable, Sendable {
      let id: String
      let blanks: String
    }

    struct Row: Decodable, Sendable, Equatable {
      let id: String
      let named: Bool
    }

    let name: String
    let shown: [Shown]
    let expected: [Row]
  }

  struct PeriodCase: VectorCase {
    let name: String
    let blanks: String
    let periodStartDay: Int?
    /// The account's period.v2, null for none.
    let account: Int?
    let expected: Int
  }

  let shown: [ShownCase]
  let together: [TogetherCase]
  let checked: [CheckedCase]
  let widget: [WidgetCase]
  let fixed: [FixedCase]
  let switches: [SwitchesCase]
  let notify: [NotifyCase]
  let memberRows: [MemberRowsCase]
  let period: [PeriodCase]
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).shown)
func calendarsShown(_ vector: CalendarsVectors.ShownCase) {
  #expect(shownCalendars(kept: Set(vector.kept), order: vector.order) == vector.expected)
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).together)
func theCalendarsTogether(_ vector: CalendarsVectors.TogetherCase) {
  let shown = shownCalendars(kept: Set(vector.kept), order: vector.order)
  #expect(togetherCalendars(vector.picked, of: shown) == vector.expected)
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).checked)
func aCalendarTappedInTheMenu(_ vector: CalendarsVectors.CheckedCase) {
  let shown = shownCalendars(kept: Set(vector.kept), order: vector.order)
  #expect(checkedCalendars(vector.picked, tapping: vector.tapped, of: shown) == vector.expected)
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).widget)
func aWidgetsCalendar(_ vector: CalendarsVectors.WidgetCase) {
  let shown = shownCalendars(kept: Set(vector.kept), order: vector.order)
  #expect(pickedCalendar(vector.picked, of: shown) == vector.expected)
}

/// A calendar's blank days as blanks.json words them.
private func blank(_ word: String) -> Blank {
  switch word {
  case "off": .off
  case "none": .nothing
  default: .unentered
  }
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).fixed)
func theShortcutsCalendar(_ vector: CalendarsVectors.FixedCase) {
  let shown = shownCalendars(kept: Set(vector.kept.keys), order: vector.order).map { id in
    KeptCalendar(id: id, .with { $0.blanks = blank(vector.kept[id] ?? "").wire })
  }
  #expect(fixedCalendar(of: shown) == vector.expected)
}

/// A control and a shortcut read the calendar picked for them, plans'
/// too, and Siri's once it is deleted or with none picked.
@Test(arguments: [("oshi", "oshi"), ("gone", "kenta"), (nil, "kenta")] as [(CalendarID?, CalendarID)])
func aControlsCalendar(picked: CalendarID?, expected: CalendarID) {
  let shown = [("oshi", "none"), ("kenta", "off"), ("", "unentered")].map { id, blanks in
    KeptCalendar(id: CalendarID(id), .with { $0.blanks = blank(blanks).wire })
  }
  #expect(answeringCalendar(picked, of: shown) == expected)
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).switches)
func calendarSwitchesOn(_ vector: CalendarsVectors.SwitchesCase) throws {
  let on = calendarSwitches(
    blanks: blank(vector.blanks), remind: vector.remind, deviceCalendar: vector.deviceCalendar)
  #expect(CalendarsVectors.Switches(remind: on.remind, deviceCalendar: on.deviceCalendar)
    == vector.expected)
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).notify)
func aCalendarsChangesTold(_ vector: CalendarsVectors.NotifyCase) {
  #expect(
    calendarTellsChanges(blanks: blank(vector.blanks), set: vector.set) == vector.expected)
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).memberRows)
func aMembersRows(_ vector: CalendarsVectors.MemberRowsCase) {
  let rows = memberRows(vector.shown.map { ($0.id, blank($0.blanks)) })
  #expect(
    rows.map { CalendarsVectors.MemberRowsCase.Row(id: $0.id, named: $0.named) } == vector.expected)
}

@Test(arguments: try vectors("calendars", as: CalendarsVectors.self).period)
func aCalendarsPeriod(_ vector: CalendarsVectors.PeriodCase) {
  let account = vector.account.map(ShiftPeriod.init(start:)) ?? ShiftPeriod()
  let kept = KeptCalendar(
    id: "",
    .with {
      $0.blanks = blank(vector.blanks).wire
      if let start = vector.periodStartDay { $0.periodStartDay = Int32(start) }
    })
  #expect(kept.period(account: account).start == vector.expected)
}

/// A calendar's シフトの期間 goes back as its whole value, the rest as
/// kept; one no month has is not kept.
@Test func aCalendarsPeriodGoesBackWhole() throws {
  let database = try appDatabase()
  try database.write { db in
    try OwnValues.renameCalendar("", to: "病院", now: 1_000, in: db)
    try OwnValues.setPeriod(15, of: "", now: 2_000, in: db)
    let calendar = try #require(try OwnValues.calendars(in: db).first)
    #expect(calendar.periodStart == 15)
    #expect(calendar.period(account: ShiftPeriod(start: 20)).start == 15)
    let (frames, _) = try Sync.frames(after: 0, in: db)
    let last = try #require(frames.last?.calendarEdits.edits.last?.calendar.calendar)
    #expect(last.periodStartDay == 15)
    #expect(last.name == "病院")
    #expect(throws: Unfit.self) {
      try OwnValues.setPeriod(29, of: "", now: 3_000, in: db)
    }
    #expect(try OwnValues.calendars(in: db).first?.periodStart == 15)
  }
}

/// A calendar of plans is made with its set's patterns and their order,
/// its value going out before them, and last in the calendars' order; one
/// of shifts with none, its blank days not entered yet. Each is listed
/// at once, the `""` calendar first as it is kept with no value.
@Test func aCalendarIsMadeWithItsValueFirstAndLastInTheOrder() throws {
  let database = try appDatabase()
  try database.write { db in
    #expect(try OwnValues.calendars(in: db).map(\.id) == [""])
    let oshi = try #require(ReadyPatterns.planSets.first)
    let plans = try OwnValues.makeCalendar(named: "推し活", plans: oshi, periodStart: 1, now: 1_000, in: db)
    let shifts = try OwnValues.makeCalendar(named: "", plans: nil, periodStart: 1, now: 2_000, in: db)
    #expect(plans.id == plans.id.lowercased())
    #expect(UUID(uuidString: plans.id) != nil)

    let listed = try OwnValues.calendars(in: db)
    #expect(listed.map(\.id) == ["", plans, shifts])
    #expect(listed.map(\.name) == ["シフト", "推し活", "シフト"])
    #expect(listed[1].blanks == .nothing)
    #expect(listed[1].planSet == "oshi")
    #expect(listed[1].reminds == false)
    #expect(listed[1].addsToDeviceCalendar == false)
    #expect(listed[2].blanks == .unentered)
    #expect(listed[2].reminds)
    #expect(try OwnValues.patterns(of: plans, in: db).map(\.id) == oshi.patterns.map(\.id))
    #expect(try OwnValues.patterns(of: shifts, in: db).isEmpty)
    #expect(try OwnValues.patterns(of: "", in: db).isEmpty)

    let (frames, _) = try Sync.frames(after: 0, in: db)
    // The calendar, its patterns, then its order among the calendars.
    #expect(frames.count == 3)
    #expect(frames[0].calendarEdits.edits.map(\.calendar.id) == [plans.id])
    #expect(frames[1].patternEdits.edits.allSatisfy {
      $0.pattern.calendarID == plans.id || $0.order.calendarID == plans.id
    })
    #expect(frames[1].patternEdits.edits.last?.order.ids == oshi.patterns.map(\.id))
    let calendarEdits = frames[2].calendarEdits.edits
    #expect(calendarEdits.count == 3)
    #expect(calendarEdits[0].order.ids == ["", plans.id])
    #expect(calendarEdits[1].calendar.id == shifts.id)
    #expect(calendarEdits[2].order.ids == ["", plans.id, shifts.id])

    // A name the server would refuse makes none.
    #expect(throws: Unfit.self) {
      try OwnValues.makeCalendar(named: "  ", plans: nil, periodStart: 1, now: 3_000, in: db)
    }
    #expect(try OwnValues.calendars(in: db).count == 3)
  }
}

/// A calendar is made with a シフトの期間 of its own in its one value: the
/// month where none is asked, so it never takes the account's of before,
/// else the answer; one no month has makes none.
@Test func aCalendarIsMadeWithItsOwnPeriod() throws {
  let database = try appDatabase()
  try database.write { db in
    let unasked = try OwnValues.makeCalendar(named: "副業", plans: nil, periodStart: 1, now: 1_000, in: db)
    let answered = try OwnValues.makeCalendar(named: "病院", plans: nil, periodStart: 20, now: 2_000, in: db)
    let listed = try OwnValues.calendars(in: db)
    let account = ShiftPeriod(start: 15)
    #expect(listed.first { $0.id == unasked }?.periodStart == 1)
    #expect(listed.first { $0.id == unasked }?.period(account: account).start == 1)
    #expect(listed.first { $0.id == answered }?.period(account: account).start == 20)
    let made = try Sync.frames(after: 0, in: db).0.flatMap(\.calendarEdits.edits)
      .filter { $0.calendar.id == unasked.id }
    #expect(made.count == 1)
    #expect(made.first?.calendar.calendar.periodStartDay == 1)
    #expect(throws: Unfit.self) {
      try OwnValues.makeCalendar(named: "more", plans: nil, periodStart: 29, now: 3_000, in: db)
    }
  }
}

/// No more than `SyncLimits.calendars` are made.
@Test func noCalendarIsMadePastTheLimit() throws {
  let database = try appDatabase()
  try database.write { db in
    for index in 1..<SyncLimits.calendars {
      _ = try OwnValues.makeCalendar(named: "\(index)", plans: nil, periodStart: 1, now: Int64(index), in: db)
    }
    #expect(try OwnValues.calendars(in: db).count == SyncLimits.calendars)
    #expect(throws: Unfit.self) {
      try OwnValues.makeCalendar(named: "more", plans: nil, periodStart: 1, now: 100, in: db)
    }
  }
}

/// A calendar deleted goes from the list at once, the `""` one too once
/// its deletion is known, and the account's last is never deleted.
@Test func aCalendarDeletedGoesAndTheLastStays() throws {
  let database = try appDatabase()
  try database.write { db in
    let other = try OwnValues.makeCalendar(named: "けんた", plans: nil, periodStart: 1, now: 1_000, in: db)
    try OwnValues.deleteCalendar("", now: 2_000, in: db)
    #expect(try OwnValues.calendars(in: db).map(\.id) == [other])
    #expect(throws: LastCalendar.self) {
      try OwnValues.deleteCalendar(other, now: 3_000, in: db)
    }
    let (frames, _) = try Sync.frames(after: 0, in: db)
    let deleted = try #require(frames.last?.calendarEdits.edits.last?.calendar)
    #expect(deleted.id == "")
    #expect(!deleted.hasCalendar)

    // The server's answer settles it, its values before its Acked: ""
    // stays deleted with no edit waiting.
    let waiting = try OutboxEdit.order(by: \.id).fetchAll(db)
    var changes = try waiting.map { try Pochical_V1_Change(serializedBytes: $0.change) }
    for index in changes.indices {
      changes[index].cursor = UInt64(index + 1)
    }
    try Sync.take(changes, in: db)
    try OwnValues.acknowledge(waiting.map(\.opID), in: db)
    #expect(try OwnValues.calendars(in: db).map(\.id) == [other])
  }
}

/// A calendar's name and switches go back as its whole value; one set as
/// it is sends nothing.
@Test func aCalendarsNameAndSwitchesGoBackWhole() throws {
  let database = try appDatabase()
  try database.write { db in
    try OwnValues.renameCalendar("", to: "病院", now: 1_000, in: db)
    try OwnValues.setReminds(false, of: "", now: 2_000, in: db)
    try OwnValues.setAddsToDeviceCalendar(true, of: "", now: 3_000, in: db)
    let calendar = try #require(try OwnValues.calendars(in: db).first)
    #expect(calendar.name == "病院")
    #expect(!calendar.reminds)
    #expect(calendar.addsToDeviceCalendar)
    let (frames, _) = try Sync.frames(after: 0, in: db)
    let last = try #require(frames.last?.calendarEdits.edits.last?.calendar.calendar)
    #expect(last.name == "病院")
    #expect(last.hasRemind && !last.remind)
    #expect(last.hasAddToDeviceCalendar && last.addToDeviceCalendar)
    #expect(throws: Unfit.self) {
      try OwnValues.renameCalendar("", to: String(repeating: "あ", count: 21), now: 4_000, in: db)
    }
  }
}

/// The calendars' order goes as one value, and a calendar it does not name
/// still shows, after.
@Test func theCalendarsAreReordered() throws {
  let database = try appDatabase()
  try database.write { db in
    let other = try OwnValues.makeCalendar(named: "けんた", plans: nil, periodStart: 1, now: 1_000, in: db)
    try OwnValues.orderCalendars([other, ""], now: 2_000, in: db)
    #expect(try OwnValues.calendars(in: db).map(\.id) == [other, ""])
    try OwnValues.orderCalendars([other], now: 3_000, in: db)
    #expect(try OwnValues.calendars(in: db).map(\.id) == [other, ""])
    #expect(throws: Unfit.self) {
      try OwnValues.orderCalendars([other, other], now: 4_000, in: db)
    }
  }
}

/// A new job's order in a calendar but `""` hides that calendar's days it
/// takes back while it waits, and no other calendar's.
@Test func aNewJobInAnotherCalendarTakesBackItsOwnDays() throws {
  let database = try appDatabase()
  try database.write { db in
    for (index, id) in ["", "plans"].enumerated() {
      var changes = calendarChanges(id, shift: id.isEmpty ? "off" : "live", cursor: UInt64(index * 10 + 1))
      changes[3].day.hlc.physicalMs = 1
      try Sync.take(changes, in: db)
    }
    let order = RepeatOrder(
      sequence: ["live"], start: Day("2026-09-01")!, holidaysOff: false, holidayCountry: "JP")
    try OwnValues.start(order, of: "plans", now: 1_000, in: db)
    #expect(try DayRow.of("plans").where { $0.date.eq("2026-10-01") }.fetchOne(db)?.pattern == nil)
    #expect(try DayRow.of("").where { $0.date.eq("2026-10-01") }.fetchOne(db)?.pattern == "off")
  }
}

/// The reminders and 自動で反映 read each calendar whose switch is on.
@Test func theSwitchedCalendarsAreReadForEachSwitch() throws {
  let database = try appDatabase()
  try database.write { db in
    _ = try OwnValues.makeCalendar(named: "推し活", plans: ReadyPatterns.planSets[0], periodStart: 1, now: 1_000, in: db)
    let shifts = try OwnValues.makeCalendar(named: "副業", plans: nil, periodStart: 1, now: 2_000, in: db)
    try OwnValues.setAddsToDeviceCalendar(false, of: shifts, now: 3_000, in: db)
  }
  try database.read { db in
    let shifts = try OwnValues.calendars(in: db)[2].id
    let reminded = try SwitchedCalendarsRequest(.remind).fetch(db).calendars
    let reflected = try SwitchedCalendarsRequest(.deviceCalendar).fetch(db).calendars
    #expect(reminded.map(\.id) == ["", shifts])
    #expect(reflected.map(\.id) == [""])
  }
}

/// The calendar shown is the one picked while it is listed, else the first
/// of the order, read with its days.
@Test func theCalendarShownIsOneListed() throws {
  let database = try appDatabase()
  let other = try database.write { db in
    try OwnValues.makeCalendar(named: "推し活", plans: ReadyPatterns.planSets[0], periodStart: 1, now: 1_000, in: db)
  }
  try database.read { db in
    let listed = try CalendarsRequest().fetch(db).home.map(\.id)
    #expect(listed == ["", other])
    #expect(pickedCalendar(other, of: listed) == other)
    #expect(pickedCalendar("gone", of: listed) == "")
    let picked = try BoundCalendarRequest(other).fetch(db)
    #expect(picked.kept?.name == "推し活")
    #expect(picked.calendar.patterns.map(\.id) == ReadyPatterns.planSets[0].patterns.map(\.id))
    #expect(try BoundCalendarRequest("gone").fetch(db).kept == nil)
  }
}

/// A day of two calendars reminded of is reminded of once for each, and a
/// pattern both have is listed once.
@Test func aDayOfTwoRemindedCalendarsIsRemindedOfForEach() throws {
  let database = try appDatabase()
  let days = try database.write { db in
    try Sync.take(calendarChanges("", shift: "off", cursor: 1), in: db)
    try Sync.take(calendarChanges("side", shift: "off", cursor: 10), in: db)
    return RemindedDays([
      IdentifiedCalendar(KeptCalendar(id: "", .init()), calendar: try OwnCalendar(db, of: "")),
      IdentifiedCalendar(KeptCalendar(id: "side", .init()), calendar: try OwnCalendar(db, of: "side")),
    ])
  }
  #expect(days.remindable(by: Reminder.defaults[0]).map { $0.patterns.map(\.id) } == [["off"], ["off"]])
  let day = Day("2026-10-01")!
  let firings = days.firings(of: Reminder.defaults[0], from: day, through: day)
  #expect(firings.map(\.calendar) == ["", "side"])
  #expect(firings.allSatisfy { $0.firing.shiftDay == day && $0.firing.title == "明日はoff" })
}

/// A screen bound to a calendar deleted since it opened, here or on
/// another device, writes nothing: not into the calendar shown in its
/// place, and not the deleted one back.
@Test func aWriteToACalendarGoneKeepsNothing() throws {
  let database = try appDatabase()
  try database.write { db in
    let here = try OwnValues.makeCalendar(named: "推し活", plans: nil, periodStart: 1, now: 1_000, in: db)
    let there = try OwnValues.makeCalendar(named: "けんた", plans: nil, periodStart: 1, now: 1_100, in: db)
    // The server has them.
    let made = try OutboxEdit.order(by: \.id).fetchAll(db)
    var changes = try made.map { try Pochical_V1_Change(serializedBytes: $0.change) }
    for index in changes.indices {
      changes[index].cursor = UInt64(index + 1)
    }
    try Sync.take(changes, in: db)
    try OwnValues.acknowledge(made.map(\.opID), in: db)
    try OwnValues.deleteCalendar(here, now: 2_000, in: db)
    // Deleted on another device: the server's change of it, with no
    // calendar.
    var deleted = Pochical_V1_Change()
    deleted.cursor = UInt64(changes.count + 1)
    deleted.calendar.id = there.id
    deleted.calendar.hlc = try OwnValues.nextClock(now: 2_100, in: db)
    try Sync.take([deleted], in: db)
    #expect(try OwnValues.calendars(in: db).map(\.id) == [""])

    let waiting = try OutboxEdit.fetchCount(db)
    let day = try #require(Day("2026-10-01"))
    let pattern = Pattern(id: "day", name: "日勤", emoji: "☀️", symbol: "日", icon: "sun", color: 1)
    for gone in [here, there] {
      #expect(try BoundCalendarRequest(gone).fetch(db).kept == nil)
      #expect(throws: CalendarGone.self) {
        try OwnValues.set(day, to: DayEntry(shift: "day"), of: gone, now: 3_000, in: db)
      }
      #expect(throws: CalendarGone.self) {
        try OwnValues.save(pattern, of: gone, now: 3_000, in: db)
      }
      #expect(throws: CalendarGone.self) {
        try OwnValues.order(["day"], of: gone, now: 3_000, in: db)
      }
      #expect(try DayRow.of(gone.id).fetchCount(db) == 0)
      #expect(try PatternRow.of(gone.id).fetchCount(db) == 0)
    }
    #expect(try OutboxEdit.fetchCount(db) == waiting)
    #expect(try BoundCalendarRequest("").fetch(db).kept?.id == "")
  }
}
