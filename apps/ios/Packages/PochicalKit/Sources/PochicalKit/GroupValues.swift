import Foundation
import PochicalProto
import SQLiteData

// What a group's socket brings (spec/sync-protocol.md, Groups; Group
// projection): when the group ends, who is in it, and each member's shared
// days, patterns and repeating orders, kept for each group as the server
// last sent them, and as the person's waiting edits of those calendars
// they may edit leave them (EditorEdits.swift).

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
  /// Those of them others may edit, with who (`Member.edited_calendars`), as
  /// a `pochical.v1.CalendarShares`; nil for none.
  public var editedCalendars: Data? = nil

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
  var archived = false
  var calendarID: String
}

/// The order of the patterns of a member's calendar, one row a place, sent
/// for those who may edit it.
@Table("memberPatternOrder")
struct MemberPatternOrderRow: Hashable, Sendable {
  var groupID: String
  var userID: String
  var calendarID: String
  var position: Int
  var patternID: String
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

  /// Changes, in cursor order: each the group's value from now on, but a
  /// member's the person has a newer edit of waiting. The device's clock
  /// goes past each, so its next edit of one orders after it. Those taken
  /// from the start are everything the group has, and take the place of
  /// what the device held of it.
  public static func take(_ changes: [Pochical_V1_Change], of groupID: String, in db: Database)
    throws
  {
    var cursor = Int64(try Self.cursor(of: groupID, in: db))
    if cursor == 0 {
      try drop(groupID, in: db)
      try EditorEdits.showWaiting(of: groupID, in: db)
    }
    let waiting = try WaitingEditorEdits(of: groupID, in: db)
    for change in changes {
      if let value = change.memberValue {
        if !waiting.isNewer(than: value) {
          try show(value, in: groupID, db: db)
        }
      } else {
        try take(change, of: groupID, in: db)
      }
      cursor = max(cursor, Int64(change.cursor))
    }
    try SyncState.receive(changes.compactMap { $0.memberValue?.change.hlc }, in: db)
    let row = GroupCursorRow(groupID: groupID, cursor: cursor)
    try GroupCursorRow.upsert { row }.execute(db)
  }

  /// Reset: the group's cursor goes back to the start, for the Changes with
  /// everything that follow. What the device holds stays until they take
  /// its place, so no screen loses the group meanwhile.
  static func reset(_ groupID: String, in db: Database) throws {
    try GroupCursorRow.find(groupID).delete().execute(db)
  }

  /// Lets go of everything the group's socket brought, but its cursor.
  static func drop(_ groupID: String, in db: Database) throws {
    try GroupEndRow.find(groupID).delete().execute(db)
    try GroupMemberRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberDayRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberPatternRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberPatternOrderRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberOrderRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try MemberCalendarRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
    try Chats.reset(groupID, in: db)
  }

  /// Puts `days` of the person's own calendar, as they are now, into what
  /// the device holds of the group, as the group will send them.
  static func showOwn(_ days: [Day], of calendar: CalendarID, in groupID: String, db: Database)
    throws
  {
    let me = try SyncState.current(in: db).owner
    let dates = days.map(\.key)
    try MemberDayRow.where { $0.groupID.eq(groupID) && $0.userID.eq(me) }
      .where { $0.calendarID.eq(calendar.id) && $0.date.in(dates) }
      .delete().execute(db)
    let rows = try DayRow.where { $0.calendarID.eq(calendar.id) && $0.date.in(dates) }.fetchAll(db)
    for own in rows
    where own.pattern != nil || own.start != nil || own.end != nil {
      let row = MemberDayRow(
        groupID: groupID, userID: me, date: own.date, pattern: own.pattern, start: own.start,
        end: own.end, calendarID: own.calendarID)
      try MemberDayRow.insert { row }.execute(db)
    }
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
        try MemberPatternOrderRow.where { $0.groupID.eq(groupID) && $0.userID.eq(member.userID) }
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
          ? try calendarIDsJSON(member.shownCalendars.ids) : nil,
        editedCalendars: member.editedCalendars.isEmpty
          ? nil
          : try Pochical_V1_CalendarShares.with { $0.calendars = member.editedCalendars }
            .serializedData())
      try GroupMemberRow.insert { row }.execute(db)
    case .chatLine, .readMark:
      try Chats.take(change, of: groupID, in: db)
    case .memberDay, .memberPattern, .memberPatternOrder, .memberRepeatOrders, .memberCalendar,
      .day, .pattern, .patternOrder, .repeatOrders, .coworker, .coworkerOrder, .membership,
      .unreadCount, .block, .chatMute, .chatNotifications, .profile, .preference, .entryFinished,
      .calendar, .calendarOrder, .calendarShares, .hiddenCalendars, nil:
      return
    }
  }

  /// Puts a value of a member's calendar into the tables that show it: as
  /// the group sent it, or as the person edits it.
  static func show(_ value: MemberValue, in groupID: String, db: Database) throws {
    let userID = value.userID
    switch value.change.kind {
    case .day(let day):
      try showDay(day, of: userID, in: groupID, db: db)
    case .pattern(let value):
      try MemberPatternRow.where { $0.groupID.eq(groupID) && $0.userID.eq(userID) }
        .where { $0.calendarID.eq(value.calendarID) && $0.id.eq(value.id) }
        .delete().execute(db)
      if value.hasPattern {
        let pattern = PatternRow(id: value.id, value.pattern, calendarID: value.calendarID)
        let row = MemberPatternRow(
          groupID: groupID, userID: userID, id: pattern.id, name: pattern.name,
          emoji: pattern.emoji, symbol: pattern.symbol, icon: pattern.icon, color: pattern.color,
          start: pattern.start, end: pattern.end, countsAsOff: pattern.countsAsOff,
          nextDay: pattern.nextDay, archived: pattern.archived, calendarID: value.calendarID)
        try MemberPatternRow.insert { row }.execute(db)
      }
    case .patternOrder(let order):
      try MemberPatternOrderRow.where { $0.groupID.eq(groupID) && $0.userID.eq(userID) }
        .where { $0.calendarID.eq(order.calendarID) }
        .delete().execute(db)
      for (position, id) in order.ids.enumerated() {
        let row = MemberPatternOrderRow(
          groupID: groupID, userID: userID, calendarID: order.calendarID, position: position,
          patternID: id)
        try MemberPatternOrderRow.insert { row }.execute(db)
      }
    case .repeatOrders(let orders):
      try MemberOrderRow.where { $0.groupID.eq(groupID) && $0.userID.eq(userID) }
        .where { $0.calendarID.eq(orders.calendarID) }
        .delete().execute(db)
      for (position, order) in orders.orders.enumerated() {
        let own = RepeatOrderRow(position: position, order, of: orders.calendarID)
        let row = MemberOrderRow(
          groupID: groupID, userID: userID, position: position, start: own.start,
          anchor: own.anchor, sequence: own.sequence, holidaysOff: own.holidaysOff,
          holidayShift: own.holidayShift, holidayCountry: own.holidayCountry,
          calendarID: orders.calendarID)
        try MemberOrderRow.insert { row }.execute(db)
      }
    case .calendar(let value):
      try CalendarMoves.keep(value, of: userID, in: db)
      try MemberCalendarRow.where { $0.groupID.eq(groupID) && $0.userID.eq(userID) }
        .where { $0.calendarID.eq(value.id) }
        .delete().execute(db)
      if value.hasCalendar {
        let row = MemberCalendarRow(
          groupID: groupID, userID: userID, calendarID: value.id,
          calendar: try value.calendar.serializedData())
        try MemberCalendarRow.insert { row }.execute(db)
      }
    // A finish of entering shows nothing, and a group is shown no other.
    default:
      return
    }
  }

  /// One field of a member's day; a day with none left has no row.
  private static func showDay(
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

extension Pochical_V1_Change {
  /// The value of a member's calendar a change of the group's carries, nil
  /// for a change of anything else.
  fileprivate var memberValue: MemberValue? {
    switch kind {
    case .memberDay(let member):
      MemberValue(userID: member.userID, change: .with { $0.day = member.day })
    case .memberPattern(let member):
      MemberValue(userID: member.userID, change: .with { $0.pattern = member.pattern })
    case .memberPatternOrder(let member):
      MemberValue(userID: member.userID, change: .with { $0.patternOrder = member.order })
    case .memberRepeatOrders(let member):
      MemberValue(userID: member.userID, change: .with { $0.repeatOrders = member.orders })
    case .memberCalendar(let member):
      MemberValue(userID: member.userID, change: .with { $0.calendar = member.calendar })
    default: nil
    }
  }
}

/// A member of a group with their calendars as the group sees them.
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
  /// The calendars they show the group, a row of its tables each, in the
  /// rows' order (`memberRows`); none for someone who only looks.
  public let calendars: [MemberCalendar]
  public var id: String { userID }
}

extension GroupMember {
  /// Someone made up, as a sample of a group shows them.
  public init(userID: String, name: String, calendars: [MemberCalendar]) {
    self.init(userID: userID, name: name, ownName: false, calendars: calendars)
  }

  /// The person with their own calendars, as a table of several side by
  /// side shows them (spec/calendar.md, Calendars): in the order given,
  /// each said by its name alone and known by its whole id
  /// (`CalendarID.rawValue`), its marks in the person's own look.
  public init(own calendars: [IdentifiedCalendar]) {
    self.init(
      userID: "", name: "",
      calendars: calendars.map {
        MemberCalendar(
          id: $0.id.rawValue, name: $0.name, patternsByID: $0.calendar.patternsByID, days: $0.calendar.own,
          orders: $0.calendar.orders, blanks: $0.calendar.blanks.blanks)
      })
  }

  /// Their rows in the group's tables.
  public var rows: [MemberRow] { calendars.map { MemberRow(member: self, calendar: $0) } }

  /// Whether their days count toward days off together: someone who shows
  /// no calendar of shifts is left out of みんな休み, and waited on for
  /// nothing (spec/shift-patterns.md, Days everyone is off).
  public var countsDaysOff: Bool { calendars.contains(where: \.ofShifts) }

  /// Each day from `from` through `through` that they are off or at work,
  /// one not entered yet left out: off when every calendar of shifts they
  /// show is, at work when one is, whatever the others leave open. Someone
  /// who shows none is off on no day, and leaves none open.
  public func offDays(from: Day, through: Day) -> [Day: Bool] {
    let shifts = calendars.filter(\.ofShifts).map { $0.offDays(from: from, through: through) }
    var offs: [Day: Bool] = [:]
    var day = from
    while day <= through {
      let each = shifts.map { $0[day] }
      if each.isEmpty || each.contains(false) {
        offs[day] = false
      } else if !each.contains(nil) {
        offs[day] = true
      }
      day = day.adding(days: 1)
    }
    return offs
  }
}

/// A row or column of a group's tables: one of the calendars a member
/// shows it (spec/shift-patterns.md, Calendars in a group).
public struct MemberRow: Sendable, Identifiable {
  public struct ID: Hashable, Sendable {
    public let userID: String
    public let calendarID: String

    public init(userID: String, calendarID: String) {
      self.userID = userID
      self.calendarID = calendarID
    }
  }

  /// Whose it is: their face is the row's.
  public let member: GroupMember
  public let calendar: MemberCalendar
  public var id: ID { ID(userID: member.userID, calendarID: calendar.id) }

  /// What it is said by: the member's name for their shifts, else the
  /// calendar's.
  public var name: String { calendar.name ?? member.name }

  /// The member's name, for a row said by its calendar's, to say under it
  /// where there is room.
  public var ownerName: String? { calendar.name == nil ? nil : member.name }

  /// Its name read aloud, whose calendar it is with it: 推し活、さくら.
  public var spokenName: String {
    [calendar.name, member.name].compactMap(\.self).filter { !$0.isEmpty }.joined(separator: "、")
  }
}

extension [GroupMember] {
  /// Everyone's rows in the group's tables, a member's together.
  public var rows: [MemberRow] { flatMap(\.rows) }

  /// Their group is shown no calendar by anyone, so its tables have no
  /// row; false until its members are read, the person always among them.
  public var showNoCalendar: Bool { !isEmpty && allSatisfy(\.calendars.isEmpty) }
}

/// The rows a member has in a group's tables, `shown` the calendars they
/// show it, in their order, with what each one's blank days mean: their
/// shifts first, the first that is a calendar of shifts, said as the
/// member alone, then the others in their order, each said by its own
/// name, `named` (spec/vectors/calendars.json, memberRows).
func memberRows(_ shown: [(id: String, blanks: Blank)]) -> [(id: String, named: Bool)] {
  let shifts = shown.first { $0.blanks != .nothing }?.id
  return (shifts.map { [($0, false)] } ?? [])
    + shown.filter { $0.id != shifts }.map { ($0.id, true) }
}

/// One of a member's calendars as the group sees it: its days over its
/// repeating orders, as their own devices work them out, and what its
/// blank days mean.
public struct MemberCalendar: Hashable, Sendable {
  /// Its owner's id for it.
  public let id: String
  /// Its own name, which its row is said by; nil for the member's shifts,
  /// said as the member alone.
  public let name: String?
  public let patternsByID: [PatternID: Pattern]
  let days: [Day: OwnDay]
  let orders: [RepeatOrder]
  /// What its blank days are, the stretch worked out from the days it
  /// was made with, as the person's own calendar's is.
  public let blanks: BlankDays

  init(
    id: String, name: String?, patternsByID: [PatternID: Pattern], days: [Day: OwnDay],
    orders: [RepeatOrder], blanks: Blank
  ) {
    self.id = id
    self.name = name
    self.patternsByID = patternsByID
    self.days = days
    self.orders = orders
    self.blanks = BlankDays(blanks, own: days, orders: orders, known: Set(patternsByID.keys))
  }

  /// A calendar made up, as a sample has it: only these days, each a
  /// pattern of `patterns`, its blank days meaning `blanks`.
  public init(
    id: String, name: String?, patterns: [Pattern], days: [Day: PatternID],
    blanks: Blank = .unentered
  ) {
    self.init(
      id: id, name: name,
      patternsByID: Dictionary(patterns.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }),
      days: days.mapValues { OwnDay(shift: $0) }, orders: [], blanks: blanks)
  }

  /// A calendar of shifts, not of plans: one whose blank days are not
  /// nothing.
  public var ofShifts: Bool { blanks.blanks != .nothing }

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
  /// group holds of the calendars they show it, in their rows' order: the
  /// days from `from` through `through`, and all of them where the blank
  /// days are off, whose stretch they make.
  public static func members(of groupID: String, from: Day, through: Day, in db: Database) throws
    -> [GroupMember]
  {
    let members = try GroupMemberRow.where { $0.groupID.eq(groupID) && !$0.left }
      .order(by: \.joinedAtMs).fetchAll(db)
    var kept: [MemberRow.ID: KeptCalendar] = [:]
    for row in try MemberCalendarRow.where({ $0.groupID.eq(groupID) }).fetchAll(db) {
      kept[MemberRow.ID(userID: row.userID, calendarID: row.calendarID)] = KeptCalendar(
        id: CalendarID(row.calendarID), try Pochical_V1_Calendar(serializedBytes: row.calendar))
    }
    let whole = kept.filter { $0.value.blanks == .off }.keys
    let days = Dictionary(
      grouping: try MemberDayRow.where {
        $0.groupID.eq(groupID)
          && ($0.date >= from.key && $0.date <= through.key
            || $0.userID.in(whole.map(\.userID)) && $0.calendarID.in(whole.map(\.calendarID)))
      }
      .fetchAll(db)
    ) { MemberRow.ID(userID: $0.userID, calendarID: $0.calendarID) }
    let patterns = Dictionary(
      grouping: try MemberPatternRow.where { $0.groupID.eq(groupID) }.fetchAll(db)
    ) { MemberRow.ID(userID: $0.userID, calendarID: $0.calendarID) }
    let orders = Dictionary(
      grouping: try MemberOrderRow.where { $0.groupID.eq(groupID) }.order(by: \.position)
        .fetchAll(db)
    ) { MemberRow.ID(userID: $0.userID, calendarID: $0.calendarID) }
    return try members.map { member in
      var shown: [String: KeptCalendar] = [:]
      let ids = try member.calendarsShown
      for id in ids {
        // "" with no value is the calendar there was before calendars; any
        // other comes with its value.
        shown[id] =
          kept[MemberRow.ID(userID: member.userID, calendarID: id)]
          ?? (id.isEmpty ? KeptCalendar(id: CalendarID(id), Pochical_V1_Calendar()) : nil)
      }
      let rows = memberRows(ids.compactMap { id in shown[id].map { (id, $0.blanks) } })
      return GroupMember(
        userID: member.userID, name: member.displayName, ownName: member.ownName,
        photoID: member.photoID, ownPhoto: member.ownPhoto,
        // Before theirs is known, the app's own default, which is theirs
        // until they change it.
        markLook: MarkLook(style: member.markStyle, fill: member.markFill) ?? Look().markLook,
        calendars: rows.compactMap { row in
          guard let calendar = shown[row.id] else { return nil }
          let id = MemberRow.ID(userID: member.userID, calendarID: row.id)
          var own: [Day: OwnDay] = [:]
          for row in days[id] ?? [] {
            if let day = Day(row.date) {
              own[day] = OwnDay(shift: row.pattern, start: row.start, end: row.end)
            }
          }
          return MemberCalendar(
            id: row.id, name: row.named ? calendar.name : nil,
            patternsByID: Dictionary(
              (patterns[id] ?? []).map { ($0.id, $0.row.pattern) },
              uniquingKeysWith: { first, _ in first }),
            days: own, orders: (orders[id] ?? []).compactMap(\.row.order), blanks: calendar.blanks)
        })
    }
  }
}

extension GroupMemberRow {
  /// The calendars they show the group, in their order: their `""`
  /// calendar alone while unset.
  var calendarsShown: [String] {
    get throws {
      guard let shownCalendars else { return [""] }
      return try JSONDecoder().decode([String].self, from: Data(shownCalendars.utf8))
    }
  }

  /// Who edits each of their calendars besides them, by the calendar's id;
  /// none for one no one else does.
  var editors: [String: Pochical_V1_CalendarEditors] {
    get throws {
      guard let editedCalendars else { return [:] }
      let shares = try Pochical_V1_CalendarShares(serializedBytes: editedCalendars).calendars
      return Dictionary(
        shares.map { ($0.calendarID, $0.editors) }, uniquingKeysWith: { _, last in last })
    }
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
