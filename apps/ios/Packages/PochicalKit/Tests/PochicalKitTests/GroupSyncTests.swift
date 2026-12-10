import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData
import Synchronization
import Testing

@testable import PochicalKit

private func change(_ cursor: UInt64, _ fill: (inout Pochical_V1_Change) -> Void)
  -> Pochical_V1_Change
{
  var change = Pochical_V1_Change()
  change.cursor = cursor
  fill(&change)
  return change
}

@Test func aGroupsMembersAndTheirShiftsComeFromItsSocket() throws {
  let database = try appDatabase()
  try database.write { db in
    var night = Pochical_V1_Pattern()
    night.name = "夜勤"
    night.emoji = "🌙"
    var order = Pochical_V1_RepeatOrder()
    order.start = "2026-10-01"
    order.sequence = ["night"]
    try GroupSync.take(
      [
        change(1) {
          $0.member.userID = "u1"
          $0.member.displayName = "さくら"
          $0.member.joinedAtMs = 1
        },
        change(2) {
          $0.memberPattern.userID = "u1"
          $0.memberPattern.pattern.id = "night"
          $0.memberPattern.pattern.pattern = night
        },
        change(3) {
          $0.memberRepeatOrders.userID = "u1"
          $0.memberRepeatOrders.orders.orders = [order]
        },
        change(4) {
          $0.memberDay.userID = "u1"
          $0.memberDay.day.date = "2026-10-03"
          $0.memberDay.day.field = .pattern
          $0.memberDay.day.value = Days.noShift
        },
        // A memo pushed to a group is never kept.
        change(5) {
          $0.memberDay.userID = "u1"
          $0.memberDay.day.date = "2026-10-02"
          $0.memberDay.day.field = .note
          $0.memberDay.day.value = "ひみつ"
        },
      ], of: "g1", in: db)
    #expect(try GroupSync.cursor(of: "g1", in: db) == 5)

    let october = (Day(year: 2026, month: 10, day: 1), Day(year: 2026, month: 10, day: 31))
    let members = try GroupSync.members(of: "g1", from: october.0, through: october.1, in: db)
    #expect(members.map(\.name) == ["さくら"])
    let shown = try #require(members.first).calendars[0].shown(
      from: Day(year: 2026, month: 10, day: 1), through: Day(year: 2026, month: 10, day: 3))
    // The order fills the days; the day cleared on purpose stays empty.
    #expect(shown[Day(year: 2026, month: 10, day: 1)]?.shift == "night")
    #expect(shown[Day(year: 2026, month: 10, day: 3)] == nil)

    // A Reset keeps what is held until everything comes again in its place.
    try GroupSync.reset("g1", in: db)
    #expect(try GroupSync.cursor(of: "g1", in: db) == 0)
    #expect(try GroupSync.members(of: "g1", from: october.0, through: october.1, in: db) == members)
    try GroupSync.take(
      [change(3) { $0.member.userID = "u2"; $0.member.displayName = "まい" }], of: "g1", in: db)
    #expect(
      try GroupSync.members(of: "g1", from: october.0, through: october.1, in: db).map(\.name)
        == ["まい"])
    #expect(try MemberDayRow.fetchCount(db) == 0)
  }
}

@Test func oneWhoLeftGoesWithTheirShifts() throws {
  let database = try appDatabase()
  try database.write { db in
    try GroupSync.take(
      [
        change(1) {
          $0.member.userID = "u1"
          $0.member.displayName = "さくら"
        },
        change(2) {
          $0.memberDay.userID = "u1"
          $0.memberDay.day.date = "2026-10-03"
          $0.memberDay.day.field = .pattern
          $0.memberDay.day.value = "night"
        },
        change(3) {
          $0.member.userID = "u1"
          $0.member.left = true
        },
      ], of: "g1", in: db)
    let october = (Day(year: 2026, month: 10, day: 1), Day(year: 2026, month: 10, day: 31))
    #expect(try GroupSync.members(of: "g1", from: october.0, through: october.1, in: db).isEmpty)
    #expect(try MemberDayRow.fetchCount(db) == 0)
  }
}

@Test func aGroupLeftGoesWithWhatTheDeviceHeldOfIt() throws {
  let database = try appDatabase()
  try database.write { db in
    try GroupSync.take(
      [change(1) { $0.member.userID = "u1"; $0.member.displayName = "さくら" }], of: "g1", in: db)
    try Sync.take(
      [
        change(4) { $0.membership.groupID = "g1"; $0.membership.name = "いとこ会" },
        change(5) { $0.membership.groupID = "g1"; $0.membership.left = true },
      ], in: db)
    #expect(try GroupRow.fetchCount(db) == 0)
    #expect(try GroupMemberRow.fetchCount(db) == 0)
    #expect(try GroupSync.cursor(of: "g1", in: db) == 0)
  }
}

@Test func onlyAGroupTheDeviceHeldGoesWhenTheUserLeftIt() throws {
  let database = try appDatabase()
  try database.write { db in
    let joined = change(1) { $0.membership.groupID = "g1"; $0.membership.name = "いとこ会" }
    let left = [
      change(2) { $0.membership.groupID = "g1"; $0.membership.left = true },
      // One left long ago, which the device never held: every such group
      // comes again whenever the device takes everything again.
      change(3) { $0.membership.groupID = "g0"; $0.membership.left = true },
    ]
    try #expect(Sync.take([joined], in: db) == [])
    try #expect(Sync.take(left, in: db) == ["g1"])
    // Taken again, as after the app's sync schema is raised: nothing goes.
    try #expect(Sync.take(left, in: db) == [])
  }
}

@Test func aGroupHeldBeforeAResetGoesWhenItsCatchUpSaysItWasLeft() throws {
  let database = try appDatabase()
  try database.write { db in
    try Sync.take(
      [change(1) { $0.membership.groupID = "g1"; $0.membership.name = "いとこ会" }], in: db)
    let held = try Groups.held(in: db)
    try Sync.reset(in: db)
    let left = [
      change(2) { $0.membership.groupID = "g1"; $0.membership.left = true },
      change(3) { $0.membership.groupID = "g0"; $0.membership.left = true },
    ]
    try #expect(Sync.take(left, heldBeforeReset: held, in: db) == ["g1"])
  }
}

@Test func aGroupThatWentIsToldOnceAndItsPhotosGo() throws {
  let gone = "left-\(UUID().uuidString)"
  try Data([1, 2, 3]).write(to: ChatPhotos.pending("p1", in: .group(gone)))
  let told = Mutex<[String]>([])
  let watching = NotificationCenter.default.addObserver(
    forName: groupLeft, object: nil, queue: nil
  ) { note in
    guard let groupID = note.userInfo?["groupID"] as? String, groupID == gone else { return }
    told.withLock { $0.append(groupID) }
  }
  defer { NotificationCenter.default.removeObserver(watching) }

  Groups.tellLeft([gone])

  #expect(told.withLock { $0 } == [gone])
  #expect(ChatPhotos.heldFile("p1", in: .group(gone)) == nil)
}

@Test func aGroupAResetsCatchUpDoesNotMentionGoesAsOneLeft() throws {
  let database = try appDatabase()
  try database.write { db in
    try Sync.take(
      [
        change(1) { $0.membership.groupID = "g1"; $0.membership.name = "いとこ会" },
        change(2) { $0.membership.groupID = "g2"; $0.membership.name = "仕事" },
        change(3) { $0.membership.groupID = "g3"; $0.membership.name = "趣味" },
      ], in: db)
    try GroupSync.take(
      [change(1) { $0.member.userID = "u1"; $0.member.displayName = "さくら" }], of: "g1", in: db)

    // The Reset empties the list; its catch-up brings g2 again, says g3
    // was left, which goes with that change, and never mentions g1, which
    // the DO restored from an older copy does not know.
    let held = try Groups.held(in: db)
    try Sync.reset(in: db)
    let changes = [
      change(4) { $0.membership.groupID = "g2"; $0.membership.name = "仕事" },
      change(5) { $0.membership.groupID = "g3"; $0.membership.left = true },
    ]
    try Sync.take(changes, in: db)

    #expect(try Groups.gone(since: held.subtracting(Groups.left(in: changes)), in: db) == ["g1"])
    #expect(try GroupMemberRow.fetchCount(db) == 0)
    #expect(try GroupRow.fetchAll(db).map(\.id) == ["g2"])
  }
}

@Test func aMemberSaysWhetherTheirNameAndPhotoAreTheGroupsOwn() throws {
  let database = try appDatabase()
  try database.write { db in
    try GroupSync.take(
      [
        change(1) {
          $0.member.userID = "u1"
          $0.member.displayName = "さくら"
        },
        change(2) {
          $0.member.userID = "u2"
          $0.member.displayName = "ゆうちゃん"
          $0.member.ownName = true
          $0.member.photoID = "p2"
          $0.member.ownPhoto = true
        },
      ], of: "g1", in: db)
    let day = Day("2026-10-01")!
    let members = try GroupSync.members(of: "g1", from: day, through: day, in: db)
    #expect(members.map(\.ownName) == [false, true])
    #expect(members.map(\.photoID) == ["", "p2"])
    #expect(members.map(\.ownPhoto) == [false, true])
  }
}

@Test func membersAreDrawnInTheShapeTheyChose() throws {
  let database = try appDatabase()
  try database.write { db in
    let joined = change(1) {
      $0.member.userID = "u1"
      $0.member.displayName = "さくら"
    }
    let emoji = change(2) {
      $0.member.userID = "u2"
      $0.member.displayName = "あや"
      $0.member.markLook.style = "emoji"
      $0.member.markLook.fill = false
    }
    try GroupSync.take([joined, emoji], of: "g", in: db)
    let members = try GroupSync.members(of: "g", from: .today, through: .today, in: db)
    // Before theirs is known, the app's default, theirs until they change it.
    #expect(members.map(\.markLook) == [Look().markLook, MarkLook(style: .emoji, fill: false)])
  }
}

struct MarkLookVectors: Decodable, Sendable {
  struct Shape: Decodable, Sendable {
    let style: String
    let fill: Bool
  }

  struct Case: VectorCase {
    let name: String
    let look: Shape?
    let said: Shape?
    let expected: Shape?
  }

  let markLookToSend: [Case]
}

/// The account's look as the key with .v2 holds it, a shape this app does
/// not know as a number it has no name for, or as an app before 1.7.0
/// wrote it under the key without.
private func lookRow(_ shape: MarkLookVectors.Shape, v1: Bool) throws -> PreferenceRow {
  let part = DeviceSettings.lookPart
  guard !v1 else {
    let message = Pochical_V1_LookPreference.with {
      $0.style = shape.style
      $0.fill = shape.fill
      $0.colored = true
    }
    return PreferenceRow(key: part.keyV1, value: try message.serializedData())
  }
  let message = Pochical_V1_LookPreferenceV2.with {
    $0.style = MarkStyle(rawValue: shape.style)?.message ?? .UNRECOGNIZED(99)
    $0.fill = shape.fill
  }
  return PreferenceRow(key: part.key, value: try message.serializedData())
}

@Test(arguments: try vectors("preferences", as: MarkLookVectors.self).markLookToSend, [false, true])
func theLookToSendToTheAccount(_ vector: MarkLookVectors.Case, v1: Bool) throws {
  let database = try appDatabase()
  let look = try vector.look.map { try lookRow($0, v1: v1) }
  try database.write { db in
    if let look {
      try PreferenceRow.insert { look }.execute(db)
    }
    if let said = vector.said {
      var profile = Pochical_V1_Profile()
      profile.markLook.style = said.style
      profile.markLook.fill = said.fill
      try Profile.take(profile, in: db)
    }
    #expect(
      try Profile.markLookToSend(in: db)
        == vector.expected.flatMap { MarkLook(style: $0.style, fill: $0.fill) })
  }
}
