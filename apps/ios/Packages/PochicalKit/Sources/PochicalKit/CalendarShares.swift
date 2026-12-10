import Foundation
import PochicalProto
import SQLiteData

// Which of the person's calendars each group is shown (グループに見せる,
// spec/calendar.md; spec/sync-protocol.md, Calendars): one value a group,
// sent whole, what an edit does not change kept as it is.

/// What a group is shown of one of the person's calendars.
public enum CalendarShare: Hashable, Sendable {
  /// 見せない.
  case hidden
  /// 見せる, `tellsChanges` whether its changes are told there
  /// (変更を知らせる).
  case shown(tellsChanges: Bool)
}

/// Who of a group edits a calendar besides its owner (編集できる人,
/// spec/sync-protocol.md, Editors).
public struct CalendarEditors: Hashable, Sendable {
  let kept: Pochical_V1_CalendarEditors

  /// No one: 自分だけ.
  public static let noOne = CalendarEditors(kept: .init())
  /// このグループのみんな, those who join later too.
  public static let everyone = CalendarEditors(kept: .with { $0.everyone = true })

  /// Those picked, as of their joining now.
  public static func people(_ members: [GroupMemberRow]) -> CalendarEditors {
    CalendarEditors(
      kept: .with {
        $0.people = members.map { member in
          .with {
            $0.userID = member.userID
            $0.joinedAtMs = member.joinedAtMs
          }
        }
      })
  }

  public var isEveryone: Bool { kept.everyone }

  public func contains(_ member: GroupMemberRow) -> Bool {
    mayEdit(member.userID, joinedAtMs: member.joinedAtMs, editors: kept)
  }
}

/// Which of the person's calendars each of their groups is shown.
public struct CalendarSharing: Hashable, Sendable {
  /// As kept, by group.
  let shares: [String: Pochical_V1_CalendarShares]

  /// Before any is read.
  public static let unread = CalendarSharing(shares: [:])

  private func kept(_ calendar: CalendarID, with groupID: String) -> Pochical_V1_CalendarShare? {
    (shares[groupID] ?? .unset(for: groupID)).calendars.first { $0.calendarID == calendar.id }
  }

  /// Who of the group edits the calendar besides the person.
  public func editors(of calendar: CalendarID, in groupID: String) -> CalendarEditors {
    kept(calendar, with: groupID).map { CalendarEditors(kept: $0.editors) } ?? .noOne
  }

  /// The groups that let others edit any of the person's calendars.
  public var groupsOthersEditIn: [String] {
    shares.filter { _, kept in
      kept.calendars.contains { $0.editors.everyone || !$0.editors.people.isEmpty }
    }
    .keys.sorted()
  }

  /// What the group is shown of the calendar.
  public func share(of calendar: KeptCalendar, with groupID: String) -> CalendarShare {
    guard let share = kept(calendar.id, with: groupID) else { return .hidden }
    return .shown(
      tellsChanges: calendarTellsChanges(
        blanks: calendar.blanks, set: share.hasNotifyChanges ? share.notifyChanges : nil))
  }
}

/// Whether the changes of a calendar whose blank days mean `blanks` are
/// told in a group shown it, `set` as kept for the two (nil unset): as
/// set, else on, but for a calendar of plans off
/// (spec/vectors/calendars.json, notify).
func calendarTellsChanges(blanks: Blank, set: Bool?) -> Bool {
  set ?? (blanks != .nothing)
}

/// Which calendars each group is shown, read again as that changes.
public struct CalendarSharingRequest: FetchKeyRequest, Hashable {
  public init() {}

  public func fetch(_ db: Database) throws -> CalendarSharing {
    let kept = try CalendarShareRow.fetchAll(db).map { row in
      (row.groupID, try Pochical_V1_CalendarShares(serializedBytes: row.shares))
    }
    return CalendarSharing(shares: Dictionary(uniqueKeysWithValues: kept))
  }
}

extension OwnValues {
  /// Shows the group the calendar, or shows it no more (見せる), its editors
  /// there going with it. Shown again, its changes are told as a new one's
  /// are.
  public static func setShown(
    _ on: Bool, calendar: CalendarID, to groupID: String, now: Int64, in db: Database
  ) throws {
    try changeShares(of: groupID, now: now, in: db) { shown in
      if !on {
        shown.removeAll { $0.calendarID == calendar.id }
      } else if !shown.contains(where: { $0.calendarID == calendar.id }) {
        shown.append(.with { $0.calendarID = calendar.id })
      }
    }
  }

  /// Turns 変更を知らせる on or off for the calendar, while the group is
  /// shown it.
  public static func setTellsChanges(
    _ on: Bool, calendar: CalendarID, in groupID: String, now: Int64, in db: Database
  ) throws {
    try changeShares(of: groupID, now: now, in: db) { shown in
      for index in shown.indices where shown[index].calendarID == calendar.id {
        shown[index].notifyChanges = on
      }
    }
  }

  /// Sets who of the group edits the calendar (編集できる人), while the
  /// group is shown it.
  public static func setEditors(
    _ editors: CalendarEditors, of calendar: CalendarID, in groupID: String, now: Int64,
    in db: Database
  ) throws {
    try changeShares(of: groupID, now: now, in: db) { shown in
      for index in shown.indices where shown[index].calendarID == calendar.id {
        if editors == .noOne {
          shown[index].clearEditors()
        } else {
          shown[index].editors = editors.kept
        }
      }
    }
  }

  /// Changes which calendars the group is shown, the value sent whole and
  /// the rest of it as kept. One that comes out the same sends nothing.
  private static func changeShares(
    of groupID: String, now: Int64, in db: Database,
    _ change: (inout [Pochical_V1_CalendarShare]) -> Void
  ) throws {
    let kept = try CalendarShareRow.find(groupID).fetchOne(db).map { row in
      try Pochical_V1_CalendarShares(serializedBytes: row.shares)
    }
    var shares = kept ?? .unset(for: groupID)
    let before = shares.calendars
    change(&shares.calendars)
    guard shares.calendars != before else { return }
    shares.hlc = try nextClock(now: now, in: db)
    var edited = Pochical_V1_Change()
    edited.calendarShares = shares
    try edit(edited, opID: UUID().uuidString.lowercased(), in: db)
  }
}

extension Pochical_V1_CalendarShares {
  /// What a group with none kept is shown: the `""` calendar alone.
  static func unset(for groupID: String) -> Self {
    .with {
      $0.groupID = groupID
      $0.calendars = [Pochical_V1_CalendarShare()]
    }
  }
}
