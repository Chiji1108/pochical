import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData
import Testing

@testable import PochicalKit

// A member's shifts changed, said in 全体チャット as their line
// (spec/chat.md, Shifts changed).

private func pattern(_ name: String) -> Pochical_V1_Pattern {
  var pattern = Pochical_V1_Pattern()
  pattern.name = name
  pattern.emoji = "⭐️"
  pattern.symbol = String(name.prefix(1))
  pattern.icon = "star"
  pattern.color = 3
  return pattern
}

private func shiftsLine(
  _ seq: UInt64, by author: String = "u1", _ days: [(String, String?, String?)]
) -> Pochical_V1_Change {
  var change = Pochical_V1_Change()
  change.cursor = seq
  change.chatLine.threadID = groupThread
  change.chatLine.seq = seq
  change.chatLine.authorID = author
  change.chatLine.opID = "op\(seq)"
  change.chatLine.sentAtMs = Int64(seq) * 1_000
  change.chatLine.content.shifts.calendarID = "oshi"
  change.chatLine.content.shifts.calendarName = "推し活"
  change.chatLine.content.shifts.days = days.map { date, before, after in
    var day = Pochical_V1_ShiftChangeDay()
    day.date = date
    if let before { day.before = pattern(before) }
    if let after { day.after = pattern(after) }
    return day
  }
  return change
}

private func day(_ key: String) -> Day { Day(key)! }

@Test func aLineOfShiftsChangedIsKeptWithItsPatternsAsTheyWere() throws {
  let database = try appDatabase()
  try database.write { db in
    try GroupSync.take(
      [shiftsLine(1, [("2026-09-26", "出勤", "休み"), ("2026-09-30", nil, "在宅")])], of: "g",
      in: db)
    let lines = try ShiftChangeLinesRequest(groupID: "g").fetch(db)
    #expect(lines.count == 1)
    guard case .shifts(let change) = lines[0].content else {
      Issue.record("not a line of shifts changed")
      return
    }
    #expect(change.calendarID == "oshi")
    #expect(change.calendarName == "推し活")
    let days = change.days
    #expect(days.map(\.day) == [day("2026-09-26"), day("2026-09-30")])
    #expect(days[0].before?.name == "出勤")
    #expect(days[0].after?.pattern.symbol == "休")
    #expect(days[0].after?.color == 3)
    #expect(days[1].before == nil)
    // Someone's message, which counts as unread and is reported as any.
    #expect(lines[0].writer(for: "me") == .others)
    #expect(LineContent.Kind.shifts.isMessage)
    // Kept as JSON and read back the same.
    let data = try JSONEncoder().encode(lines[0].content)
    #expect(try JSONDecoder().decode(LineContent.self, from: data) == lines[0].content)
  }
}

/// A line of shifts changed kept before it said its calendar is of the one
/// there was before calendars.
@Test func aLineOfShiftsChangedKeptBeforeItsCalendarIsMigrated() throws {
  let database = try DatabaseQueue()
  try migrator.migrate(database, upTo: "Keep each calendar a group is shown with its settings")
  let days = [ShiftChangeDay(day: day("2026-09-26"), before: LinePattern(name: "出勤"))]
  try database.write { db in
    let kept = String(decoding: try JSONEncoder().encode(days), as: UTF8.self)
    for (seq, content) in [(1, #"{"kind":"shifts","shifts":\#(kept)}"#), (2, #"{"kind":"unsent"}"#)] {
      try #sql(
        """
        INSERT INTO "chatLines" ("groupID", "threadID", "seq", "authorID", "sentAtMs", "opID", "content")
        VALUES ('g', \(bind: groupThread), \(bind: seq), 'u1', 0, \(bind: "op\(seq)"), \(bind: content))
        """
      )
      .execute(db)
    }
  }
  try migrator.migrate(database)
  let lines = try database.read { db in try ChatLineRow.order(by: \.seq).fetchAll(db) }
  #expect(
    lines.map(\.content)
      == [.shifts(ShiftChange(calendarID: "", calendarName: "", days: days)), .unsent])
}

struct ShiftChangeVectors: Decodable, Sendable {
  struct Said: VectorCase {
    struct Day: Decodable, Sendable {
      let date: String
      let before: String?
      let after: String?
    }

    let name: String
    let calendar: String?
    let days: [Day]
    let args: [String]
    let what: String
    let lines: [String]
  }

  struct Line: Decodable, Sendable {
    let seq: Int64
    let author: String
    let calendar: String
    let sentAtMs: Int64
    let days: [Said.Day]
  }

  struct Changed: Decodable, Sendable, Equatable {
    let sentAtMs: Int64
    let before: String?
  }

  struct DayChangedCase: VectorCase {
    let name: String
    let member: String
    let calendar: String
    let date: String
    let expected: Changed?
  }

  struct DayChanged: Decodable, Sendable {
    let lines: [Line]
    let cases: [DayChangedCase]
  }

  struct Step: Decodable, Sendable {
    let `do`: String
    let before: Int64?
    let first: Int64?
    let atStart: Bool?
    let asks: Int64?
  }

  struct Pages: VectorCase {
    let name: String
    let steps: [Step]
  }

  let said: [Said]
  let dayChanged: DayChanged
  let pages: [Pages]
}

private func changeDays(_ days: [ShiftChangeVectors.Said.Day]) -> [ShiftChangeDay] {
  days.map {
    ShiftChangeDay(
      day: day($0.date), before: $0.before.map { LinePattern(name: $0) },
      after: $0.after.map { LinePattern(name: $0) })
  }
}

private let shiftChangeVectors = try! vectors("shift-changes", as: ShiftChangeVectors.self)

@Test(arguments: shiftChangeVectors.dayChanged.cases)
func aDaysSheetSaysWhenItLastChangedAsTheVectorsSay(_ vector: ShiftChangeVectors.DayChangedCase) {
  let lines = shiftChangeVectors.dayChanged.lines.map {
    ChatLineRow(
      groupID: "g", threadID: groupThread, seq: $0.seq, authorID: $0.author,
      sentAtMs: $0.sentAtMs, opID: "op-\($0.seq)", content: .shifts(
        ShiftChange(calendarID: $0.calendar, calendarName: "", days: changeDays($0.days))))
  }
  let row = MemberRow.ID(userID: vector.member, calendarID: vector.calendar)
  let latest = latestChange(of: row, on: day(vector.date), in: lines)
  #expect(
    latest.map { ShiftChangeVectors.Changed(sentAtMs: $0.sentAtMs, before: $0.change.before?.name) }
      == vector.expected)
}

@Test(arguments: shiftChangeVectors.said)
func aLineOfShiftsChangedSaysWhatTheVectorsSay(_ vector: ShiftChangeVectors.Said) throws {
  let ofLine = ShiftChangeWords(
    ShiftChange(
      calendarID: "", calendarName: vector.calendar ?? "", days: changeDays(vector.days)),
    me: nil, nameOf: { $0 })
  #expect(ofLine.what == vector.what)
  #expect(ofLine.lines == vector.lines)
  // As its notification says it, from the server's arguments.
  let pushed = try #require(ShiftChangeWords(pushed: vector.args, calendar: vector.calendar, owner: nil))
  #expect(pushed == ofLine)
}

@Test func aLineOfShiftsChangedSaysItsWriterAndHowManyDaysItFilled() {
  let changed = ShiftChangeWords(
    ShiftChange(
      calendarID: "", calendarName: "",
      days: [
        ShiftChangeDay(
          day: day("2026-09-26"), before: LinePattern(name: "出勤"), after: LinePattern(name: "休み"))
      ]), me: nil, nameOf: { $0 })
  #expect(changed.body(by: "ゆうき") == "ゆうきがシフトを変更しました\n9月26日(土) 出勤→休み")
  #expect(
    ShiftChangeParts(
      ["2026-09-29", "2026-10-01"].map {
        ShiftChangeDay(day: day($0), after: LinePattern(name: "出勤"))
      }
    ).rest == 2)
}

@Test func aNotificationOfShiftsChangedIsWordedFromTheServersArguments() {
  let strings = [
    "CHAT_GROUP_SHIFTS": "%@がシフトを変更しました", "CHAT_SHIFTS": "シフトを変更しました",
  ]
  let words = { (key: String, args: [String], calendar: String?) in
    PushWords(key: key, args: args, calendar: calendar).words(
      known: { strings[$0] != nil }, format: { strings[$0] ?? $0 }, in: .current, today: .today)
  }
  #expect(
    words(
      "CHAT_GROUP_SHIFTS",
      ["さくら", "2099-01-20", "日勤", "夜勤", "2099-02-03", "日勤", "", "1"], nil)
      == "さくらがシフトを変更しました\n1月20日(火) 日勤→夜勤\n2月3日(火) 日勤→未入力\nほか1日")
  #expect(
    words("CHAT_GROUP_SHIFTS", ["さくら", "2026-09", "2026-10"], nil)
      == "さくらが9月・10月のシフトを入力しました")
  #expect(
    words("CHAT_GROUP_SHIFTS", ["さくら", "2099-01-20", "ライブ", "", "0"], "推し活")
      == "さくらが「推し活」を変更しました\n1月20日(火) ライブ→未入力")
  // A group's line worded alone, its writer shown beside it.
  #expect(words("CHAT_SHIFTS", ["2026-09-26", "出勤", "休み", "0"], nil) == "シフトを変更しました\n9月26日(土) 出勤→休み")
  #expect(!PushWords(key: "CHAT_GROUP_SHIFTS", args: ["さくら", "2026-09"]).saysItsFormat {
    strings[$0] != nil
  })
  // Arguments it cannot read say what its format says.
  #expect(words("CHAT_GROUP_SHIFTS", ["さくら", "?"], nil) == "さくらがシフトを変更しました")
}

@Test func aChatTurnedOffCountsShiftsChangedWhileTheyAlwaysNotify() throws {
  let lines: [LineContent] = [
    .words(.init(text: "明日ひま？")), .shifts(ShiftChange(calendarID: "", calendarName: "", days: [])),
    .words(.init(text: "<@me> 来れる？")),
  ]
  var notifications = ChatNotificationState()
  #expect(notifyingUnread(lines, muted: false, notifications: notifications, me: "me") == 3)
  #expect(notifyingUnread(lines, muted: true, notifications: notifications, me: "me") == 2)
  notifications.shiftsWhenMuted = false
  #expect(notifyingUnread(lines, muted: true, notifications: notifications, me: "me") == 1)
  notifications.mentionsWhenMuted = false
  #expect(notifyingUnread(lines, muted: true, notifications: notifications, me: "me") == 0)
  #expect(notifications.mutedNote == nil)
  notifications.shiftsWhenMuted = true
  #expect(notifications.mutedNote == "オフにしても、シフトの変更は通知されます。")
  notifications.mentionsWhenMuted = true
  #expect(notifications.mutedNote == "オフにしても、自分へのメンションとシフトの変更は通知されます。")

  // As the group counts them, in a chat turned off.
  let database = try appDatabase()
  try database.write { db in
    var mute = Pochical_V1_Change()
    mute.chatMute.groupID = "g"
    mute.chatMute.threadID = groupThread
    mute.chatMute.muted = true
    var count = Pochical_V1_Change()
    count.cursor = 2
    count.unreadCount.groupID = "g"
    count.unreadCount.threadID = groupThread
    count.unreadCount.count = 5
    count.unreadCount.mentions = 1
    count.unreadCount.shifts = 2
    try Sync.take([mute, count], in: db)
    #expect(try Chats.unreadByGroup(me: "me", db: db) == ["g": 3])
    var settings = Pochical_V1_Change()
    settings.chatNotifications.mentionsWhenMuted = true
    settings.chatNotifications.shiftsWhenMuted = false
    try Sync.take([settings], in: db)
    #expect(try !ChatNotifications.state(in: db).shiftsWhenMuted)
    #expect(try Chats.unreadByGroup(me: "me", db: db) == ["g": 1])
    // Unset is on, as an app that does not know it sends.
    settings.chatNotifications.clearShiftsWhenMuted()
    try Sync.take([settings], in: db)
    #expect(try ChatNotifications.state(in: db).shiftsWhenMuted)
  }
}

@Test func aFinishOfEnteringGoesAfterTheDaysInAFrameOfItsOwn() throws {
  let database = try calendarWithAnOrder()
  try database.write { db in
    #expect(try OwnValues.enter("night", on: day("2026-10-05"), of: "", now: 1_000, in: db))
    // The same again changes nothing.
    #expect(try !OwnValues.enter("night", on: day("2026-10-05"), of: "", now: 2_000, in: db))
    try OwnValues.finishEntering(today: day("2026-10-04"), of: "", in: db)
    let (frames, last) = try Sync.frames(after: 0, in: db)
    #expect(frames.count == 2)
    #expect(frames[0].dayEdits.edits.count == 2)
    #expect(frames[1].entryFinished.finished.today == "2026-10-04")
    // Acknowledged, it is gone, and shows nothing.
    try OwnValues.acknowledge([frames[1].entryFinished.opID], in: db)
    #expect(try Sync.frames(after: 0, in: db).frames.count == 1)
    #expect(try Sync.lastWaiting(in: db) != last)
    // The user's own devices hear of it back and keep nothing of it.
    let kept = try ServerValue.fetchCount(db)
    var back = Pochical_V1_Change()
    back.cursor = 9
    back.entryFinished.today = "2026-10-04"
    try Sync.take([back], in: db)
    #expect(try ServerValue.fetchCount(db) == kept)
  }
}

@Test(arguments: shiftChangeVectors.pages)
func shiftChangesPageBackAsTheVectorsSay(_ vector: ShiftChangeVectors.Pages) {
  var paging = ShiftChangesPaging()
  for (index, step) in vector.steps.enumerated() {
    switch step.do {
    case "opened": break
    case "seen": paging.inSight = true
    case "gone": paging.inSight = false
    case "page":
      paging.take(
        ShiftChangesPage(before: step.before ?? 0, first: step.first, atStart: step.atStart ?? false))
    case "dropped": paging.dropped()
    case "unasked": paging.unasked(step.before ?? 0)
    default: Issue.record("an unknown step \(step.do)")
    }
    #expect(paging.ask() == step.asks, "step \(index): \(step.do)")
  }
}

@Test func aPageOfShiftsChangedIsKeptWithTheChatsLines() throws {
  let database = try appDatabase()
  try database.write { db in
    try GroupSync.take([shiftsLine(90, [("2026-09-26", "出勤", "休み")])], of: "g", in: db)
    var page = Pochical_V1_ChatShifts()
    page.lines = [shiftsLine(3, [("2026-08-01", nil, "出勤")]).chatLine]
    page.atStart = true
    try Chats.take(page, of: "g", in: db)
    #expect(try ShiftChangeLinesRequest(groupID: "g").fetch(db).map(\.seq) == [90, 3])
    #expect(ShiftChangesPage(page) == ShiftChangesPage(before: 0, first: 3, atStart: true))
  }
}

/// A line by an editor of someone else's calendar says whose shifts they
/// are, to its owner as theirs, in the chat and its notification alike,
/// but a calendar of its own name by it; its days are of the owner's row.
@Test func aLineByAnEditorSaysWhoseShiftsTheyAre() throws {
  let changed = [
    ShiftChangeDay(
      day: day("2026-09-26"), before: LinePattern(name: "出勤"), after: LinePattern(name: "休み"))
  ]
  let filled = [ShiftChangeDay(day: day("2026-09-26"), after: LinePattern(name: "出勤"))]
  let said = { (days: [ShiftChangeDay], calendar: String, me: String) in
    let change = ShiftChange(calendarID: "", calendarName: calendar, days: days, ownerID: "aya")
    let words = ShiftChangeWords(change, me: me) { _ in "あや" }
    let args = days[0].before == nil ? ["2026-09"] : ["2026-09-26", "出勤", "休み", "0"]
    let pushed = ShiftChangeWords(
      pushed: args, calendar: calendar, owner: shiftsOwner("aya", name: "あや", me: me))
    #expect(pushed == words)
    return words.what
  }
  #expect(said(changed, "", "mai") == "あやさんのシフトを変更しました")
  #expect(said(changed, "", "aya") == "あなたのシフトを変更しました")
  #expect(said(filled, "", "mai") == "あやさんの9月のシフトを入力しました")
  #expect(said(filled, "", "aya") == "あなたの9月のシフトを入力しました")
  #expect(said(changed, "推し活", "aya") == "「推し活」を変更しました")
  #expect(said(filled, "推し活", "mai") == "「推し活」に9月分を入力しました")
  #expect(
    PushWords(
      key: "CHAT_GROUP_SHIFTS", args: ["さくら", "2026-09-26", "出勤", "休み", "0"], owner: "あなた"
    ).shifts == "さくらがあなたのシフトを変更しました\n9月26日(土) 出勤→休み")

  let line = ChatLineRow(
    groupID: "g", threadID: groupThread, seq: 1, authorID: "mai", sentAtMs: 1, opID: "op",
    content: .shifts(
      ShiftChange(calendarID: "", calendarName: "", days: changed, ownerID: "aya")))
  let latest = { (user: String) in
    latestChange(
      of: MemberRow.ID(userID: user, calendarID: ""), on: day("2026-09-26"), in: [line])
  }
  #expect(latest("aya") != nil)
  #expect(latest("mai") == nil)
}

/// A line kept before lines had an owner reads as its writer's own.
@Test func aLineKeptBeforeEditorsIsItsWritersOwn() throws {
  let kept = Data(#"{"calendarID":"","calendarName":"","days":[]}"#.utf8)
  #expect(try JSONDecoder().decode(ShiftChange.self, from: kept).ownerID == nil)
}
