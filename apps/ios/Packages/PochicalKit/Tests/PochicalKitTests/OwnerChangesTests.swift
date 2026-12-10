import Foundation
import PochicalProto
import SQLiteData
import Testing

@testable import PochicalKit

// A calendar's owner changing (spec/calendar.md, Changing its owner).

private struct OwnerVectors: Decodable, Sendable {
  struct Place: Decodable, Equatable, Sendable {
    let owner: String?
    let calendar: String
  }
  struct Person: Decodable, Equatable, Sendable {
    let person: String
    let group: String
  }

  struct Followed: VectorCase {
    struct Move: Decodable, Sendable {
      let owner: String?
      let calendar: String
      let toOwner: String
      let toCalendar: String
    }
    let name: String
    let me: String
    let moves: [Move]
    let calendar: Place
    let expected: Place
  }

  struct NewOwners: VectorCase {
    struct Group: Decodable, Sendable {
      let id: String
      let members: [String]
    }
    let name: String
    let me: String
    let own: Int
    let groups: [Group]
    let expected: [Person]
  }

  struct EditorsAfter: VectorCase {
    struct Expected: Decodable, Sendable {
      let everyone: Bool
      let people: [String]
    }
    let name: String
    let members: [String]
    let editors: [String]
    let everyone: Bool
    let from: String
    let to: String
    let expected: Expected
  }

  struct Leaving: VectorCase {
    struct Group: Decodable, Sendable {
      let id: String
      let calendars: [String: [String]]
    }
    struct Asked: Decodable, Equatable, Sendable {
      let calendar: String
      let people: [Person]
    }
    let name: String
    let own: [String]
    let groups: [Group]
    let expected: [Asked]
  }

  let followed: [Followed]
  let newOwners: [NewOwners]
  let editorsAfter: [EditorsAfter]
  let leaving: [Leaving]
}

private struct OwnerCardVectors: Decodable, Sendable {
  struct Card: VectorCase {
    struct Expected: Decodable, Sendable {
      let text: String
      let action: String?
      let cancels: Bool
      let waits: String?
    }
    let name: String
    let me: String
    let asked: Bool
    let state: LineNotice.OwnerChange.State
    let calendarName: String
    let expected: Expected
  }
  let ownerCard: [Card]
}

@Test(arguments: try vectors("calendars", as: OwnerVectors.self).followed)
private func aCalendarWhoseOwnerChangedIsFollowed(_ vector: OwnerVectors.Followed) {
  let moves = CalendarMoves(
    vector.moves.map {
      CalendarMoveRow(
        ownerID: $0.owner ?? "", calendarID: $0.calendar, toOwnerID: $0.toOwner,
        toCalendarID: $0.toCalendar)
    }, me: vector.me)
  let now = moves.followed(CalendarKey(ownerID: vector.calendar.owner, id: vector.calendar.calendar))
  #expect(OwnerVectors.Place(owner: now.ownerID, calendar: now.id) == vector.expected)
}

@Test(arguments: try vectors("calendars", as: OwnerVectors.self).newOwners)
private func whomACalendarCanGoTo(_ vector: OwnerVectors.NewOwners) {
  let people = newOwners(
    groups: vector.groups.map { ($0.id, $0.members) }, me: vector.me, own: vector.own)
  #expect(
    people.map { OwnerVectors.Person(person: $0.person, group: $0.group) } == vector.expected)
}

@Test(arguments: try vectors("calendars", as: OwnerVectors.self).editorsAfter)
private func whoEditsOnceTheOwnerChanged(_ vector: OwnerVectors.EditorsAfter) {
  #expect(vector.expected.everyone == vector.everyone)
  #expect(
    editorsAfter(
      members: vector.members, editors: Set(vector.editors), everyone: vector.everyone,
      from: vector.from, to: vector.to) == vector.expected.people)
}

@Test(arguments: try vectors("calendars", as: OwnerVectors.self).leaving)
private func whatLeavingAsksAbout(_ vector: OwnerVectors.Leaving) {
  let asked = leavingCalendars(
    own: vector.own, groups: vector.groups.map { ($0.id, $0.calendars) })
  #expect(
    asked.map { asked in
      OwnerVectors.Leaving.Asked(
        calendar: asked.calendar,
        people: asked.people.map { OwnerVectors.Person(person: $0.person, group: $0.group) })
    } == vector.expected)
}

@Test(arguments: try vectors("chat", as: OwnerCardVectors.self).ownerCard)
private func theCardOfAnOwnerChanging(_ vector: OwnerCardVectors.Card) {
  let change = LineNotice.OwnerChange(
    fromUserID: "m", toUserID: "a", calendarID: "c", calendarName: vector.calendarName,
    asked: vector.asked, state: vector.state)
  let notice = LineNotice(kind: .ownerChange, ownerChange: change)
  let names = ["m": "店長", "a": "Aさん", "b": "Bさん"]
  #expect(notice.words(by: "m") { names[$0] ?? "" } == vector.expected.text)
  let part: LineNotice.OwnerChange.Part? =
    switch vector.expected {
    case let expected where expected.action == "receive": .receive
    case let expected where expected.action == "give": .give
    case let expected where expected.cancels: .cancel
    case let expected: expected.waits.map { .waits($0) }
    }
  #expect(change.part(of: vector.me) == part)
}

/// One in a state a newer app has shows nothing, as one of a kind it has.
@Test func aCardInAStateTheAppDoesNotKnowIsNoNotice() {
  var wire = Pochical_V1_ChatNotice.with { $0.kind = .ownerChange }
  #expect(LineNotice(wire) == nil)
  wire.ownerChange.state = .UNRECOGNIZED(9)
  #expect(LineNotice(wire) == nil)
  wire.ownerChange.state = .done
  #expect(LineNotice(wire)?.ownerChange?.state == .done)
}

/// Lines were kept before a notice could be of an owner changing.
@Test func aNoticeKeptBeforeOwnersChangedIsRead() throws {
  let kept = Data(
    #"{"kind":"left","subjectID":"","name":"","markChanged":false,"endsAtMs":0}"#.utf8)
  #expect(try JSONDecoder().decode(LineNotice.self, from: kept) == LineNotice(kind: .left))
}

/// aya's calendar, which the person edits, becomes the person's own: the
/// hidden list and what was picked on the device follow it, the list sent
/// whole as it is now.
@Test func whatTheDeviceKeepsFollowsACalendarWhoseOwnerChanged() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try OwnValues.setHidden(true, ayas, now: 1_000, in: db)
    try GroupSync.take(
      [
        .with {
          $0.memberCalendar.userID = "aya"
          $0.memberCalendar.calendar.id = ""
          $0.memberCalendar.calendar.movedToUser = "me"
          $0.memberCalendar.calendar.movedToCalendar = "new"
        },
        .with {
          $0.member.userID = "aya"
          $0.member.displayName = "さくら"
          $0.member.joinedAtMs = 1
          $0.member.shownCalendars.ids = []
        },
      ], of: "g", in: db)
    let made = try OwnValues.addCalendar("new", in: db)

    var listed = try OwnValues.listedCalendars(in: db)
    #expect(listed.all.map(\.id) == ["", made])
    #expect(listed.home.map(\.id) == [""])
    #expect(listed.followed(ayas) == made)
    #expect(listed.followed("") == "")

    try OwnValues.setHidden(false, made, now: 1_001, in: db)
    listed = try OwnValues.listedCalendars(in: db)
    #expect(listed.home.map(\.id) == ["", made])
    #expect(try HiddenCalendarRow.fetchCount(db) == 0)
  }
}

/// The person and aya in a group shown two calendars of the person's, one
/// of which aya edits.
@Test func whoMayOwnACalendarAndWhoEditsItAfter() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    let shared = try OwnValues.addCalendar("shared", in: db)
    try GroupSync.take(
      [
        .with {
          $0.member.userID = "me"
          $0.member.displayName = "しんご"
          $0.member.joinedAtMs = 2
          $0.member.shownCalendars.ids = ["", shared.id]
          $0.member.editedCalendars = [
            .with {
              $0.calendarID = shared.id
              $0.editors.people = [
                .with {
                  $0.userID = "aya"
                  $0.joinedAtMs = 1
                }
              ]
            }
          ]
        }
      ], of: "g", in: db)

    #expect(try NewOwnersRequest(shared).fetch(db).map(\.userID) == ["aya"])
    let after = try EditorsAfterRequest(calendarID: shared.id, from: "me", to: "aya").fetch(db)
    #expect(after.map(\.group.id) == ["g"])
    #expect(after.first?.isEveryone == false)
    #expect(after.first?.people.map(\.userID) == ["me"])

    let leaving = try #require(try LeavingCalendarsRequest(groupID: "g").fetch(db))
    #expect(leaving.calendars.map(\.id) == [shared])
    #expect(leaving.calendars.first?.people.map(\.userID) == ["aya"])
    #expect(leaving.most == 1)
    #expect(try LeavingCalendarsRequest(groupID: nil).fetch(db) == leaving)
    #expect(try LeavingCalendarsRequest(groupID: "other").fetch(db)?.calendars.isEmpty == true)
  }
}

extension OwnValues {
  /// One of the person's own as their socket brings it.
  fileprivate static func addCalendar(_ id: String, in db: Database) throws -> CalendarID {
    try take(
      .with {
        $0.calendar.id = id
        $0.calendar.calendar.name = "Aさん"
        $0.calendar.hlc = clock(10)
      }, in: db)
    return CalendarID(id)
  }
}
