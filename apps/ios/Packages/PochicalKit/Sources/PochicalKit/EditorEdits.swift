import Foundation
import PochicalProto
import SQLiteData

// What the person changes of a group member's calendar they may edit
// (spec/sync-protocol.md, Editors): the same changes as of their own,
// shown at once in what the device holds of the group and waiting in an
// outbox of the group's, which its socket sends.

/// An edit of someone else's calendar not yet acknowledged, as `OutboxEdit`
/// is of the person's own.
@Table("editorOutbox")
struct EditorOutboxRow: Hashable, Sendable {
  let id: Int
  var groupID: String
  var ownerID: String
  /// Its owner's id for it.
  var calendarID: String
  var opID: String
  /// The value's, as its owner's is (`valueKey`).
  var key: String
  var change: Data
  var clearFrom: String?

  var calendar: CalendarID {
    CalendarID(calendarID, of: .init(groupID: groupID, userID: ownerID))
  }
}

extension CalendarID.Owner {
  /// The calendar's `change` in the group, as the group would send it.
  func saying(_ change: Pochical_V1_Change) -> MemberValue {
    MemberValue(userID: userID, change: change)
  }
}

/// A value of a member's calendar: whose, and the change as it is of their
/// own.
struct MemberValue {
  let userID: String
  let change: Pochical_V1_Change
}

/// The calendar's edits were not taken, as the person may not edit it
/// any more: told of with none of them kept, for the app to say
/// 編集できなくなりました.
public let editingRefused = Notification.Name("EditorEdits.refused")

/// The groups whose sockets have edits of their members' calendars to send,
/// read again as they come to wait and go.
public struct WaitingEditorGroupsRequest: FetchKeyRequest, Hashable {
  public init() {}

  public func fetch(_ db: Database) throws -> Set<String> {
    try EditorEdits.waitingGroups(in: db)
  }
}

/// What the edits an Acked named came to.
enum EditorAcked {
  case settled
  /// The group's values are to come again from the start.
  case takenAgain
  /// As `takenAgain`, a calendar edited no more.
  case refused
}

enum EditorEdits {
  /// An edit of `calendar`, as `OwnValues.edit` takes one of the person's
  /// own.
  static func put(
    _ change: Pochical_V1_Change, of calendar: CalendarID, owner: CalendarID.Owner,
    clearFrom: Day?, in db: Database
  ) throws {
    guard try OwnValues.kept(calendar, in: db) != nil else { throw CalendarGone() }
    let opID = UUID().uuidString.lowercased()
    let row = EditorOutboxRow.Draft(
      groupID: owner.groupID, ownerID: owner.userID, calendarID: calendar.id, opID: opID,
      // One with no value, a finish of entering, is its own.
      key: change.valueKey ?? opID, change: try change.serializedData(), clearFrom: clearFrom?.key)
    try EditorOutboxRow.insert { row }.execute(db)
    try show(change, of: calendar, owner: owner, clearFrom: clearFrom?.key, in: db)
  }

  /// Puts the edit into what the device holds of the group; a new job's
  /// order takes back the days from its start, as it will in the group.
  private static func show(
    _ change: Pochical_V1_Change, of calendar: CalendarID, owner: CalendarID.Owner,
    clearFrom: String?, in db: Database
  ) throws {
    try GroupSync.show(owner.saying(change), in: owner.groupID, db: db)
    guard let clearFrom else { return }
    try MemberDayRow.where { $0.groupID.eq(owner.groupID) && $0.userID.eq(owner.userID) }
      .where { $0.calendarID.eq(calendar.id) && $0.date >= clearFrom }
      .delete().execute(db)
  }

  /// Puts the group's waiting edits into what it holds again, in their
  /// order, as a catch-up from the start empties it.
  static func showWaiting(of groupID: String, in db: Database) throws {
    for row in try waiting(of: groupID, in: db) {
      guard let owner = row.calendar.owner else { continue }
      try show(
        Pochical_V1_Change(serializedBytes: row.change), of: row.calendar, owner: owner,
        clearFrom: row.clearFrom, in: db)
    }
  }

  /// The edits an Acked names wait no more: what they came to has come
  /// before it. One `refused`, as the person may not edit its calendar any
  /// more, takes the calendar's others with it; the group's values are to
  /// come again from the start then, without them. So are they after a new
  /// job's order: the days the device took back for it are still the
  /// owner's where a newer order of theirs stood.
  static func acknowledge(
    _ opIDs: [String], refused: [String], of groupID: String, in db: Database
  ) throws -> EditorAcked {
    let lost = Set(
      try EditorOutboxRow.where { $0.opID.in(refused) }.fetchAll(db).map(\.calendar))
    let cleared = try EditorOutboxRow.where { $0.opID.in(opIDs) }.fetchAll(db)
      .contains { $0.clearFrom != nil }
    try EditorOutboxRow.where { $0.opID.in(opIDs) }.delete().execute(db)
    guard !lost.isEmpty || cleared else { return .settled }
    for row in try waiting(of: groupID, in: db) where lost.contains(row.calendar) {
      try EditorOutboxRow.find(row.id).delete().execute(db)
    }
    try GroupSync.reset(groupID, in: db)
    return lost.isEmpty ? .takenAgain : .refused
  }

  /// The groups with an edit waiting.
  static func waitingGroups(in db: Database) throws -> Set<String> {
    Set(try EditorOutboxRow.select(\.groupID).distinct().fetchAll(db))
  }

  /// A group left takes the edits of its members' calendars with it.
  static func dropWaiting(of groupID: String, in db: Database) throws {
    try EditorOutboxRow.where { $0.groupID.eq(groupID) }.delete().execute(db)
  }

  /// The group's newest waiting edit, nil when none waits.
  static func lastWaiting(of groupID: String, in db: Database) throws -> Int? {
    try EditorOutboxRow.where { $0.groupID.eq(groupID) }.order { $0.id.desc() }.fetchOne(db)?.id
  }

  static func waiting(of groupID: String, after id: Int = 0, in db: Database) throws
    -> [EditorOutboxRow]
  {
    try EditorOutboxRow.where { $0.groupID.eq(groupID) && $0.id > id }.order(by: \.id).fetchAll(db)
  }

  /// The group's edits after `id`, in order, as frames: a run of edits of
  /// one calendar and kind goes in one, as `Sync.frames` has it. Also the
  /// last edit's id.
  static func frames(of groupID: String, after id: Int, in db: Database) throws -> (
    frames: [Pochical_V1_ClientFrame], last: Int
  ) {
    var runs: [(calendar: CalendarID, frame: Pochical_V1_ClientFrame)] = []
    var last = id
    for row in try waiting(of: groupID, after: id, in: db) {
      last = row.id
      let change = try Pochical_V1_Change(serializedBytes: row.change)
      if runs.last?.calendar == row.calendar,
        runs[runs.count - 1].frame.add(change, opID: row.opID, clearFrom: row.clearFrom)
      {
        continue
      }
      var frame = Pochical_V1_ClientFrame()
      frame.add(change, opID: row.opID, clearFrom: row.clearFrom)
      runs.append((row.calendar, frame))
    }
    return (runs.map { $0.frame.asEditor(of: $0.calendar) }, last)
  }
}

extension Pochical_V1_ClientFrame {
  /// The owner's frame as an editor of `calendar` sends it.
  fileprivate func asEditor(of calendar: CalendarID) -> Self {
    .with {
      $0.editorEdits.ownerID = calendar.owner?.userID ?? ""
      $0.editorEdits.calendarID = calendar.id
      switch kind {
      case .dayEdits(let edits): $0.editorEdits.dayEdits = edits
      case .patternEdits(let edits): $0.editorEdits.patternEdits = edits
      case .repeatOrdersEdits(let edits): $0.editorEdits.repeatOrdersEdits = edits
      case .entryFinished(let edit): $0.editorEdits.entryFinished = edit
      // Nothing else of a calendar is an editor's to change.
      default: break
      }
    }
  }
}

/// The edits of the group's calendars waiting, which what the group sends
/// is held against: a value comes as the group had it when it sent it, so
/// one set before a waiting edit of the same value, or taken back by a new
/// job's order waiting, is left out, and what the edit comes to follows.
struct WaitingEditorEdits {
  private let rows: [(row: EditorOutboxRow, change: Pochical_V1_Change)]

  init(of groupID: String, in db: Database) throws {
    rows = try EditorEdits.waiting(of: groupID, in: db).map {
      ($0, try Pochical_V1_Change(serializedBytes: $0.change))
    }
  }

  /// Whether `value`, come from the group, gives way to one waiting.
  func isNewer(than value: MemberValue) -> Bool {
    guard let set = value.change.hlc.map(Clock.init), let key = value.change.valueKey else {
      return false
    }
    return rows.contains { row, change in
      guard row.ownerID == value.userID, let clock = change.hlc.map(Clock.init) else {
        return false
      }
      if row.key == key { return set < clock }
      guard let from = row.clearFrom, case .day(let day) = value.change.kind,
        day.calendarID == row.calendarID
      else { return false }
      return givesWay(
        date: day.date, field: day.field, set: set, floor: OrderFloor(from: from, clock: clock))
    }
  }
}

extension DatabaseMigrator {
  /// The edits of others' calendars waiting for their groups' sockets.
  mutating func registerEditorOutbox() {
    registerMigration("Create the outbox of edits of others' calendars") { db in
      try #sql(
        """
        CREATE TABLE "editorOutbox" (
          "id" INTEGER PRIMARY KEY AUTOINCREMENT,
          "groupID" TEXT NOT NULL,
          "ownerID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL,
          "opID" TEXT NOT NULL UNIQUE,
          "key" TEXT NOT NULL,
          "change" BLOB NOT NULL,
          "clearFrom" TEXT
        ) STRICT
        """
      )
      .execute(db)
    }
  }
}
