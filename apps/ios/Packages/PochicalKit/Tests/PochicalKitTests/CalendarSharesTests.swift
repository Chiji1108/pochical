import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData
import Testing

@testable import PochicalKit

// Which of the person's calendars a group is shown, set and sent
// (spec/sync-protocol.md, Calendars), and a member's rows read from what
// the group holds of them (spec/shift-patterns.md, Calendars in a group).

private let shifts = KeptCalendar(id: "", Pochical_V1_Calendar())
private let plans = KeptCalendar(id: "oshi", .with { $0.name = "推し活"; $0.blanks = .none })

/// The shares waiting to be sent, the latest edit's.
private func sent(in db: Database) throws -> Pochical_V1_CalendarShares? {
  try Sync.frames(after: 0, in: db).0.flatMap(\.calendarEdits.edits).last?.shares
}

/// A group with nothing kept is shown the `""` calendar alone; showing it
/// another sends every one it is then shown, whole.
@Test func aGroupIsShownTheCalendarsChosen() throws {
  let database = try appDatabase()
  try database.write { db in
    var sharing = try CalendarSharingRequest().fetch(db)
    #expect(sharing.share(of: shifts, with: "g") == .shown(tellsChanges: true))
    #expect(sharing.share(of: plans, with: "g") == .hidden)

    try OwnValues.setShown(true, calendar: "oshi", to: "g", now: 1_000, in: db)
    sharing = try CalendarSharingRequest().fetch(db)
    #expect(sharing.share(of: shifts, with: "g") == .shown(tellsChanges: true))
    #expect(sharing.share(of: plans, with: "g") == .shown(tellsChanges: false))
    #expect(sharing.share(of: plans, with: "other") == .hidden)
    let shares = try #require(try sent(in: db))
    #expect(shares.groupID == "g")
    #expect(shares.calendars.map(\.calendarID) == ["", "oshi"])
    #expect(shares.calendars.allSatisfy { !$0.hasNotifyChanges })
    #expect(shares.hlc.physicalMs == 1_000)

    // Every one can be turned off: the group is shown none.
    try OwnValues.setShown(false, calendar: "", to: "g", now: 2_000, in: db)
    try OwnValues.setShown(false, calendar: "oshi", to: "g", now: 3_000, in: db)
    #expect(try sent(in: db)?.calendars == [])
    #expect(try CalendarSharingRequest().fetch(db).share(of: shifts, with: "g") == .hidden)
  }
}

/// An edit keeps what it does not change: the other calendars, whether
/// each one's changes are told, and what a later app put there. One that
/// changes nothing sends nothing.
@Test func whatAGroupIsShownKeepsWhatAnEditDoesNotChange() throws {
  let database = try appDatabase()
  try database.write { db in
    var change = Pochical_V1_Change()
    change.cursor = 1
    change.calendarShares = try .with {
      $0.groupID = "g"
      $0.calendars = [
        .with { $0.notifyChanges = false },
        // A field of a later app's.
        try Pochical_V1_CalendarShare(serializedBytes: Data([0x0A, 1, 0x61, 0x78, 1])),
      ]
    }
    try Sync.take([change], in: db)
    try OwnValues.setShown(true, calendar: "", to: "g", now: 1_000, in: db)
    try OwnValues.setTellsChanges(false, calendar: "", in: "g", now: 1_000, in: db)
    // Told only of one that is shown.
    try OwnValues.setTellsChanges(true, calendar: "oshi", in: "g", now: 1_000, in: db)
    #expect(try OutboxEdit.fetchCount(db) == 0)

    try OwnValues.setTellsChanges(true, calendar: "a", in: "g", now: 1_000, in: db)
    let shares = try #require(try sent(in: db))
    #expect(shares.calendars.map(\.calendarID) == ["", "a"])
    #expect(shares.calendars.map(\.notifyChanges) == [false, true])
    #expect(try shares.calendars[1].serializedData().contains(0x78))
  }
}

/// Shown again, a calendar's changes are told as a new one's are.
@Test func aCalendarShownAgainIsToldAsANewOne() throws {
  let database = try appDatabase()
  try database.write { db in
    try OwnValues.setTellsChanges(false, calendar: "", in: "g", now: 1_000, in: db)
    #expect(
      try CalendarSharingRequest().fetch(db).share(of: shifts, with: "g")
        == .shown(tellsChanges: false))
    try OwnValues.setShown(false, calendar: "", to: "g", now: 2_000, in: db)
    try OwnValues.setShown(true, calendar: "", to: "g", now: 3_000, in: db)
    #expect(
      try CalendarSharingRequest().fetch(db).share(of: shifts, with: "g")
        == .shown(tellsChanges: true))
  }
}

/// The server acknowledges a choice for a group the person has left and
/// keeps nothing of it: the group's goes back to the `""` calendar alone.
@Test func aChoiceTheServerDoesNotKeepGoesBack() throws {
  let database = try appDatabase()
  try database.write { db in
    try OwnValues.setShown(false, calendar: "", to: "g", now: 1_000, in: db)
    let opIDs = try OutboxEdit.fetchAll(db).map(\.opID)
    try OwnValues.acknowledge(opIDs, in: db)
    #expect(
      try CalendarSharingRequest().fetch(db).share(of: shifts, with: "g")
        == .shown(tellsChanges: true))
  }
}

/// Each calendar a member shows is a row with its own days, patterns and
/// blank days, their shifts first; one shown no more has none, and someone
/// who shows none is there with no row.
@Test func eachCalendarAMemberShowsIsARow() throws {
  let database = try appDatabase()
  let day = Day("2026-10-01")!
  func shows(_ ids: [String], at cursor: UInt64) -> Pochical_V1_Change {
    .with {
      $0.cursor = cursor
      $0.member.userID = "aya"
      $0.member.displayName = "さくら"
      $0.member.shownCalendars.ids = ids
    }
  }
  func calendar(_ id: String, name: String, blanks: Pochical_V1_Calendar.Blanks, shift: String)
    -> [Pochical_V1_Change]
  {
    [
      .with {
        $0.memberCalendar.userID = "aya"
        $0.memberCalendar.calendar.id = id
        $0.memberCalendar.calendar.calendar.name = name
        $0.memberCalendar.calendar.calendar.blanks = blanks
      },
      .with {
        $0.memberPattern.userID = "aya"
        $0.memberPattern.pattern.calendarID = id
        // Two calendars may each have a pattern of the same id.
        $0.memberPattern.pattern.id = "day"
        $0.memberPattern.pattern.pattern.name = shift
      },
      .with {
        $0.memberDay.userID = "aya"
        $0.memberDay.day.calendarID = id
        $0.memberDay.day.date = day.key
        $0.memberDay.day.field = .pattern
        $0.memberDay.day.value = "day"
      },
    ]
  }
  func rows(in db: Database) throws -> [String] {
    try GroupSync.members(of: "g", from: day, through: day, in: db).rows.map { row in
      let shift = row.calendar.shown(from: day, through: day)[day]?.shift
      let pattern = shift.flatMap { row.calendar.patternsByID[$0]?.name } ?? "-"
      return "\(row.spokenName)：\(pattern)"
    }
  }
  try database.write { db in
    try GroupSync.take(
      [shows(["oshi", "", "cafe"], at: 1)]
        + calendar("oshi", name: "推し活", blanks: .none, shift: "ライブ")
        + calendar("", name: "病院", blanks: .unspecified, shift: "日勤")
        + calendar("cafe", name: "", blanks: .off, shift: "早番"), of: "g", in: db)
    #expect(try rows(in: db) == ["さくら：日勤", "推し活、さくら：ライブ", "シフト、さくら：早番"])

    try GroupSync.take([shows(["oshi"], at: 20)], of: "g", in: db)
    #expect(try rows(in: db) == ["推し活、さくら：ライブ"])

    try GroupSync.take([shows([], at: 21)], of: "g", in: db)
    #expect(try rows(in: db) == [])
    #expect(try GroupSync.members(of: "g", from: day, through: day, in: db).map(\.name) == ["さくら"])
  }
}

/// A widget set to someone: their first row beside the person's, a day
/// together only when every calendar of shifts they show is off; someone
/// who shows nothing counts nothing and is waited on for nothing.
@Test func aWidgetBesideSomeoneReadsWhatTheyShow() {
  let today = Day.today
  let patterns = [
    Pattern(id: "off", name: "休み", emoji: "", symbol: "", icon: "", color: 0, countsAsOff: true),
    Pattern(id: "work", name: "日勤", emoji: "", symbol: "", icon: "", color: 0),
  ]
  let days = (0..<2).map { today.adding(days: $0) }
  let mine = OwnCalendar(
    days: days.map { day in
      var row = DayRow(date: day.key, calendarID: "")
      row.pattern = "off"
      return row
    },
    patterns: patterns.map {
      PatternRow(
        id: $0.id, name: $0.name, emoji: "", symbol: "", icon: "", color: 0, start: nil, end: nil,
        countsAsOff: $0.countsAsOff, nextDay: nil, calendarID: "")
    }, patternOrder: [], orders: [])
  func entry(_ calendars: [MemberCalendar]) -> WidgetEntry {
    mine.widgetEntry(
      of: "", at: .now, week: DeviceSettings.Week(),
      companion: WidgetCompanion(
        with: WidgetWith(kind: .person, name: "あや", groupID: "g"),
        people: [GroupMember(userID: "aya", name: "あや", calendars: calendars)],
        me: WidgetWith(kind: .person, name: "", groupID: "g")))
  }
  let two = entry([
    MemberCalendar(id: "", name: nil, patterns: patterns, days: [days[0]: "off", days[1]: "off"]),
    MemberCalendar(
      id: "cafe", name: "カフェ", patterns: patterns, days: [days[0]: "work", days[1]: "off"]),
  ])
  #expect(two.pair?.days[0].theirs?.pattern?.id == "off")
  #expect(two.pair?.days.prefix(2).map(\.together) == [false, true])
  #expect(!two.offs.today)
  #expect(two.offs.next?.inDays == 1)

  let none = entry([])
  #expect(none.pair?.days.allSatisfy { $0.theirs?.blank == .nothing && !$0.together } == true)
  #expect(!none.offs.today)
  #expect(none.offs.next == nil)
  #expect(none.offs.none == .apart)
}

/// 編集できる人 is of the calendar in the one group, its people as of their
/// joining, and goes as the group is shown the calendar no more.
@Test func aGroupsPeopleEditTheCalendarAsPicked() throws {
  let database = try appDatabase()
  let aya = GroupMemberRow(groupID: "g", userID: "aya", displayName: "あや", joinedAtMs: 10)
  let back = GroupMemberRow(groupID: "g", userID: "aya", displayName: "あや", joinedAtMs: 20)
  try database.write { db in
    let editors = { try CalendarSharingRequest().fetch(db).editors(of: "", in: "g") }
    #expect(try editors() == .noOne)
    try OwnValues.setEditors(.people([aya]), of: "", in: "g", now: 1_000, in: db)
    #expect(try editors().contains(aya))
    #expect(try !editors().contains(back))
    #expect(try sent(in: db)?.calendars.first?.editors.people.map(\.joinedAtMs) == [10])

    try OwnValues.setEditors(.everyone, of: "", in: "g", now: 2_000, in: db)
    #expect(try editors().isEveryone)
    #expect(try editors().contains(back))
    try OwnValues.setEditors(.people([]), of: "", in: "g", now: 3_000, in: db)
    #expect(try sent(in: db)?.calendars.first?.hasEditors == false)

    // Of a calendar the group is not shown there are none.
    try OwnValues.setEditors(.everyone, of: "oshi", in: "g", now: 4_000, in: db)
    #expect(try CalendarSharingRequest().fetch(db).editors(of: "oshi", in: "g") == .noOne)

    try OwnValues.setEditors(.everyone, of: "", in: "g", now: 5_000, in: db)
    try OwnValues.setShown(false, calendar: "", to: "g", now: 6_000, in: db)
    try OwnValues.setShown(true, calendar: "", to: "g", now: 7_000, in: db)
    #expect(try editors() == .noOne)
  }
}
