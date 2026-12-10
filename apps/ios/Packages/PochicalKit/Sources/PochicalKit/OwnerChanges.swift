import Connect
import Foundation
import PochicalProto
import SQLiteData

// A calendar's owner changing (持ち主を変える; spec/calendar.md, Changing its
// owner): where a calendar went, whom it can go to and who edits it after,
// the card in the chat, and the calls.

// MARK: Where calendars went

/// A calendar whose owner changed: whose it was and is now, as the
/// server says it with the calendar (`CalendarValue.moved_to_user`,
/// `moved_to_calendar`). It is for good, as the calendar's new id is made
/// for it.
@Table("calendarMoves")
struct CalendarMoveRow: Hashable, Sendable {
  /// Whose it was, empty for the person's own.
  var ownerID: String
  var calendarID: String
  var toOwnerID: String
  var toCalendarID: String
}

/// The calendars whose owner changed, as the device holds them.
struct CalendarMoves: Hashable, Sendable {
  private let moves: [CalendarKey: CalendarKey]
  private let me: String

  init(_ rows: [CalendarMoveRow], me: String) {
    self.me = me
    // One of the person's own may be held twice, as theirs and as a group
    // says it: the same move.
    moves = Dictionary(
      rows.map {
        (
          CalendarKey(ownerID: $0.ownerID, id: $0.calendarID, me: me),
          CalendarKey(ownerID: $0.toOwnerID, id: $0.toCalendarID, me: me)
        )
      }, uniquingKeysWith: { first, _ in first })
  }

  init(in db: Database) throws {
    self.init(
      try CalendarMoveRow.fetchAll(db), me: try SyncState.current(in: db).owner)
  }

  /// What a calendar kept by its owner and id is now: the one it went to,
  /// and where that went after (spec/vectors/calendars.json, followed).
  func followed(_ key: CalendarKey) -> CalendarKey {
    var left = moves
    var at = CalendarKey(ownerID: key.ownerID ?? "", id: key.id, me: me)
    while let next = left.removeValue(forKey: at) { at = next }
    return at
  }

  /// Keeps where the calendar of `ownerID`'s, empty for the person's own,
  /// went, when its value says so.
  static func keep(
    _ value: Pochical_V1_CalendarValue, of ownerID: String, in db: Database
  ) throws {
    guard !value.movedToUser.isEmpty else { return }
    let row = CalendarMoveRow(
      ownerID: ownerID, calendarID: value.id, toOwnerID: value.movedToUser,
      toCalendarID: value.movedToCalendar)
    try CalendarMoveRow.where { $0.ownerID.eq(ownerID) && $0.calendarID.eq(value.id) }
      .delete().execute(db)
    try CalendarMoveRow.insert { row }.execute(db)
  }
}

extension CalendarKey {
  /// The calendar of `ownerID`'s: the person's own whether that is empty or
  /// `me`.
  fileprivate init(ownerID: String, id: String, me: String) {
    self.init(ownerID: ownerID.isEmpty || ownerID == me ? nil : ownerID, id: id)
  }
}

extension DatabaseMigrator {
  /// Where the calendars whose owner changed went.
  mutating func registerCalendarMoves() {
    registerMigration("Keep where calendars whose owner changed went") { db in
      try #sql(
        """
        CREATE TABLE "calendarMoves" (
          "ownerID" TEXT NOT NULL,
          "calendarID" TEXT NOT NULL,
          "toOwnerID" TEXT NOT NULL,
          "toCalendarID" TEXT NOT NULL,
          PRIMARY KEY ("ownerID", "calendarID")
        ) STRICT
        """
      )
      .execute(db)
    }
  }
}

// MARK: Whom it can go to

/// Someone, as of a group they are in with the person.
struct PersonInGroup: Hashable, Sendable {
  let person: String
  let group: String
}

/// Everyone of `groups`, each once, as of the first group they are in.
private func firstMet(_ groups: [(id: String, people: [String])]) -> [PersonInGroup] {
  var seen: Set<String> = []
  return groups.flatMap { group in
    group.people.filter { seen.insert($0).inserted }
      .map { PersonInGroup(person: $0, group: group.id) }
  }
}

/// Whom `me` may make a calendar's owner: the others of the `groups` shown
/// it, while it is not the only one of the `own` calendars they keep
/// (spec/vectors/calendars.json, newOwners).
func newOwners(groups: [(id: String, members: [String])], me: String, own: Int)
  -> [PersonInGroup]
{
  guard own > 1 else { return [] }
  return firstMet(groups.map { ($0.id, $0.members.filter { $0 != me }) })
}

/// Which of the person's `own` calendars leaving `groups` asks about, with
/// who may be made their owner there: those someone else edits in one of
/// them, `editors` by calendar (spec/vectors/calendars.json, leaving).
func leavingCalendars(own: [String], groups: [(id: String, editors: [String: [String]])])
  -> [(calendar: String, people: [PersonInGroup])]
{
  guard own.count > 1 else { return [] }
  return own.compactMap { calendar in
    let people = firstMet(groups.map { ($0.id, $0.editors[calendar] ?? []) })
    return people.isEmpty ? nil : (calendar, people)
  }
}

/// Who edits a calendar in a group once its owner is `to` rather than
/// `from`, of those who do now: the one before is one more of them, and
/// the new one no longer named; none named while `everyone` does
/// (spec/vectors/calendars.json, editorsAfter).
func editorsAfter(
  members: [String], editors: Set<String>, everyone: Bool, from: String, to: String
) -> [String] {
  everyone ? [] : members.filter { $0 != to && ($0 == from || editors.contains($0)) }
}

/// A group shown a calendar, as its socket last said it.
private struct GroupShown {
  let group: GroupRow
  let ownerID: String
  /// Everyone in it, in the order they joined.
  let members: [GroupMemberRow]
  /// Who edits the calendar there besides its owner.
  let editors: CalendarEditors

  /// Those of the person's groups shown the calendar of `ownerID`'s, in
  /// the order the app lists them.
  static func all(
    of calendarID: String, owner ownerID: String, in db: Database
  ) throws -> [GroupShown] {
    try GroupRow.order(by: \.joinedAtMs).fetchAll(db).compactMap { group in
      let members = try GroupMemberRow.inGroup(group.id).fetchAll(db)
      guard let owner = members.first(where: { $0.userID == ownerID }),
        try owner.calendarsShown.contains(calendarID)
      else { return nil }
      return GroupShown(
        group: group, ownerID: ownerID, members: members,
        editors: CalendarEditors(kept: try owner.editors[calendarID] ?? .init()))
    }
  }

  /// Those who edit the calendar there besides its owner.
  var editing: [GroupMemberRow] {
    members.filter { $0.userID != ownerID && editors.contains($0) }
  }
}

extension GroupMemberRow {
  /// Those in the group now, in the order they joined.
  public static func inGroup(_ groupID: String)
    -> some SelectStatementOf<GroupMemberRow> & Sendable
  {
    GroupMemberRow.where { $0.groupID.eq(groupID) && !$0.left }.order(by: \.joinedAtMs)
  }
}

extension [GroupMemberRow] {
  fileprivate func first(as met: PersonInGroup) -> GroupMemberRow? {
    first { $0.userID == met.person && $0.groupID == met.group }
  }
}

/// The people the person may make a calendar's owner (新しい持ち主), each as
/// of the group the change is proposed in, read again as the groups change.
public struct NewOwnersRequest: FetchKeyRequest, Hashable {
  let calendarID: String

  public init(_ calendar: CalendarID) {
    calendarID = calendar.id
  }

  public func fetch(_ db: Database) throws -> [GroupMemberRow] {
    let me = try SyncState.current(in: db).owner
    let groups = try GroupShown.all(of: calendarID, owner: me, in: db)
    let members = groups.flatMap(\.members)
    return newOwners(
      groups: groups.map { ($0.group.id, $0.members.map(\.userID)) }, me: me,
      own: try OwnValues.calendars(in: db).count
    )
    .compactMap { members.first(as: $0) }
  }
}

/// Who edits a calendar in each group its owner before and its new one are
/// both in, once it changes (編集できる人 as it will be).
public struct EditorsAfterRequest: FetchKeyRequest, Hashable {
  public struct Editors: Hashable, Sendable, Identifiable {
    public let group: GroupRow
    public let isEveryone: Bool
    /// None while everyone does.
    public let people: [GroupMemberRow]
    public var id: String { group.id }
  }

  let calendarID: String
  let from: String
  let to: String

  public init(calendarID: String, from: String, to: String) {
    self.calendarID = calendarID
    self.from = from
    self.to = to
  }

  public func fetch(_ db: Database) throws -> [Editors] {
    try GroupShown.all(of: calendarID, owner: from, in: db)
      .filter { $0.members.contains { $0.userID == to } }
      .map { shown in
        let everyone = shown.editors.isEveryone
        let after = editorsAfter(
          members: shown.members.map(\.userID), editors: Set(shown.editing.map(\.userID)),
          everyone: everyone, from: from, to: to)
        return Editors(
          group: shown.group, isEveryone: everyone,
          people: shown.members.filter { after.contains($0.userID) })
      }
  }
}

/// The person's calendars others edit in a group they are leaving, or in
/// any of their groups as their account is deleted, each with who may be
/// made its owner.
public struct LeavingCalendarsRequest: FetchKeyRequest, Hashable {
  public struct Leaving: Hashable, Sendable, Identifiable {
    public let calendar: KeptCalendar
    public let people: [GroupMemberRow]
    public var id: CalendarID { calendar.id }
  }

  public struct Asked: Hashable, Sendable {
    public let calendars: [Leaving]
    /// How many of them may be passed on, as an account keeps one calendar
    /// at least.
    public let most: Int
  }

  /// Nil for every group.
  let groupID: String?

  public init(groupID: String?) {
    self.groupID = groupID
  }

  public func fetch(_ db: Database) throws -> Asked? {
    let me = try SyncState.current(in: db).owner
    let own = try OwnValues.calendars(in: db)
    let groupIDs = try GroupRow.order(by: \.joinedAtMs).fetchAll(db).map(\.id)
      .filter { groupID == nil || $0 == groupID }
    var editing: [String: [String: [GroupMemberRow]]] = [:]
    for calendar in own.map(\.id.id) {
      for shown in try GroupShown.all(of: calendar, owner: me, in: db) {
        editing[shown.group.id, default: [:]][calendar] = shown.editing
      }
    }
    let asked = leavingCalendars(
      own: own.map(\.id.id),
      groups: groupIDs.map { ($0, (editing[$0] ?? [:]).mapValues { $0.map(\.userID) }) })
    let members = editing.values.flatMap { $0.values.flatMap { $0 } }
    return Asked(
      calendars: asked.compactMap { asked in
        own.first { $0.id.id == asked.calendar }.map { calendar in
          Leaving(
            calendar: calendar, people: asked.people.compactMap { members.first(as: $0) })
        }
      },
      most: own.count - 1)
  }
}

// MARK: The card

extension LineNotice {
  /// A calendar's owner changing, from one member to another
  /// (spec/chat.md, Changing a calendar's owner): the card while it waits,
  /// then the line it ends as.
  public struct OwnerChange: Codable, Hashable, Sendable {
    public enum State: String, Codable, Sendable {
      case waiting, done, cancelled
    }

    /// Whose it is, or was once done, and who is to own it.
    public let fromUserID: String
    public let toUserID: String
    /// Its id as `fromUserID`'s.
    public let calendarID: String
    /// Its name when the line was written; empty once its owner's account
    /// was deleted.
    public let calendarName: String
    /// The new owner asked for it, for the owner to confirm; else the
    /// other way round.
    public let asked: Bool
    public let state: State

    init(
      fromUserID: String, toUserID: String, calendarID: String, calendarName: String,
      asked: Bool, state: State
    ) {
      self.fromUserID = fromUserID
      self.toUserID = toUserID
      self.calendarID = calendarID
      self.calendarName = calendarName
      self.asked = asked
      self.state = state
    }

    /// Nil for one in a state this app does not know, which it cannot word.
    init?(_ wire: Pochical_V1_OwnerChange) {
      let state: State
      switch wire.state {
      case .waiting: state = .waiting
      case .done: state = .done
      case .cancelled: state = .cancelled
      case .unspecified, .UNRECOGNIZED: return nil
      }
      self.init(
        fromUserID: wire.fromUserID, toUserID: wire.toUserID, calendarID: wire.calendarID,
        calendarName: wire.calendarName, asked: wire.asked, state: state)
    }

    func words(nameOf: (String) -> String) -> String {
      let to = nameOf(toUserID)
      return switch state {
      case .waiting where asked: "\(to)が「\(calendarName)」の持ち主になりたいそうです"
      case .waiting: "\(nameOf(fromUserID))が「\(calendarName)」の持ち主を\(to)に変えようとしています"
      case .done: "\(to)が「\(calendarName)」の持ち主になりました"
      case .cancelled:
        "\(calendarName.isEmpty ? "カレンダー" : "「\(calendarName)」")の持ち主の変更は取り消されました"
      }
    }

    /// What the card has for someone.
    public enum Part: Hashable, Sendable {
      /// 受け取る, for the one it is offered to.
      case receive
      /// 持ち主を変える, for the owner asked for it.
      case give
      /// 取り消す, for who proposed it.
      case cancel
      /// That it waits, in these words, for everyone else.
      case waits(String)
    }

    /// What the card has for `me`, nil once it is answered
    /// (spec/vectors/chat.json, ownerCard).
    public func part(of me: String?) -> Part? {
      guard state == .waiting else { return nil }
      let (proposer, confirmer) = asked ? (toUserID, fromUserID) : (fromUserID, toUserID)
      return switch me {
      case confirmer: asked ? .give : .receive
      case proposer: .cancel
      default: .waits(asked ? "返事待ち" : "受け取り待ち")
      }
    }
  }
}

// MARK: The calls

/// One of the person's calendars to pass on as they leave a group, to
/// someone who edits it there.
public struct CalendarPass: Hashable, Sendable {
  public let calendarID: CalendarID
  public let groupID: String
  public let toUserID: String

  public init(_ calendarID: CalendarID, to member: GroupMemberRow) {
    self.calendarID = calendarID
    groupID = member.groupID
    toUserID = member.userID
  }
}

extension Pochical_V1_LeaveGroupRequest {
  /// Leaving the group, those of `passes` in it passed on first.
  init(_ groupID: String, passing passes: [CalendarPass]) {
    self = .with {
      $0.groupID = groupID
      $0.passes = passes.filter { $0.groupID == groupID }.map { pass in
        .with {
          $0.calendarID = pass.calendarID.id
          $0.toUserID = pass.toUserID
        }
      }
    }
  }
}

/// Whether a call that changes a calendar's owner failed as the new one
/// keeps as many calendars as an account may (RESOURCE_EXHAUSTED), which
/// trying again does not get past.
public func newOwnerIsFull(_ error: any Error) -> Bool {
  (error as? ConnectError)?.code == .resourceExhausted
}

/// Whether one failed as the calendar is the only one its owner keeps
/// (FAILED_PRECONDITION), which trying again does not get past either.
public func isOwnersLastCalendar(_ error: any Error) -> Bool {
  (error as? ConnectError)?.code == .failedPrecondition
}

extension GroupCalls {
  /// Proposes in the group's chat that a calendar of `ownerID`'s shown
  /// there becomes `userID`'s: as its owner, offering it, or as `userID`,
  /// asking for it.
  public func proposeOwner(
    _ userID: String, of calendarID: String, ownedBy ownerID: String, in groupID: String
  ) async throws {
    let request = Pochical_V1_ProposeOwnerChangeRequest.with {
      $0.groupID = groupID
      $0.ownerID = ownerID
      $0.calendarID = calendarID
      $0.toUserID = userID
    }
    _ = try await client.proposeOwnerChange(request: request, headers: headers()).result.get()
  }

  /// Confirms the change the card at `seq` of the group's chat proposes, or
  /// calls it off.
  public func answerOwnerChange(_ seq: Int64, in groupID: String, confirmed: Bool) async throws {
    let request = Pochical_V1_AnswerOwnerChangeRequest.with {
      $0.groupID = groupID
      $0.seq = UInt64(seq)
      $0.confirmed = confirmed
    }
    _ = try await client.answerOwnerChange(request: request, headers: headers()).result.get()
  }
}
