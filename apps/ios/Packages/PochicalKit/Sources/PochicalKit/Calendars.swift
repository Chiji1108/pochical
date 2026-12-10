import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData

// The user's calendars on the device (spec/sync-protocol.md, Calendars):
// every day, pattern, order of patterns and timeline of orders is of one
// calendar, `""` for all kept before there were calendars; what the server
// sends of the calendars themselves is kept beside them, as any value is.
// None is the person's main one: each reader reads the calendar it is
// given (the one shown, a widget's, each one a switch is on for).

/// A calendar's id: `""` for the one there was before calendars, a UUID
/// for one made since.
public typealias CalendarID = String

/// One of the user's calendars as the device shows it: its `Calendar`
/// message as the server or the device's waiting edit last set it, whole,
/// so an edit sends back what this app does not read as it came. A
/// calendar deleted or passed on has no row, nor one never set.
@Table("calendars")
struct CalendarRow: Hashable, Sendable {
  @Column(primaryKey: true)
  var id: String
  /// A `pochical.v1.Calendar`.
  var calendar: Data
}

/// The order the user's calendars are shown in, one row a place.
@Table("calendarOrder")
struct CalendarOrderRow: Hashable, Sendable {
  @Column(primaryKey: true)
  var position: Int
  var calendarID: String
}

/// Which of the user's calendars a group is shown, and whether each one's
/// changes are told there, as the server last sent it: a group with no row
/// is shown the `""` calendar alone.
@Table("calendarShares")
struct CalendarShareRow: Hashable, Sendable {
  @Column(primaryKey: true)
  var groupID: String
  /// A `pochical.v1.CalendarShares`, whole, as a calendar is kept.
  var shares: Data
}

/// Calendar ids as kept: a JSON array, so the `""` calendar's id stays
/// apart from none (`[""]` and `[]`), as Android keeps them.
func calendarIDsJSON(_ ids: [String]) throws -> String {
  String(decoding: try JSONEncoder().encode(ids), as: UTF8.self)
}

/// One of a member's calendars the group is shown (`MemberCalendar`).
@Table("memberCalendars")
struct MemberCalendarRow: Hashable, Sendable {
  var groupID: String
  var userID: String
  var calendarID: String
  /// A `pochical.v1.Calendar`.
  var calendar: Data
}

extension DayRow {
  /// The calendar's days.
  public static func of(_ calendar: CalendarID) -> Where<DayRow> {
    Self.where { $0.calendarID.eq(calendar) }
  }
}

extension PatternRow {
  /// The calendar's patterns.
  public static func of(_ calendar: CalendarID) -> Where<PatternRow> {
    Self.where { $0.calendarID.eq(calendar) }
  }
}

extension PatternOrderRow {
  /// The calendar's order of patterns.
  public static func of(_ calendar: CalendarID) -> Where<PatternOrderRow> {
    Self.where { $0.calendarID.eq(calendar) }
  }
}

extension RepeatOrderRow {
  /// The calendar's repeating orders.
  public static func of(_ calendar: CalendarID) -> Where<RepeatOrderRow> {
    Self.where { $0.calendarID.eq(calendar) }
  }
}

/// One of the person's calendars as the app lists it (spec/calendar.md,
/// Calendars): its name, what its blank days mean, its switches and its
/// シフトの期間.
public struct KeptCalendar: Hashable, Sendable, Identifiable {
  public let id: CalendarID
  /// Its name of its own, "" for none.
  public let ownName: String
  public let blanks: Blank
  /// リマインド: its shifts are reminded of.
  public let reminds: Bool
  /// 端末カレンダーに追加: 自動で反映 keeps it in the device's calendar.
  public let addsToDeviceCalendar: Bool
  /// The set of plans it was made with, "" for none.
  public let planSet: String
  /// The day its pages start on as it keeps it, nil for none of its own
  /// (`period(account:)`), or one no month has.
  public let periodStart: Int?

  init(id: CalendarID, _ calendar: Pochical_V1_Calendar) {
    self.id = id
    ownName = calendar.name
    blanks = calendar.blank
    let switches = calendarSwitches(
      blanks: blanks, remind: calendar.hasRemind ? calendar.remind : nil,
      deviceCalendar: calendar.hasAddToDeviceCalendar ? calendar.addToDeviceCalendar : nil)
    reminds = switches.remind
    addsToDeviceCalendar = switches.deviceCalendar
    planSet = calendar.planSet
    periodStart =
      calendar.hasPeriodStartDay && ShiftPeriod.starts.contains(Int(calendar.periodStartDay))
      ? Int(calendar.periodStartDay) : nil
  }

  /// Its シフトの期間, which its pages hold: its own, else `account`, the
  /// account's of before (period.v2), and the month for a calendar of
  /// plans (`calendarPeriod`).
  public func period(account: ShiftPeriod) -> ShiftPeriod {
    calendarPeriod(blanks: blanks, own: periodStart, account: account)
  }

  /// A calendar of shifts, not of plans: one whose blank days are not
  /// nothing.
  public var ofShifts: Bool { blanks != .nothing }

  /// Its name, else the one a calendar of its blanks is given: シフト, or
  /// 予定 for a calendar of plans.
  public var name: String {
    ownName.isEmpty ? (ofShifts ? "シフト" : "予定") : ownName
  }
}

/// Whether リマインド and 端末カレンダーに追加 are on for a calendar whose
/// blank days mean `blanks`, `remind` and `deviceCalendar` as kept (nil
/// unset): as set, else on, but for a calendar of plans off
/// (spec/vectors/calendars.json, switches).
public func calendarSwitches(blanks: Blank, remind: Bool?, deviceCalendar: Bool?)
  -> (remind: Bool, deviceCalendar: Bool)
{
  let unset = blanks != .nothing
  return (remind ?? unset, deviceCalendar ?? unset)
}

/// The シフトの期間 a calendar whose blank days mean `blanks` pages by: its
/// own start while it keeps one, else `account`, the one every calendar
/// had before each had its own (period.v2), and the month for a calendar
/// of plans whatever it keeps (spec/vectors/calendars.json, period).
public func calendarPeriod(blanks: Blank, own start: Int?, account: ShiftPeriod) -> ShiftPeriod {
  guard blanks != .nothing else { return ShiftPeriod() }
  return start.map(ShiftPeriod.init(start:)) ?? account
}

/// The calendars in the order the apps list them: those `order` names
/// that are `kept`, each once, in its order, then the kept ones it does
/// not name, by id, `""` first (spec/vectors/calendars.json, shown).
public func shownCalendars(kept: Set<CalendarID>, order: [CalendarID]) -> [CalendarID] {
  var listed: [CalendarID] = []
  var seen: Set<CalendarID> = []
  for id in order where kept.contains(id) && seen.insert(id).inserted {
    listed.append(id)
  }
  return listed + kept.subtracting(seen).sorted()
}

/// The calendars the calendar's page shows: those `picked`, checked in the
/// calendar menu as the device keeps them, that are still listed, in the
/// order of `shown`, else the first alone; the first of them is the
/// calendar shown wherever one is read (spec/vectors/calendars.json,
/// together). Empty only while none is listed.
public func togetherCalendars(_ picked: [CalendarID]?, of shown: [CalendarID]) -> [CalendarID] {
  let listed = shown.filter { picked?.contains($0) == true }
  return listed.isEmpty ? Array(shown.prefix(1)) : listed
}

/// What a tap on `tapped` in the calendar menu makes of `picked`, what
/// the page shows: taken out while another stays, put in when it is not
/// there, in the order of `shown`, the last one left staying
/// (spec/vectors/calendars.json, checked).
public func checkedCalendars(
  _ picked: [CalendarID], tapping tapped: CalendarID, of shown: [CalendarID]
) -> [CalendarID] {
  let checked = shown.filter { picked.contains($0) != ($0 == tapped) }
  return checked.isEmpty ? picked : checked
}

/// The calendar a reader picked reads: its pick while it is listed, else
/// the first of `shown` (spec/vectors/calendars.json, widget); nil while
/// none is.
public func pickedCalendar(_ picked: CalendarID?, of shown: [CalendarID]) -> CalendarID? {
  picked.flatMap { shown.contains($0) ? $0 : nil } ?? shown.first
}

/// The calendar what answers without a calendar picked reads (Siri's
/// 今日のシフト and 次の休み; spec/shortcuts.md): the first
/// of `shown` that is a calendar of shifts, else the first
/// (spec/vectors/calendars.json, fixed); nil while none is.
public func fixedCalendar(of shown: [KeptCalendar]) -> CalendarID? {
  (shown.first(where: \.ofShifts) ?? shown.first)?.id
}

/// The calendar a control or a shortcut reads (spec/shortcuts.md): the one
/// `picked` for it while it is kept, else the one read with none picked.
public func answeringCalendar(_ picked: CalendarID?, of shown: [KeptCalendar]) -> CalendarID? {
  shown.first { $0.id == picked }?.id ?? fixedCalendar(of: shown)
}

/// The calendars' order: calendar ids, each once, each `""` or an id, and
/// `SyncLimits.calendars` at most (spec/vectors/fits.json, calendarOrder).
public func fitsCalendarOrder(_ ids: [CalendarID]) -> Bool {
  ids.count <= SyncLimits.calendars && Set(ids).count == ids.count
    && ids.allSatisfy { $0.isEmpty || isID($0) }
}

/// A calendar's name: 1 to `TextLimits.calendarName` characters, not only
/// spaces, or "" for none (spec/vectors/fits.json, calendarName).
public func fitsCalendarName(_ name: String) -> Bool {
  name.isEmpty || fitsText(name, limit: TextLimits.calendarName)
}

/// Asking to delete the account's last calendar, which it keeps
/// (spec/sync-protocol.md, Calendars).
public struct LastCalendar: Error, Equatable {}

/// An edit of a calendar that has gone, deleted here or on another device
/// since the screen editing it opened: it is not kept, so it never lands
/// in another calendar or brings the deleted one back.
public struct CalendarGone: Error, Equatable {}

extension OwnValues {
  /// The person's calendars, in the order the apps list them: each kept,
  /// and `""` with no value kept too, as before calendars, until it is
  /// deleted.
  public static func calendars(in db: Database) throws -> [KeptCalendar] {
    var kept: [CalendarID: KeptCalendar] = [:]
    for row in try CalendarRow.fetchAll(db) {
      kept[row.id] = KeptCalendar(
        id: row.id, try Pochical_V1_Calendar(serializedBytes: row.calendar))
    }
    // "" with no value known is the calendar there was before.
    if kept[""] == nil, try !isGone("", in: db) {
      kept[""] = KeptCalendar(id: "", Pochical_V1_Calendar())
    }
    let order = try CalendarOrderRow.order(by: \.position).fetchAll(db).map(\.calendarID)
    return shownCalendars(kept: Set(kept.keys), order: order).compactMap { kept[$0] }
  }

  /// Whether the calendar has gone: a value of it known, the server's or
  /// a waiting edit's, with none kept, as one deleted. One with no value
  /// known has not: `""` before calendars, or one being made.
  public static func isGone(_ id: CalendarID, in db: Database) throws -> Bool {
    guard try CalendarRow.find(id).fetchCount(db) == 0 else { return false }
    let key = "calendars/\(id)"
    return try ServerValue.where { $0.key.eq(key) }.fetchCount(db) > 0
      || OutboxEdit.where { $0.key.eq(key) }.fetchCount(db) > 0
  }

  /// What the calendar's blank days mean: as kept, else not entered yet,
  /// as before calendars.
  public static func blanks(of calendar: CalendarID, in db: Database) throws -> Blank {
    try value(of: calendar, in: db).blank
  }

  /// Makes a calendar (カレンダーを追加, spec/calendar.md, Calendars),
  /// last in the order, and gives back its id: of shifts with no
  /// patterns, its blank days not entered yet, its job begun by the caller
  /// in the same write (はじめの設定's questions), or with `plans` one of
  /// plans, its blank days nothing and the set's patterns put in. It
  /// keeps a シフトの期間 of its own, `periodStart`, in the same value: the
  /// answer, or 1, the month, where none is asked, so it never takes the
  /// account's of before (spec/calendar.md, Calendars). Its value goes
  /// first, so the server holds it by the time its patterns come. One past
  /// `SyncLimits.calendars`, a name the server would refuse, or a start no
  /// month has, makes none (`Unfit`).
  public static func makeCalendar(
    named name: String, plans: PlanSet?, periodStart: Int, now: Int64, in db: Database
  ) throws -> CalendarID {
    let shown = try calendars(in: db).map(\.id)
    let id = UUID().uuidString.lowercased()
    guard fitsCalendarName(name), fitsCalendarOrder(shown + [id]),
      ShiftPeriod.starts.contains(periodStart)
    else { throw Unfit() }
    var calendar = Pochical_V1_Calendar()
    calendar.name = name
    calendar.periodStartDay = Int32(periodStart)
    calendar.blanks = plans == nil ? Blank.unentered.wire : Blank.nothing.wire
    if let plans {
      calendar.planSet = plans.id
    }
    try setCalendar(id, to: calendar, now: now, in: db)
    if let plans {
      let ids = Set(plans.patterns.map(\.id))
      for pattern in plans.patterns.map({ Pattern($0, keeping: ids) }) {
        var value = Pochical_V1_PatternValue()
        value.calendarID = id
        value.id = pattern.id
        value.pattern = pattern.wire
        value.hlc = try nextClock(now: now, in: db)
        var change = Pochical_V1_Change()
        change.pattern = value
        try edit(change, opID: UUID().uuidString.lowercased(), in: db)
      }
      try order(plans.patterns.map(\.id), of: id, now: now, in: db)
    }
    try orderCalendars(shown + [id], now: now, in: db)
    return id
  }

  /// Gives the calendar a name, "" for none. One the server would refuse
  /// is not kept (`Unfit`).
  public static func renameCalendar(
    _ id: CalendarID, to name: String, now: Int64, in db: Database
  ) throws {
    guard fitsCalendarName(name) else { throw Unfit() }
    try change(id, now: now, in: db) { $0.name = name }
  }

  /// Sets what the calendar's blank days mean (カレンダーの設定's
  /// 休みの日は入れない, as 完了's question offers it too). Nothing written on the
  /// days changes.
  public static func setBlanks(
    _ blank: Blank, of id: CalendarID, now: Int64, in db: Database
  ) throws {
    try change(id, now: now, in: db) { $0.blanks = blank.wire }
  }

  /// Sets the calendar's シフトの期間 (カレンダーの設定's, and as はじめの設定,
  /// カレンダーを追加 and 新しい仕事にする set it up): the day its pages start
  /// on, 1 for the month. One no month has is not kept (`Unfit`).
  public static func setPeriod(_ start: Int, of id: CalendarID, now: Int64, in db: Database)
    throws
  {
    guard ShiftPeriod.starts.contains(start) else { throw Unfit() }
    try change(id, now: now, in: db) { $0.periodStartDay = Int32(start) }
  }

  /// Turns リマインド on or off for the calendar.
  public static func setReminds(_ on: Bool, of id: CalendarID, now: Int64, in db: Database)
    throws
  {
    try change(id, now: now, in: db) { $0.remind = on }
  }

  /// Turns 端末カレンダーに追加 on or off for the calendar.
  public static func setAddsToDeviceCalendar(
    _ on: Bool, of id: CalendarID, now: Int64, in db: Database
  ) throws {
    try change(id, now: now, in: db) { $0.addToDeviceCalendar = on }
  }

  /// Deletes the calendar for good (カレンダーを消す): its value goes with
  /// no `calendar`, and the server clears what it held, every device
  /// dropping it as any value cleared. The account's last is kept
  /// (`LastCalendar`).
  public static func deleteCalendar(_ id: CalendarID, now: Int64, in db: Database) throws {
    let shown = try calendars(in: db).map(\.id)
    guard shown.contains(id) else { return }
    guard shown.count > 1 else { throw LastCalendar() }
    var value = Pochical_V1_CalendarValue()
    value.id = id
    value.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.calendar = value
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
  }

  /// Puts the calendars in this order (並べ替え). One the server would
  /// refuse (`fitsCalendarOrder`) throws `Unfit`, so the write it is part
  /// of keeps nothing.
  public static func orderCalendars(_ ids: [CalendarID], now: Int64, in db: Database) throws {
    guard fitsCalendarOrder(ids) else { throw Unfit() }
    var order = Pochical_V1_CalendarOrder()
    order.ids = ids
    order.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.calendarOrder = order
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
  }

  /// Changes the calendar's value, sent whole, the rest as kept
  /// (spec/sync-protocol.md, Calendars). One that comes out the same sends
  /// nothing, so it never stamps over another device's edit of it; one no
  /// longer listed is left as it is.
  private static func change(
    _ id: CalendarID, now: Int64, in db: Database, _ change: (inout Pochical_V1_Calendar) -> Void
  ) throws {
    guard try calendars(in: db).contains(where: { $0.id == id }) else { return }
    let kept = try value(of: id, in: db)
    var changed = kept
    change(&changed)
    guard changed != kept else { return }
    try setCalendar(id, to: changed, now: now, in: db)
  }

  private static func setCalendar(
    _ id: CalendarID, to calendar: Pochical_V1_Calendar, now: Int64, in db: Database
  ) throws {
    var value = Pochical_V1_CalendarValue()
    value.id = id
    value.calendar = calendar
    value.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.calendar = value
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
  }

  /// A calendar's value as shown, one with nothing set where none is kept.
  private static func value(of id: CalendarID, in db: Database) throws -> Pochical_V1_Calendar {
    guard let row = try CalendarRow.find(id).fetchOne(db) else {
      return Pochical_V1_Calendar()
    }
    return try Pochical_V1_Calendar(serializedBytes: row.calendar)
  }
}

/// The person's calendars in their order, read again as they change.
public struct CalendarsRequest: FetchKeyRequest, Hashable {
  public init() {}

  public func fetch(_ db: Database) throws -> [KeptCalendar] {
    try OwnValues.calendars(in: db)
  }
}

extension Pochical_V1_Calendar {
  /// What its blank days mean; a meaning this app does not know yet reads
  /// as the default.
  var blank: Blank {
    switch blanks {
    case .off: .off
    case .none: .nothing
    case .unspecified, .UNRECOGNIZED: .unentered
    }
  }
}

extension Blank {
  var wire: Pochical_V1_Calendar.Blanks {
    switch self {
    case .unentered: .unspecified
    case .off: .off
    case .nothing: .none
    }
  }
}

extension DatabaseMigrator {
  /// Days, patterns and orders are each of a calendar, `""` for all kept
  /// before, nothing in them rewritten; and the calendars themselves are
  /// kept, the user's and those their groups are shown. A table's primary
  /// key changes only as the table is made again.
  mutating func registerCalendars() {
    registerMigration("Keep calendars") { db in
      try #sql(
        """
        CREATE TABLE "daysOfCalendars" (
          "calendarID" TEXT NOT NULL DEFAULT '',
          "date" TEXT NOT NULL,
          "pattern" TEXT,
          "start" TEXT,
          "end" TEXT,
          "note" TEXT,
          "people" TEXT,
          PRIMARY KEY ("calendarID", "date")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "daysOfCalendars" ("date", "pattern", "start", "end", "note", "people")
        SELECT "date", "pattern", "start", "end", "note", "people" FROM "days"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "days""#).execute(db)
      try #sql(#"ALTER TABLE "daysOfCalendars" RENAME TO "days""#).execute(db)

      try #sql(
        """
        CREATE TABLE "patternsOfCalendars" (
          "calendarID" TEXT NOT NULL DEFAULT '',
          "id" TEXT NOT NULL,
          "name" TEXT NOT NULL,
          "emoji" TEXT NOT NULL,
          "symbol" TEXT NOT NULL,
          "icon" TEXT NOT NULL,
          "color" INTEGER NOT NULL,
          "start" TEXT,
          "end" TEXT,
          "countsAsOff" INTEGER NOT NULL,
          "nextDay" TEXT,
          "archived" INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY ("calendarID", "id")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "patternsOfCalendars" (
          "id", "name", "emoji", "symbol", "icon", "color", "start", "end", "countsAsOff",
          "nextDay", "archived"
        )
        SELECT
          "id", "name", "emoji", "symbol", "icon", "color", "start", "end", "countsAsOff",
          "nextDay", "archived"
        FROM "patterns"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "patterns""#).execute(db)
      try #sql(#"ALTER TABLE "patternsOfCalendars" RENAME TO "patterns""#).execute(db)

      try #sql(
        """
        CREATE TABLE "patternOrderOfCalendars" (
          "calendarID" TEXT NOT NULL DEFAULT '',
          "position" INTEGER NOT NULL,
          "patternID" TEXT NOT NULL,
          PRIMARY KEY ("calendarID", "position")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "patternOrderOfCalendars" ("position", "patternID")
        SELECT "position", "patternID" FROM "patternOrder"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "patternOrder""#).execute(db)
      try #sql(#"ALTER TABLE "patternOrderOfCalendars" RENAME TO "patternOrder""#).execute(db)

      try #sql(
        """
        CREATE TABLE "repeatOrdersOfCalendars" (
          "calendarID" TEXT NOT NULL DEFAULT '',
          "position" INTEGER NOT NULL,
          "start" TEXT NOT NULL,
          "anchor" TEXT,
          "sequence" TEXT NOT NULL,
          "holidaysOff" INTEGER NOT NULL,
          "holidayShift" TEXT,
          "holidayCountry" TEXT NOT NULL,
          PRIMARY KEY ("calendarID", "position")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "repeatOrdersOfCalendars" (
          "position", "start", "anchor", "sequence", "holidaysOff", "holidayShift",
          "holidayCountry"
        )
        SELECT
          "position", "start", "anchor", "sequence", "holidaysOff", "holidayShift",
          "holidayCountry"
        FROM "repeatOrders"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "repeatOrders""#).execute(db)
      try #sql(#"ALTER TABLE "repeatOrdersOfCalendars" RENAME TO "repeatOrders""#).execute(db)

      try #sql(
        """
        CREATE TABLE "memberDaysOfCalendars" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL DEFAULT '',
          "date" TEXT NOT NULL,
          "pattern" TEXT,
          "start" TEXT,
          "end" TEXT,
          PRIMARY KEY ("groupID", "userID", "calendarID", "date")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "memberDaysOfCalendars" ("groupID", "userID", "date", "pattern", "start", "end")
        SELECT "groupID", "userID", "date", "pattern", "start", "end" FROM "memberDays"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "memberDays""#).execute(db)
      try #sql(#"ALTER TABLE "memberDaysOfCalendars" RENAME TO "memberDays""#).execute(db)

      try #sql(
        """
        CREATE TABLE "memberPatternsOfCalendars" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL DEFAULT '',
          "id" TEXT NOT NULL,
          "name" TEXT NOT NULL,
          "emoji" TEXT NOT NULL,
          "symbol" TEXT NOT NULL,
          "icon" TEXT NOT NULL,
          "color" INTEGER NOT NULL,
          "start" TEXT,
          "end" TEXT,
          "countsAsOff" INTEGER NOT NULL,
          "nextDay" TEXT,
          PRIMARY KEY ("groupID", "userID", "calendarID", "id")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "memberPatternsOfCalendars" (
          "groupID", "userID", "id", "name", "emoji", "symbol", "icon", "color", "start", "end",
          "countsAsOff", "nextDay"
        )
        SELECT
          "groupID", "userID", "id", "name", "emoji", "symbol", "icon", "color", "start", "end",
          "countsAsOff", "nextDay"
        FROM "memberPatterns"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "memberPatterns""#).execute(db)
      try #sql(#"ALTER TABLE "memberPatternsOfCalendars" RENAME TO "memberPatterns""#).execute(db)

      try #sql(
        """
        CREATE TABLE "memberOrdersOfCalendars" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL DEFAULT '',
          "position" INTEGER NOT NULL,
          "start" TEXT NOT NULL,
          "anchor" TEXT,
          "sequence" TEXT NOT NULL,
          "holidaysOff" INTEGER NOT NULL,
          "holidayShift" TEXT,
          "holidayCountry" TEXT NOT NULL,
          PRIMARY KEY ("groupID", "userID", "calendarID", "position")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "memberOrdersOfCalendars" (
          "groupID", "userID", "position", "start", "anchor", "sequence", "holidaysOff",
          "holidayShift", "holidayCountry"
        )
        SELECT
          "groupID", "userID", "position", "start", "anchor", "sequence", "holidaysOff",
          "holidayShift", "holidayCountry"
        FROM "memberOrders"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "memberOrders""#).execute(db)
      try #sql(#"ALTER TABLE "memberOrdersOfCalendars" RENAME TO "memberOrders""#).execute(db)

      // Unset: the group is shown their "" calendar alone.
      try #sql(#"ALTER TABLE "groupMembers" ADD COLUMN "shownCalendars" TEXT"#).execute(db)

      try #sql(
        """
        CREATE TABLE "calendars" (
          "id" TEXT PRIMARY KEY NOT NULL,
          "calendar" BLOB NOT NULL
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "calendarOrder" (
          "position" INTEGER PRIMARY KEY NOT NULL,
          "calendarID" TEXT NOT NULL
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "calendarShares" (
          "groupID" TEXT PRIMARY KEY NOT NULL,
          "calendarIDs" TEXT NOT NULL
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "memberCalendars" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL,
          "calendar" BLOB NOT NULL,
          PRIMARY KEY ("groupID", "userID", "calendarID")
        ) STRICT
        """
      )
      .execute(db)
    }
  }

  /// A group's calendars shown as their message, so each keeps whether its
  /// changes are told (`CalendarShare.notify_changes`), in place of their
  /// ids, which go into it with that unset.
  mutating func registerCalendarSharesWhole() {
    registerMigration("Keep each calendar a group is shown with its settings") { db in
      let kept = try #sql(
        #"SELECT "groupID", "calendarIDs" FROM "calendarShares""#, as: (String, String).self
      )
      .fetchAll(db)
      try #sql(#"DROP TABLE "calendarShares""#).execute(db)
      try #sql(
        """
        CREATE TABLE "calendarShares" (
          "groupID" TEXT PRIMARY KEY NOT NULL,
          "shares" BLOB NOT NULL
        ) STRICT
        """
      )
      .execute(db)
      for (groupID, calendarIDs) in kept {
        let ids = try JSONDecoder().decode([String].self, from: Data(calendarIDs.utf8))
        let shares = try Pochical_V1_CalendarShares.with {
          $0.groupID = groupID
          $0.calendars = ids.map { id in .with { $0.calendarID = id } }
        }
        .serializedData()
        try #sql(
          """
          INSERT INTO "calendarShares" ("groupID", "shares") VALUES (\(bind: groupID), \(bind: shares))
          """
        )
        .execute(db)
      }
    }
  }
}
