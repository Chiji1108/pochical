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

private func day(_ key: String) -> Day { Day(key)! }

func dayValue(_ date: String, _ shift: String?, at clock: Pochical_V1_Hlc)
  -> Pochical_V1_Change
{
  .with {
    $0.memberDay.userID = "aya"
    $0.memberDay.day.date = date
    $0.memberDay.day.field = .pattern
    if let shift { $0.memberDay.day.value = shift }
    $0.memberDay.day.hlc = clock
  }
}

func shift(_ date: String, in db: Database) throws -> PatternID? {
  try MemberDayRow.where { $0.date.eq(date) }.fetchOne(db)?.pattern
}

/// An edit of someone else's calendar shows at once, in the calendar and
/// in the group's tables, with nothing of it among the person's own, and
/// goes as its owner's frame, a run of one kind in one, the finish last.
@Test func anEditorsEditShowsAtOnceAndGoesOnTheGroupsSocket() throws {
  let database = try groupWithAnEditableCalendar()
  let first = day("2026-10-05")
  try database.write { db in
    #expect(try OwnValues.enter("day", on: first, of: ayas, now: 1_000, in: db))
    #expect(try OwnValues.enter("day", on: day("2026-10-06"), of: ayas, now: 1_000, in: db))
    try OwnValues.order(["day", "night"], of: ayas, now: 1_000, in: db)
    try OwnValues.finishEntering(today: first, of: ayas, in: db)

    #expect(try OwnCalendar(db, of: ayas).shown(from: first, through: first)[first]?.shift == "day")
    let members = try GroupSync.members(of: "g", from: first, through: first, in: db)
    #expect(
      members.first?.calendars.first?.shown(from: first, through: first)[first]?.shift == "day")
    #expect(try OwnValues.patterns(of: ayas, in: db).map(\.id) == ["day", "night"])
    #expect(try DayRow.fetchCount(db) == 0)
    #expect(try OutboxEdit.fetchCount(db) == 0)

    let (frames, last) = try EditorEdits.frames(of: "g", after: 0, in: db)
    #expect(frames.map(\.editorEdits.ownerID) == ["aya", "aya", "aya"])
    #expect(frames[0].editorEdits.dayEdits.edits.map(\.value.date) == ["2026-10-05", "2026-10-06"])
    #expect(frames[1].editorEdits.patternEdits.edits.first?.order.ids == ["day", "night"])
    #expect(frames[2].editorEdits.entryFinished.finished.today == "2026-10-05")
    #expect(try EditorEdits.lastWaiting(of: "g", in: db) == last)

    // Acknowledged, they wait no more and stay shown.
    let opIDs = try EditorOutboxRow.fetchAll(db).map(\.opID)
    #expect(try EditorEdits.acknowledge(opIDs, refused: [], of: "g", in: db) == .settled)
    #expect(try EditorEdits.lastWaiting(of: "g", in: db) == nil)
    #expect(try shift("2026-10-05", in: db) == "day")
  }
}

/// What the group sends gives way to a newer edit waiting of the same
/// value alone, and the device's clock goes past it.
@Test func aNewerEditWaitingStaysOverWhatTheGroupSends() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try OwnValues.enter("day", on: day("2026-10-05"), of: ayas, now: 1_000, in: db)
    try GroupSync.take(
      [
        dayValue("2026-10-05", "night", at: clock(999)),
        dayValue("2026-10-06", "night", at: clock(999)),
      ], of: "g", in: db)
    #expect(try shift("2026-10-05", in: db) == "day")
    #expect(try shift("2026-10-06", in: db) == "night")

    try GroupSync.take([dayValue("2026-10-05", "night", at: clock(5_000))], of: "g", in: db)
    #expect(try shift("2026-10-05", in: db) == "night")
    // Behind by its own time, the next edit still orders after it.
    try OwnValues.enter("day", on: day("2026-10-05"), of: ayas, now: 1_000, in: db)
    let clocks = try EditorOutboxRow.order(by: \.id).fetchAll(db)
      .compactMap { try Pochical_V1_Change(serializedBytes: $0.change).hlc?.physicalMs }
    #expect(clocks.last == 5_000)
  }
}

/// A new job's order takes the days from its start back at once, and what
/// the group sends of them set before it with it.
@Test func anEditorsNewJobTakesTheDaysBack() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try GroupSync.take(
      [
        dayValue("2026-10-05", "night", at: clock(20)),
        dayValue("2026-10-20", "night", at: clock(20)),
      ], of: "g", in: db)
    try OwnValues.start(
      RepeatOrder(sequence: ["day"], start: day("2026-10-10"), holidayCountry: "JP"), of: ayas,
      now: 1_000, in: db)
    #expect(try shift("2026-10-05", in: db) == "night")
    #expect(try shift("2026-10-20", in: db) == nil)
    #expect(
      try OwnCalendar(db, of: ayas)
        .shown(from: day("2026-10-20"), through: day("2026-10-20"))[day("2026-10-20")]?.shift
        == "day")

    try GroupSync.take([dayValue("2026-10-21", "night", at: clock(30))], of: "g", in: db)
    #expect(try shift("2026-10-21", in: db) == nil)
    let frames = try EditorEdits.frames(of: "g", after: 0, in: db).frames
    #expect(frames.first?.editorEdits.repeatOrdersEdits.edits.first?.clearFrom_p == "2026-10-10")
  }
}

/// The days a new job's order took back come again where a newer order of
/// the owner's stood, as the group sends nothing of them then.
@Test func daysANewJobsOrderTookBackComeAgain() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    let kept = dayValue("2026-10-20", "night", at: clock(20))
    try GroupSync.take([kept], of: "g", in: db)
    try OwnValues.start(
      RepeatOrder(sequence: ["day"], start: day("2026-10-10"), holidayCountry: "JP"), of: ayas,
      now: 1_000, in: db)
    #expect(try shift("2026-10-20", in: db) == nil)
    let sent = try EditorOutboxRow.fetchAll(db).map(\.opID)
    #expect(try EditorEdits.acknowledge(sent, refused: [], of: "g", in: db) == .takenAgain)
    #expect(try GroupSync.cursor(of: "g", in: db) == 0)
    try GroupSync.take(ayasChanges() + [kept], of: "g", in: db)
    #expect(try shift("2026-10-20", in: db) == "night")
  }
}

/// A Reset of the group keeps the edits waiting, shown over what comes
/// again; the group left takes them.
@Test func editsWaitingOutliveAResetButNotTheGroup() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try OwnValues.enter("day", on: day("2026-10-05"), of: ayas, now: 1_000, in: db)
    try GroupSync.reset("g", in: db)
    #expect(try shift("2026-10-05", in: db) == "day")
    #expect(try OwnValues.listedCalendars(in: db).home.map(\.id) == ["", ayas])
    try GroupSync.take(
      ayasChanges() + [dayValue("2026-10-05", "night", at: clock(20))], of: "g", in: db)
    #expect(try shift("2026-10-05", in: db) == "day")

    try Groups.leave("g", in: db)
    #expect(try EditorOutboxRow.fetchCount(db) == 0)
    #expect(try MemberDayRow.fetchCount(db) == 0)
  }
}

/// A group with an edit of a member's calendar waiting is one to hold the
/// socket of, whatever is on home, until the edit is acknowledged.
@Test func aGroupWithEditsWaitingIsHeld() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try OwnValues.setHidden(true, ayas, now: 900, in: db)
    let request = WaitingEditorGroupsRequest()
    #expect(try request.fetch(db) == [])
    try OwnValues.enter("day", on: day("2026-10-05"), of: ayas, now: 1_000, in: db)
    #expect(try request.fetch(db) == ["g"])
    let sent = try EditorOutboxRow.fetchAll(db).map(\.opID)
    #expect(try EditorEdits.acknowledge(sent, refused: [], of: "g", in: db) == .settled)
    #expect(try request.fetch(db) == [])
  }
}

/// The person's own row entered from a group's table shows in it at once:
/// the day and the next one the shift fills, and the day entered again.
@Test func onesOwnRowEnteredFromAGroupsTableShowsAtOnce() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    for (id, next) in [("night", "after"), ("after", nil)] {
      try PatternRow.insert {
        PatternRow(
          id: id, name: id, emoji: "", symbol: "夜", icon: "moon", color: 1, countsAsOff: false,
          nextDay: next, calendarID: "")
      }
      .execute(db)
    }
    func mine() throws -> [String: String?] {
      let rows = try MemberDayRow.where { $0.groupID.eq("g") && $0.userID.eq("me") }.fetchAll(db)
      return Dictionary(uniqueKeysWithValues: rows.map { ($0.date, $0.pattern) })
    }
    func enter(_ shift: PatternID?) throws {
      try OwnValues.enter(
        shift, on: day("2026-10-05"), of: "", fromTableOf: "g", today: day("2026-10-01"),
        now: 1_000, in: db)
    }
    try enter("night")
    #expect(try mine() == ["2026-10-05": "night", "2026-10-06": "after"])
    try enter("after")
    #expect(try mine()["2026-10-05"] == "after")
    #expect(try MemberDayRow.where { $0.userID.eq("aya") }.fetchCount(db) == 0)
  }
}

/// Edits refused, as the person may not edit the calendar any more, take
/// the calendar's others waiting with them, once, and the group's values
/// are to come again.
@Test func refusedEditsAreTakenBack() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try GroupSync.take([dayValue("2026-10-05", "night", at: clock(20))], of: "g", in: db)
    try OwnValues.enter("day", on: day("2026-10-05"), of: ayas, now: 1_000, in: db)
    let refused = try EditorOutboxRow.fetchAll(db).map(\.opID)
    try OwnValues.enter("day", on: day("2026-10-07"), of: ayas, now: 1_000, in: db)

    #expect(try EditorEdits.acknowledge(refused, refused: refused, of: "g", in: db) == .refused)
    #expect(try EditorOutboxRow.fetchCount(db) == 0)
    #expect(try GroupSync.cursor(of: "g", in: db) == 0)
    #expect(try OwnValues.listedCalendars(in: db).home.map(\.id) == ["", ayas])
    #expect(try EditorEdits.acknowledge(refused, refused: refused, of: "g", in: db) == .settled)

    // They come as they are without them, and no edit is taken.
    try GroupSync.take(
      ayasChanges(editors: .init()) + [dayValue("2026-10-05", "night", at: clock(20))], of: "g",
      in: db)
    #expect(try shift("2026-10-05", in: db) == "night")
    #expect(try shift("2026-10-07", in: db) == nil)
    #expect(throws: CalendarGone.self) {
      try OwnValues.enter("day", on: day("2026-10-08"), of: ayas, now: 2_000, in: db)
    }
    try OwnValues.finishEntering(today: day("2026-10-08"), of: ayas, in: db)
    #expect(try EditorOutboxRow.fetchCount(db) == 0)
  }
}

/// After clocks far ahead, an edit of someone else's calendar takes a new
/// one with the person's own.
@Test func editorsEditsAreRestampedWithTheRest() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    try OwnValues.enter("day", on: day("2026-10-05"), of: ayas, now: 9_000_000, in: db)
    try Sync.restamp(now: 1_000, in: db)
    let row = try #require(try EditorOutboxRow.fetchOne(db))
    #expect(try Pochical_V1_Change(serializedBytes: row.change).hlc?.physicalMs == 1_000)
  }
}

/// A group's day enters the rows of the person's own calendars and of
/// those they may edit there, from the patterns each has in use.
@Test func aGroupsRowsOfCalendarsThePersonEntersAreEntered() throws {
  let database = try groupWithAnEditableCalendar()
  try database.write { db in
    let rows = try EnterableRowsRequest(groupID: "g").fetch(db)
    let hers = try #require(rows[MemberRow.ID(userID: "aya", calendarID: "")])
    #expect(hers.id == ayas)
    #expect(hers.patterns.map(\.id) == ["day"])
    let me = try SyncState.current(in: db).owner
    #expect(rows[MemberRow.ID(userID: me, calendarID: "")]?.id == "")
    let elsewhere = try EnterableRowsRequest(groupID: "other").fetch(db)
    #expect(elsewhere.values.allSatisfy { $0.id.owner == nil })
  }
}
