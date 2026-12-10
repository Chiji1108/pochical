import Foundation
import PochicalProto
import SQLiteData
import Testing

@testable import PochicalKit

// The calendars of others' the person may edit (spec/sync-protocol.md,
// Editors) and those on their home (spec/calendar.md, Calendars).

struct HomeVectors: Decodable, Sendable {
  struct HomeCase: VectorCase {
    struct Calendar: Decodable, Sendable {
      let owner: String?
      let calendar: String
    }
    struct Group: Decodable, Sendable {
      let id: String
      let editable: [Calendar]
    }
    struct Shown: Decodable, Equatable, Sendable {
      let owner: String?
      let calendar: String
      let group: String?
    }
    let name: String
    let own: [String]
    let groups: [Group]
    let hidden: [Calendar]
    let expected: [Shown]
  }

  struct MayEditCase: VectorCase {
    struct Person: Decodable, Sendable {
      let userId: String
      let joinedAtMs: Int64
    }
    struct Editors: Decodable, Sendable {
      let everyone: Bool
      let people: [Person]
    }
    let name: String
    let editors: Editors?
    let member: Person
    let expected: Bool
  }

  let home: [HomeCase]
  let mayEdit: [MayEditCase]
}

@Test(arguments: try vectors("calendars", as: HomeVectors.self).home)
func theCalendarsOnHome(_ vector: HomeVectors.HomeCase) {
  let listed = listedCalendars(
    own: vector.own.map { CalendarID($0) },
    editable: vector.groups.flatMap { group in
      group.editable.map { each in
        CalendarID(each.calendar, of: .init(groupID: group.id, userID: each.owner ?? ""))
      }
    })
  let home = homeCalendars(
    listed, hidden: Set(vector.hidden.map { CalendarKey(ownerID: $0.owner, id: $0.calendar) }))
  #expect(
    home.map { .init(owner: $0.owner?.userID, calendar: $0.id, group: $0.owner?.groupID) }
      == vector.expected)
}

@Test(arguments: try vectors("calendars", as: HomeVectors.self).mayEdit)
func whoMayEdit(_ vector: HomeVectors.MayEditCase) {
  let editors = vector.editors.map { kept in
    Pochical_V1_CalendarEditors.with {
      $0.everyone = kept.everyone
      $0.people = kept.people.map { person in
        .with {
          $0.userID = person.userId
          $0.joinedAtMs = person.joinedAtMs
        }
      }
    }
  }
  #expect(
    mayEdit(vector.member.userId, joinedAtMs: vector.member.joinedAtMs, editors: editors)
      == vector.expected)
}

/// What the device keeps of the person's own calendars reads as before
/// there were others, as a value and as a dictionary's key, and someone
/// else's comes back whole.
@Test func aCalendarsIdAsKept() throws {
  let theirs = CalendarID("", of: .init(groupID: "g", userID: "aya"))
  #expect(theirs.rawValue == "g/aya/")
  #expect(CalendarID(rawValue: theirs.rawValue) == theirs)
  let decoded = try JSONDecoder().decode(
    [CalendarID: [CalendarID]].self, from: Data(#"{"": ["oshi", "g/aya/plans"]}"#.utf8))
  #expect(
    decoded == ["": ["oshi", CalendarID("plans", of: .init(groupID: "g", userID: "aya"))]])
  #expect(
    String(decoding: try JSONEncoder().encode(["oshi" as CalendarID: 1]), as: UTF8.self)
      == #"{"oshi":1}"#)
}

/// A group "g" the person, `me`, is in with `aya`, whose `""` calendar
/// everyone may edit: 日勤 and an archived 夜勤 in an order of their own.
func groupWithAnEditableCalendar() throws -> any DatabaseWriter {
  let database = try appDatabase()
  try database.write { db in
    var state = try SyncState.current(in: db)
    state.owner = "me"
    try SyncState.upsert { state }.execute(db)
    try Groups.take(
      .with {
        $0.membership.groupID = "g"
        $0.membership.joinedAtMs = 1
        $0.membership.name = "カフェ ポチ"
      }, in: db)
    try GroupSync.take(ayasChanges(), of: "g", in: db)
  }
  return database
}

/// What the group says of its members and aya's calendar, whole.
func ayasChanges(editors: Pochical_V1_CalendarEditors = .with { $0.everyone = true })
  -> [Pochical_V1_Change]
{
  func pattern(_ id: String, archived: Bool = false) -> Pochical_V1_Change {
    .with {
      $0.memberPattern.userID = "aya"
      $0.memberPattern.pattern.id = id
      $0.memberPattern.pattern.pattern = Pattern(
        id: id, name: id, emoji: "☀️", symbol: "日", icon: "sun", color: 1, countsAsOff: false,
        archived: archived
      ).wire
      $0.memberPattern.pattern.hlc = clock(10)
    }
  }
  return [
    .with {
      $0.cursor = 1
      $0.member.userID = "me"
      $0.member.displayName = "しんご"
      $0.member.joinedAtMs = 2
    },
    .with {
      $0.cursor = 2
      $0.member.userID = "aya"
      $0.member.displayName = "さくら"
      $0.member.joinedAtMs = 1
      $0.member.editedCalendars = [.with { $0.editors = editors }]
    },
    pattern("day"), pattern("night", archived: true),
    .with {
      $0.cursor = 5
      $0.memberPatternOrder.userID = "aya"
      $0.memberPatternOrder.order.ids = ["night", "day"]
      $0.memberPatternOrder.order.hlc = clock(10)
    },
  ]
}

func clock(_ ms: Int64, _ device: String = "theirs") -> Pochical_V1_Hlc {
  .with {
    $0.physicalMs = ms
    $0.deviceID = device
  }
}

let ayas = CalendarID("", of: .init(groupID: "g", userID: "aya"))

/// Someone else's calendar the person may edit is listed after their own
/// by its owner, read with its archived patterns and their order, and gone
/// once they may not.
@Test func anEditableCalendarIsListedAndRead() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    let listed = try OwnValues.listedCalendars(in: db)
    #expect(listed.home.map(\.id) == ["", ayas])
    #expect(listed.home.last?.name == "さくら")
    #expect(listed.home.last?.owner?.userID == "aya")
    #expect(listed.own.map(\.id) == [""])
    #expect(try OwnValues.calendars(in: db).map(\.id) == [""])

    let bound = try BoundCalendarRequest(ayas).fetch(db)
    #expect(bound.kept?.id == ayas)
    #expect(bound.calendar.patterns.map(\.id) == ["night", "day"])
    #expect(bound.calendar.patterns.map(\.archived) == [true, false])

    try GroupSync.take(
      ayasChanges(editors: .with { $0.people = [.with { $0.userID = "me"; $0.joinedAtMs = 1 }] }),
      of: "g", in: db)
    #expect(try OwnValues.listedCalendars(in: db).all.map(\.id) == [""])
    #expect(try BoundCalendarRequest(ayas).fetch(db).kept == nil)
  }
}

/// ホームに表示しない goes as one of the person's own values, keeps the
/// calendar listed, and leaves the last on home there.
@Test func aCalendarKeptOffHome() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try OwnValues.setHidden(true, ayas, now: 1_000, in: db)
    var listed = try OwnValues.listedCalendars(in: db)
    #expect(listed.home.map(\.id) == [""])
    #expect(listed.all.map(\.id) == ["", ayas])
    #expect(listed.isHidden(ayas))
    let frames = try Sync.frames(after: 0, in: db).frames
    #expect(
      frames.first?.calendarEdits.edits.first?.hidden.calendars == [.with { $0.ownerID = "aya" }])

    try OwnValues.setHidden(true, "", now: 1_001, in: db)
    #expect(try OwnValues.listedCalendars(in: db).home.map(\.id) == [""])

    try OwnValues.setHidden(false, ayas, now: 1_002, in: db)
    try OwnValues.setHidden(true, "", now: 1_003, in: db)
    listed = try OwnValues.listedCalendars(in: db)
    #expect(listed.home.map(\.id) == [ayas])
  }
}
