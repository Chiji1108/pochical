import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData

// The calendars on the person's home (spec/calendar.md, Calendars): their
// own, then those of their groups' members they may edit, but the ones
// they keep off it (ホームに表示しない).

/// Whether the member `userID`, in the group since `joinedAtMs`, may edit a
/// calendar `editors` edit: everyone in the group may, or those picked, as
/// of the joining they were picked in (spec/vectors/calendars.json,
/// mayEdit).
func mayEdit(
  _ userID: String, joinedAtMs: Int64, editors: Pochical_V1_CalendarEditors?
) -> Bool {
  guard let editors else { return false }
  return editors.everyone
    || editors.people.contains { $0.userID == userID && $0.joinedAtMs == joinedAtMs }
}

/// The calendars カレンダー lists: the person's own in their order, then
/// those they may edit, `editable`, in the order of their groups, members
/// and calendars, one reached by two groups once, as of the first.
func listedCalendars(own: [CalendarID], editable: [CalendarID]) -> [CalendarID] {
  var seen: Set<CalendarKey> = []
  return (own + editable).filter { seen.insert($0.key).inserted }
}

/// Those of `listed` on the home: all but the ones `hidden`, unless that
/// leaves none, when the first stays (spec/vectors/calendars.json, home).
func homeCalendars(_ listed: [CalendarID], hidden: Set<CalendarKey>) -> [CalendarID] {
  let shown = listed.filter { !hidden.contains($0.key) }
  return shown.isEmpty ? Array(listed.prefix(1)) : shown
}

/// One of the calendars the person keeps off their home.
@Table("hiddenCalendars")
struct HiddenCalendarRow: Hashable, Sendable {
  /// Whose it is, empty for the person's own.
  var ownerID: String
  var calendarID: String

  var key: CalendarKey { CalendarKey(ownerID: ownerID.isEmpty ? nil : ownerID, id: calendarID) }
}

/// Every calendar the person has or may edit, and those of them on their
/// home.
public struct ListedCalendars: Hashable, Sendable {
  /// カレンダー's list, those off the home among them.
  public let all: [KeptCalendar]
  /// The menu's and the page's.
  public let home: [KeptCalendar]
  /// Those whose owner changed.
  let moves: CalendarMoves

  /// Before any is read.
  public static let unread = ListedCalendars(
    all: [], home: [], moves: CalendarMoves([], me: ""))

  /// The person's own, in their order.
  public var own: [KeptCalendar] { all.filter { $0.owner == nil } }

  public func isHidden(_ id: CalendarID) -> Bool { !home.contains { $0.id == id } }

  /// A calendar picked on the device as it is listed now, whoever its owner
  /// has become since (spec/calendar.md, Changing its owner); as picked
  /// when it is listed no more.
  public func followed(_ picked: CalendarID) -> CalendarID {
    let key = moves.followed(picked.key)
    return key == picked.key ? picked : all.first { $0.id.key == key }?.id ?? picked
  }
}

extension OwnValues {
  /// Every calendar the person has or may edit, as `ListedCalendars` says.
  public static func listedCalendars(in db: Database) throws -> ListedCalendars {
    let own = try calendars(in: db)
    let editable = try GroupRow.order(by: \.joinedAtMs).fetchAll(db).flatMap {
      try editableCalendars(of: $0.id, in: db)
    }
    let byID = Dictionary((own + editable).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    let listed = PochicalKit.listedCalendars(own: own.map(\.id), editable: editable.map(\.id))
    let moves = try CalendarMoves(in: db)
    let hidden = try hiddenCalendars(following: moves, in: db)
    return ListedCalendars(
      all: listed.compactMap { byID[$0] },
      home: homeCalendars(listed, hidden: hidden).compactMap { byID[$0] }, moves: moves)
  }

  /// The calendars the person keeps off their home, one whose owner
  /// changed since as it is now.
  private static func hiddenCalendars(following moves: CalendarMoves, in db: Database) throws
    -> Set<CalendarKey>
  {
    Set(try HiddenCalendarRow.fetchAll(db).map { moves.followed($0.key) })
  }

  /// The calendar as listed: nil for one of the person's deleted, or of
  /// someone else's they may not edit, or no longer.
  static func kept(_ id: CalendarID, in db: Database) throws -> KeptCalendar? {
    let among = try id.owner.map { try editableCalendars(of: $0.groupID, in: db) } ?? calendars(in: db)
    return among.first { $0.id == id }
  }

  /// The calendars of the group's members the person may edit, by member
  /// and the member's order.
  static func editableCalendars(of groupID: String, in db: Database) throws -> [KeptCalendar] {
    let members = try GroupMemberRow.inGroup(groupID).fetchAll(db)
    let meID = try SyncState.current(in: db).owner
    guard let me = members.first(where: { $0.userID == meID }) else { return [] }
    var editable: [KeptCalendar] = []
    for member in members where member.userID != meID {
      let editors = try member.editors
      for shown in try member.calendarsShown
      where mayEdit(me.userID, joinedAtMs: me.joinedAtMs, editors: editors[shown]) {
        let id = CalendarID(shown, of: .init(groupID: groupID, userID: member.userID))
        // "" with no value is the calendar there was before calendars; any
        // other comes with its value.
        guard let value = try id.value(db) ?? (shown.isEmpty ? Pochical_V1_Calendar() : nil)
        else { continue }
        editable.append(
          KeptCalendar(
            id: id, value,
            owner: CalendarOwner(
              userID: member.userID, name: member.shownName, photoID: member.photoID,
              groupID: groupID)))
      }
    }
    return editable
  }

  /// Keeps the calendar off the person's home, on every device of theirs,
  /// or puts it back (ホームに表示しない). The last on it stays there.
  public static func setHidden(
    _ hidden: Bool, _ calendar: CalendarID, now: Int64, in db: Database
  ) throws {
    if hidden, try listedCalendars(in: db).home.map(\.id) == [calendar] { return }
    var keys = try hiddenCalendars(following: CalendarMoves(in: db), in: db)
    guard keys.contains(calendar.key) != hidden else { return }
    if hidden {
      keys.insert(calendar.key)
    } else {
      keys.remove(calendar.key)
    }
    guard keys.count <= SyncLimits.hiddenCalendars else { throw Unfit() }
    var value = Pochical_V1_HiddenCalendars()
    value.calendars = keys.map { key in
      .with {
        $0.ownerID = key.ownerID ?? ""
        $0.calendarID = key.id
      }
    }
    value.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.hiddenCalendars = value
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
  }
}

/// The person's calendars and those they may edit, read again as they
/// change.
public struct CalendarsRequest: FetchKeyRequest, Hashable {
  public init() {}

  public func fetch(_ db: Database) throws -> ListedCalendars {
    try OwnValues.listedCalendars(in: db)
  }
}

/// The rows of a group's tables the person enters (spec/calendar.md, From a
/// group's table): their own calendars' and those they may edit there,
/// each with the patterns it is entered from, in its order.
public struct EnterableRowsRequest: FetchKeyRequest, Hashable {
  public struct Calendar: Hashable, Sendable {
    public let id: CalendarID
    public let patterns: [Pattern]
  }

  public let groupID: String

  public init(groupID: String) {
    self.groupID = groupID
  }

  public func fetch(_ db: Database) throws -> [MemberRow.ID: Calendar] {
    let me = try SyncState.current(in: db).owner
    let calendars =
      try OwnValues.calendars(in: db) + OwnValues.editableCalendars(of: groupID, in: db)
    var rows: [MemberRow.ID: Calendar] = [:]
    for id in calendars.map(\.id) {
      rows[MemberRow.ID(userID: id.owner?.userID ?? me, calendarID: id.id)] = Calendar(
        id: id, patterns: try OwnValues.patterns(of: id, in: db).inUse)
    }
    return rows
  }
}

extension DatabaseMigrator {
  /// Who edits each calendar a member shows, the order of its patterns and
  /// which are archived, for those who may edit it to read it as its owner
  /// does, and the calendars the person keeps off their home.
  mutating func registerEditors() {
    registerMigration("Keep who edits the groups' calendars and those off home") { db in
      // Unset: no one but the owner.
      try #sql(#"ALTER TABLE "groupMembers" ADD COLUMN "editedCalendars" BLOB"#).execute(db)
      try #sql(
        #"ALTER TABLE "memberPatterns" ADD COLUMN "archived" INTEGER NOT NULL DEFAULT 0"#
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "memberPatternOrder" (
          "groupID" TEXT NOT NULL,
          "userID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL,
          "position" INTEGER NOT NULL,
          "patternID" TEXT NOT NULL,
          PRIMARY KEY ("groupID", "userID", "calendarID", "position")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "hiddenCalendars" (
          "ownerID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL,
          PRIMARY KEY ("ownerID", "calendarID")
        ) STRICT
        """
      )
      .execute(db)
    }
  }
}
