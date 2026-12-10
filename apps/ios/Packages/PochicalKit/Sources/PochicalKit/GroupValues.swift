import Foundation
import PochicalProto
import SQLiteData

// What a group's socket brings (spec/sync-protocol.md, Groups; Group
// projection): when the group ends, who is in it, and each member's shared
// days, patterns and repeating orders, kept for each group as the server
// last sent them. Nothing here is edited on the device.

/// When a group ends (`GroupProfile.ends_at_ms`; spec/sync-protocol.md, A
/// group's end): kept here, with what comes again from the group's own
/// log, rather than in the list of groups, which the user's socket makes
/// again without it. A group with no end has no row.
@Table("groupEnds")
struct GroupEndRow: Hashable, Sendable {
  @Column(primaryKey: true)
  var groupID: String
  /// In ms since the epoch.
  var endsAtMs: Int64
}

/// Someone in a group, as they appear in it.
@Table("groupMembers")
public struct GroupMemberRow: Hashable, Sendable {
  public var groupID: String
  public var userID: String
  public var displayName: String
  /// When they joined, in ms since the epoch: the group's order.
  public var joinedAtMs: Int64
  /// They left: kept for the name on their lines in the chats.
  public var left = false
  /// Their account is deleted: no name, and their lines taken back.
  public var deleted = false
  /// displayName is a name of their own for this group (このグループだけ),
  /// not their usual one, which it follows otherwise.
  public var ownName = false
  /// Their photo as the group shows it, one of its photos; empty for none.
  public var photoID = ""
  /// photoID is the group's own for them, or none on purpose.
  public var ownPhoto = false
  /// The shape they draw their marks in (MarkStyle's raw value); empty
  /// before it is known, drawn in the viewer's own.
  public var markStyle = ""
  /// Their icons drawn filled.
  public var markFill = true
  /// The ids of their calendars the group is shown, as a JSON array
  /// (`calendarIDsJSON`), in their order (`Member.shown_calendars`); nil when unset, which shows
  /// their `""` calendar alone.
  public var shownCalendars: String? = nil

  /// How the app names them: one whose account is deleted has no name.
  public var shownName: String {
    deleted ? "削除されたアカウント" : displayName
  }
}

extension [GroupMemberRow] {
  /// Each one's name as the app shows it, by id: the last kept for an id
  /// listed twice.
  public var shownNames: [String: String] {
    Dictionary(map { ($0.userID, $0.shownName) }, uniquingKeysWith: { _, last in last })
  }
}

/// A member's day as the group sees it: its pattern and times only.
@Table("memberDays")
struct MemberDayRow: Hashable, Sendable {
  var groupID: String
  var userID: String
  /// "YYYY-MM-DD".
  var date: String
  var pattern: String?
  var start: String?
  var end: String?
  /// The member's calendar it is of.
  var calendarID: String
}

/// One of a member's patterns, so the group can draw their marks.
@Table("memberPatterns")
struct MemberPatternRow: Hashable, Sendable {
  var groupID: String
  var userID: String
  var id: String
  var name: String
  var emoji: String
  var symbol: String
  var icon: String
  var color: Int
  var start: String?
  var end: String?
  var countsAsOff: Bool
  var nextDay: String?
  var calendarID: String
}

/// One of a member's repeating orders, in their timeline's order.
@Table("memberOrders")
struct MemberOrderRow: Hashable, Sendable {
  var groupID: String
  var userID: String
  var position: Int
  var start: String
  var anchor: String?
  var sequence: String
  var holidaysOff: Bool
  var holidayShift: String?
  var holidayCountry: String
  var calendarID: String
}

/// How far the device has taken a group's log.
@Table("groupCursors")
struct GroupCursorRow: Hashable, Sendable {
  @Column(primaryKey: true)
  var groupID: String
  var cursor: Int64
}

extension DatabaseMigrator {
  mutating func registerGroupValues() {
    registerMigration("Create the groups' values") { db in
      try #sql(
        """
        CREATE TABLE "groupEnds" (
          "groupID" TEXT PRIMARY KEY NOT NULL,
          "endsAtMs" INTEGER NOT NULL
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "groupMembers" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "displayName" TEXT NOT NULL,
          "joinedAtMs" INTEGER NOT NULL,
          "left" INTEGER NOT NULL DEFAULT 0,
          "deleted" INTEGER NOT NULL DEFAULT 0,
          "ownName" INTEGER NOT NULL DEFAULT 0,
          "photoID" TEXT NOT NULL DEFAULT '',
          "ownPhoto" INTEGER NOT NULL DEFAULT 0,
          "markStyle" TEXT NOT NULL DEFAULT '',
          "markFill" INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY ("groupID", "userID")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "memberDays" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "date" TEXT NOT NULL,
          "pattern" TEXT,
          "start" TEXT,
          "end" TEXT,
          PRIMARY KEY ("groupID", "userID", "date")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "memberPatterns" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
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
          PRIMARY KEY ("groupID", "userID", "id")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "memberOrders" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "position" INTEGER NOT NULL,
          "start" TEXT NOT NULL,
          "anchor" TEXT,
          "sequence" TEXT NOT NULL,
          "holidaysOff" INTEGER NOT NULL,
          "holidayShift" TEXT,
          "holidayCountry" TEXT NOT NULL,
          PRIMARY KEY ("groupID", "userID", "position")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "groupCursors" (
          "groupID" TEXT PRIMARY KEY NOT NULL,
          "cursor" INTEGER NOT NULL
        ) STRICT
        """
      )
      .execute(db)
    }
  }
}

/// What a group's socket brings into the database, each in one
/// transaction with the cursor it moves.
public enum GroupSync {
  /// The cursor to say in the group's Hello: 0 before any.
  public static func cursor(of groupID: String, in db: Database) throws -> UInt64 {
    UInt64(max(try GroupCursorRow.find(groupID).fetchOne(db)?.cursor ?? 0, 0))
  }

  /// Changes, in cursor order: each the group's value from now on.
  public static func take(_ changes: [Pochical_V1_Change], of groupID: String, in db: Database)
    throws
  {
    var cursor = Int64(try Self.cursor(of: groupID, in: db))
    for change in changes {
      try take(change, of: groupID, in: db)
      cursor = max(cursor, Int64(change.cursor))
    }
    let row = GroupCursorRow(groupID: groupID, cursor: cursor)
    try GroupCursorRow.upsert { row }.execute(db)
  }

  /// Reset: the group's values go, and its cursor goes back to the start
  /// for the Changes with everything that follow.
  public static func reset(_ groupID: String, in db: Database) throws {
    try GroupEndRow.find(groupID).delete().execute(db)
    try GroupMemberRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberDayRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberPatternRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberOrderRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberCalendarRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try GroupCursorRow.find(groupID).delete().execute(db)
    try Chats.reset(groupID, in: db)
  }

  private static func take(_ change: Pochical_V1_Change, of groupID: String, in db: Database)
    throws
  {
    switch change.kind {
    case .groupProfile(let profile):
      // The list of groups shows the name and mark the group last said.
      let mark = GroupMarkValue(profile.mark)
      try GroupRow.find(groupID).update {
        $0.name = profile.name
        $0.emoji = mark.emoji
        $0.icon = mark.icon
        $0.letter = mark.letter
        $0.color = mark.color
        $0.photoID = mark.photoID
      }
      .execute(db)
      try GroupEndRow.find(groupID).delete().execute(db)
      if profile.endsAtMs != 0 {
        let row = GroupEndRow(groupID: groupID, endsAtMs: profile.endsAtMs)
        try GroupEndRow.insert { row }.execute(db)
      }
    case .member(let member):
      try GroupMemberRow.where { $0.groupID.eq(groupID) && $0.userID.eq(member.userID) }
        .delete().execute(db)
      // One who left goes with their shifts, their name kept for their
      // lines in the chats.
      if member.left {
        try MemberDayRow.where { $0.groupID.eq(groupID) && $0.userID.eq(member.userID) }
          .delete().execute(db)
        try MemberPatternRow.where { $0.groupID.eq(groupID) && $0.userID.eq(member.userID) }
          .delete().execute(db)
        try MemberOrderRow.where { $0.groupID.eq(groupID) && $0.userID.eq(member.userID) }
          .delete().execute(db)
        try MemberCalendarRow.where { $0.groupID.eq(groupID) && $0.userID.eq(member.userID) }
          .delete().execute(db)
      }
      let row = GroupMemberRow(
        groupID: groupID, userID: member.userID, displayName: member.displayName,
        joinedAtMs: member.joinedAtMs, left: member.left, deleted: member.deleted,
        ownName: member.ownName, photoID: member.photoID, ownPhoto: member.ownPhoto,
        markStyle: member.hasMarkLook ? member.markLook.style : "",
        markFill: member.hasMarkLook ? member.markLook.fill : true,
        shownCalendars: member.hasShownCalendars
          ? try calendarIDsJSON(member.shownCalendars.ids) : nil)
      try GroupMemberRow.insert { row }.execute(db)
    case .memberDay(let member):
      try takeDay(member.day, of: member.userID, in: groupID, db: db)
    case .memberPattern(let member):
      let value = member.pattern
      try MemberPatternRow.where {
        $0.groupID.eq(groupID) && $0.userID.eq(member.userID)
          && $0.calendarID.eq(value.calendarID) && $0.id.eq(value.id)
      }
      .delete().execute(db)
      if value.hasPattern {
        let pattern = PatternRow(id: value.id, value.pattern, calendarID: value.calendarID)
        let row = MemberPatternRow(
          groupID: groupID, userID: member.userID, id: pattern.id, name: pattern.name,
          emoji: pattern.emoji, symbol: pattern.symbol, icon: pattern.icon, color: pattern.color,
          start: pattern.start, end: pattern.end, countsAsOff: pattern.countsAsOff,
          nextDay: pattern.nextDay, calendarID: value.calendarID)
        try MemberPatternRow.insert { row }.execute(db)
      }
    case .memberRepeatOrders(let member):
      let calendarID = member.orders.calendarID
      try MemberOrderRow.where {
        $0.groupID.eq(groupID) && $0.userID.eq(member.userID) && $0.calendarID.eq(calendarID)
      }
      .delete().execute(db)
      for (position, order) in member.orders.orders.enumerated() {
        let own = RepeatOrderRow(position: position, order, of: calendarID)
        let row = MemberOrderRow(
          groupID: groupID, userID: member.userID, position: position, start: own.start,
          anchor: own.anchor, sequence: own.sequence, holidaysOff: own.holidaysOff,
          holidayShift: own.holidayShift, holidayCountry: own.holidayCountry,
          calendarID: calendarID)
        try MemberOrderRow.insert { row }.execute(db)
      }
    case .memberCalendar(let member):
      let value = member.calendar
      try MemberCalendarRow.where {
        $0.groupID.eq(groupID) && $0.userID.eq(member.userID) && $0.calendarID.eq(value.id)
      }
      .delete().execute(db)
      if value.hasCalendar {
        let row = MemberCalendarRow(
          groupID: groupID, userID: member.userID, calendarID: value.id,
          calendar: try value.calendar.serializedData())
        try MemberCalendarRow.insert { row }.execute(db)
      }
    case .chatLine, .readMark:
      try Chats.take(change, of: groupID, in: db)
    case .day, .pattern, .patternOrder, .repeatOrders, .coworker, .coworkerOrder, .membership,
      .unreadCount, .block, .chatMute, .chatNotifications, .profile, .preference, .entryFinished,
      .calendar, .calendarOrder, .calendarShares, nil:
      return
    }
  }

  /// One field of a member's day; a day with none left has no row.
  private static func takeDay(
    _ value: Pochical_V1_DayValue, of userID: String, in groupID: String, db: Database
  ) throws {
    let match = MemberDayRow.where {
      $0.groupID.eq(groupID) && $0.userID.eq(userID) && $0.calendarID.eq(value.calendarID)
        && $0.date.eq(value.date)
    }
    let empty = MemberDayRow(
      groupID: groupID, userID: userID, date: value.date, calendarID: value.calendarID)
    var row = try match.fetchOne(db) ?? empty
    let field = value.hasValue ? value.value : nil
    switch value.field {
    case .pattern: row.pattern = field
    case .start: row.start = field
    case .end: row.end = field
    // A group never holds the memo or the people.
    case .note, .people, .unspecified, .UNRECOGNIZED: return
    }
    try match.delete().execute(db)
    if row != empty {
      try MemberDayRow.insert { row }.execute(db)
    }
  }
}

/// A member of a group with their calendar as the group sees it.
public struct GroupMember: Hashable, Sendable, Identifiable {
  public let userID: String
  public let name: String
  /// The name is one of their own for this group, not their usual one.
  public var ownName = false
  /// Their photo as the group shows it; empty for none.
  public var photoID = ""
  /// The photo is the group's own for them, or none on purpose.
  public var ownPhoto = false
  /// The shape they draw their marks in, nil before it is known.
  public var markLook: MarkLook?
  public let calendar: MemberCalendar
  public var id: String { userID }
}

extension GroupMember {
  /// Someone made up, as a sample of a group shows them.
  public init(userID: String, name: String, calendar: MemberCalendar) {
    self.init(userID: userID, name: name, ownName: false, calendar: calendar)
  }

  /// One of the person's own calendars, `kept` with the days `calendar`
  /// holds, as a table of several side by side shows it (spec/calendar.md,
  /// Calendars): a column read as a member's is, its marks in the
  /// person's own look.
  public init(_ kept: KeptCalendar, calendar: OwnCalendar) {
    self.init(userID: kept.id, name: kept.name, calendar: MemberCalendar(calendar))
  }
}

/// A member's shifts as the group sees them: their days over their
/// repeating orders, as their own devices work them out, and what their
/// blank days mean.
public struct MemberCalendar: Hashable, Sendable {
  public let patternsByID: [PatternID: Pattern]
  let days: [Day: OwnDay]
  let orders: [RepeatOrder]
  /// What their blank days are, the stretch worked out from the days it
  /// was made with, as the person's own calendar's is.
  public let blanks: BlankDays

  init(
    patternsByID: [PatternID: Pattern], days: [Day: OwnDay], orders: [RepeatOrder],
    blanks: Blank = .unentered
  ) {
    self.patternsByID = patternsByID
    self.days = days
    self.orders = orders
    self.blanks = BlankDays(blanks, own: days, orders: orders, known: Set(patternsByID.keys))
  }

  /// The person's own calendar, read as a member's is.
  init(_ calendar: OwnCalendar) {
    self.init(
      patternsByID: calendar.patternsByID, days: calendar.own, orders: calendar.orders,
      blanks: calendar.blanks.blanks)
  }

  /// Only these days, each a pattern of `patterns`, as a sample's are,
  /// their blank days meaning `blanks`.
  public init(patterns: [Pattern], days: [Day: PatternID], blanks: Blank = .unentered) {
    self.init(
      patternsByID: Dictionary(patterns.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }),
      days: days.mapValues { OwnDay(shift: $0) }, orders: [], blanks: blanks)
  }

  /// Each day from `from` through `through` that shows a shift.
  public func shown(from: Day, through: Day) -> [Day: DayEntry] {
    let known = Set(patternsByID.keys)
    return shownDays(
      own: days.filter { $0.key >= from && $0.key <= through },
      planned: plannedShifts(orders: orders, known: known, from: from, through: through),
      known: known)
  }

  /// Each day from `from` through `through` that is a day off or a work
  /// day: by its pattern, else by what its blank means, a blank day not
  /// entered left out; in a calendar of plans no day is off.
  public func offDays(from: Day, through: Day) -> [Day: Bool] {
    let shown = shown(from: from, through: through)
    var offs: [Day: Bool] = [:]
    var day = from
    while day <= through {
      let pattern = shown[day].flatMap { patternsByID[$0.shift] }
      if pattern != nil || blanks.blank(on: day) != .unentered {
        offs[day] = blanks.isOff(pattern, on: day)
      }
      day = day.adding(days: 1)
    }
    return offs
  }
}

extension GroupSync {
  /// When the group ends, in ms since the epoch; 0 for one with no end.
  public static func endsAtMs(of groupID: String, in db: Database) throws -> Int64 {
    try GroupEndRow.find(groupID).fetchOne(db)?.endsAtMs ?? 0
  }

  /// Everyone in the group in the order they joined, each with what the
  /// group holds of their shifts, their `""` calendar's, and what its blank
  /// days mean, their own days read from `from` through `through`; all of
  /// them where the blank days are off, whose stretch they make.
  public static func members(of groupID: String, from: Day, through: Day, in db: Database) throws
    -> [GroupMember]
  {
    let members = try GroupMemberRow.where { $0.groupID.eq(groupID) && !$0.left }
      .order(by: \.joinedAtMs).fetchAll(db)
    var blanks: [String: Blank] = [:]
    for row in try MemberCalendarRow.where({ $0.groupID.eq(groupID) && $0.calendarID.eq("") })
      .fetchAll(db)
    {
      blanks[row.userID] = try Pochical_V1_Calendar(serializedBytes: row.calendar).blank
    }
    let whole = blanks.filter { $0.value == .off }.map(\.key)
    let days = try MemberDayRow.where {
      $0.groupID.eq(groupID) && $0.calendarID.eq("")
        && ($0.date >= from.key && $0.date <= through.key || $0.userID.in(whole))
    }
    .fetchAll(db)
    let patterns = try MemberPatternRow.where { $0.groupID.eq(groupID) && $0.calendarID.eq("") }
      .fetchAll(db)
    let orders = try MemberOrderRow.where { $0.groupID.eq(groupID) && $0.calendarID.eq("") }
      .order(by: \.position).fetchAll(db)
    return members.map { member in
      var own: [Day: OwnDay] = [:]
      for row in days where row.userID == member.userID {
        if let day = Day(row.date) {
          own[day] = OwnDay(shift: row.pattern, start: row.start, end: row.end)
        }
      }
      let byID = Dictionary(
        patterns.filter { $0.userID == member.userID }.map { ($0.id, $0.pattern) },
        uniquingKeysWith: { first, _ in first })
      let timeline = orders.filter { $0.userID == member.userID }.compactMap(\.order)
      return GroupMember(
        userID: member.userID, name: member.displayName, ownName: member.ownName,
        photoID: member.photoID, ownPhoto: member.ownPhoto,
        // Before theirs is known, the app's own default, which is theirs
        // until they change it.
        markLook: MarkLook(style: member.markStyle, fill: member.markFill) ?? Look().markLook,
        calendar: MemberCalendar(
          patternsByID: byID, days: own, orders: timeline,
          blanks: blanks[member.userID] ?? .unentered))
    }
  }
}

extension MemberPatternRow {
  var pattern: Pattern {
    PatternRow(
      id: id, name: name, emoji: emoji, symbol: symbol, icon: icon, color: color, start: start,
      end: end, countsAsOff: countsAsOff, nextDay: nextDay, calendarID: calendarID
    ).pattern
  }
}

extension MemberOrderRow {
  var order: RepeatOrder? {
    RepeatOrderRow(
      position: position, start: start, anchor: anchor, sequence: sequence,
      holidaysOff: holidaysOff, holidayShift: holidayShift, holidayCountry: holidayCountry,
      calendarID: calendarID
    ).order
  }
}

/// The shape someone draws their marks in (proto MarkLook): their groups
/// draw that person's marks so, in the viewer's own テーマ's colors.
public struct MarkLook: Hashable, Sendable {
  public var style: MarkStyle
  public var fill: Bool

  public init(style: MarkStyle, fill: Bool) {
    self.style = style
    self.fill = fill
  }

  /// As kept and sent; nil for an empty or unknown style.
  public init?(style: String, fill: Bool) {
    guard let style = MarkStyle(rawValue: style) else { return nil }
    self.init(style: style, fill: fill)
  }
}

extension Look {
  /// The viewer's look with someone's shape: their style and fill, the
  /// rest (colors, the shape's options) the viewer's own.
  public func drawing(_ theirs: MarkLook?) -> Look {
    guard let theirs else { return self }
    var look = self
    look.style = theirs.style
    look.fill = theirs.fill
    return look
  }

  /// The shape this look draws marks in, as the account sends it.
  public var markLook: MarkLook { MarkLook(style: style, fill: fill) }
}
