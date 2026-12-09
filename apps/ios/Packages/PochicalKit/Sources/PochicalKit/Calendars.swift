import Foundation
import PochicalProto
import SQLiteData

// The user's calendars on the device (spec/sync-protocol.md, Calendars):
// every day, pattern, order of patterns and timeline of orders is of one
// calendar, `""` for all kept before there were calendars; what the server
// sends of the calendars themselves is kept beside them, as any value is.

/// The calendar every reader of the person's own days reads, the base
/// calendar (基準のカレンダー): 今月のお休み, 次の休み, the widgets, the
/// reminders and 端末カレンダーに追加, and the screens that enter days. Always
/// the `""` calendar until the person can pick it (#1314).
public let baseCalendarID = ""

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

/// Which of the user's calendars a group is shown (`CalendarShares`): a
/// group with no row is shown the `""` calendar alone.
@Table("calendarShares")
struct CalendarShareRow: Hashable, Sendable {
  @Column(primaryKey: true)
  var groupID: String
  /// Calendar ids as a JSON array (`calendarIDsJSON`), `[]` for none.
  var calendarIDs: String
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
  /// The base calendar's days.
  public static var base: Where<DayRow> { Self.where { $0.calendarID.eq(baseCalendarID) } }
}

extension PatternRow {
  /// The base calendar's patterns.
  public static var base: Where<PatternRow> { Self.where { $0.calendarID.eq(baseCalendarID) } }
}

extension PatternOrderRow {
  /// The base calendar's order of patterns.
  public static var base: Where<PatternOrderRow> {
    Self.where { $0.calendarID.eq(baseCalendarID) }
  }
}

extension RepeatOrderRow {
  /// The base calendar's repeating orders.
  public static var base: Where<RepeatOrderRow> {
    Self.where { $0.calendarID.eq(baseCalendarID) }
  }
}

extension OwnValues {
  /// What the base calendar's blank days mean: as kept, else not entered
  /// yet, as before calendars.
  public static func blanks(in db: Database) throws -> Blank {
    try calendar(baseCalendarID, in: db).blank
  }

  /// Sets what the base calendar's blank days mean (設定 › カレンダー's
  /// 入れていない日, 完了's 入れていない日はいつも休み): its value sent whole,
  /// the rest as kept (spec/sync-protocol.md, Calendars). Nothing written
  /// on the days changes.
  public static func setBlanks(_ blank: Blank, now: Int64, in db: Database) throws {
    let kept = try calendar(baseCalendarID, in: db)
    // Choosing it again sends nothing, so it never stamps over another
    // device's edit of the calendar.
    guard kept.blanks != blank.wire else { return }
    var value = Pochical_V1_CalendarValue()
    value.id = baseCalendarID
    value.calendar = kept
    value.calendar.blanks = blank.wire
    value.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.calendar = value
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
  }

  /// A calendar as shown, one with nothing set where none is kept.
  private static func calendar(_ id: String, in db: Database) throws -> Pochical_V1_Calendar {
    guard let row = try CalendarRow.find(id).fetchOne(db) else {
      return Pochical_V1_Calendar()
    }
    return try Pochical_V1_Calendar(serializedBytes: row.calendar)
  }
}

/// What the base calendar's blank days mean, read again as it changes.
public struct BlanksRequest: FetchKeyRequest, Hashable {
  public init() {}

  public func fetch(_ db: Database) throws -> Blank {
    try OwnValues.blanks(in: db)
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
}
