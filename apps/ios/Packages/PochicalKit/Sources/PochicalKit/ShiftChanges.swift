import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData

// A member's shifts changed, said in 全体チャット as a line of theirs once
// they finish entering (spec/chat.md, Shifts changed): what the line holds,
// how it is worded wherever it is said, and the device's finish that the
// group writes it on.

/// What a line of shifts changed holds: the days changed, in date order,
/// and the calendar they are of, the writer's own or one they edit.
public struct ShiftChange: Hashable, Sendable, Codable {
  /// Its owner's id for it.
  public var calendarID: String
  /// What the group's tables called the calendar when the line was
  /// written, empty where they say it as its owner's shifts
  /// (spec/shift-patterns.md, Calendars in a group).
  public var calendarName: String
  public var days: [ShiftChangeDay]
  /// The calendar's owner, when an editor of it wrote the line; none for
  /// the writer's own.
  public var ownerID: String?

  public init(
    calendarID: String, calendarName: String, days: [ShiftChangeDay], ownerID: String? = nil
  ) {
    self.calendarID = calendarID
    self.calendarName = calendarName
    self.days = days
    self.ownerID = ownerID
  }

  init(_ wire: Pochical_V1_ChatShiftChange) {
    self.init(
      calendarID: wire.calendarID, calendarName: wire.calendarName,
      days: wire.days.compactMap(ShiftChangeDay.init),
      ownerID: wire.ownerID.isEmpty ? nil : wire.ownerID)
  }

  /// The row of the group's tables the days are of, on a line by `writer`.
  public func row(by writer: String) -> MemberRow.ID {
    MemberRow.ID(userID: ownerID ?? writer, calendarID: calendarID)
  }
}

/// Whose shifts an editor changed, in a line's words to `me`: あなた for
/// their own, else さくらさん.
public func shiftsOwner(_ ownerID: String, name: String, me: String?) -> String {
  ownerID == me ? "あなた" : "\(name)さん"
}

/// One day of a line of shifts changed: its pattern before and after, as
/// the writer's patterns were when it was written; none for a day not
/// entered.
public struct ShiftChangeDay: Hashable, Sendable, Codable {
  public var day: Day
  public var before: LinePattern?
  public var after: LinePattern?

  public init(day: Day, before: LinePattern? = nil, after: LinePattern? = nil) {
    self.day = day
    self.before = before
    self.after = after
  }

  /// The day as the wire carries it; none for a date it cannot read.
  init?(_ wire: Pochical_V1_ShiftChangeDay) {
    guard let day = Day(wire.date) else { return nil }
    self.init(
      day: day, before: wire.hasBefore ? LinePattern(wire.before) : nil,
      after: wire.hasAfter ? LinePattern(wire.after) : nil)
  }
}

/// A pattern as a line keeps it, its name and marks as they were when the
/// line was written, so a pattern renamed or deleted since leaves the line
/// as it was said.
public struct LinePattern: Hashable, Sendable, Codable {
  public var name: String
  public var emoji: String
  public var symbol: String
  public var icon: String
  public var color: Int
  public var countsAsOff: Bool

  public init(
    name: String, emoji: String = "", symbol: String = "", icon: String = "", color: Int = 0,
    countsAsOff: Bool = false
  ) {
    self.name = name
    self.emoji = emoji
    self.symbol = symbol
    self.icon = icon
    self.color = color
    self.countsAsOff = countsAsOff
  }

  init(_ wire: Pochical_V1_Pattern) {
    self.init(
      name: wire.name, emoji: wire.emoji, symbol: wire.symbol, icon: wire.icon,
      color: Int(wire.color), countsAsOff: wire.countsAsOff)
  }

  /// The pattern its mark is drawn from, of no one's list.
  public var pattern: Pattern {
    Pattern(
      id: "", name: name, emoji: emoji, symbol: symbol, icon: icon, color: color,
      countsAsOff: countsAsOff)
  }
}

/// What a line of shifts changed says in words: what was done, without
/// who, and a line for each day it names (spec/chat.md, Shifts changed).
/// The same for its card, the list of シフトの変更 and its notification.
public struct ShiftChangeWords: Hashable, Sendable {
  /// シフトを変更しました, or {months}のシフトを入力しました when no day
  /// had a shift before; 「推し活」を変更しました and
  /// 「推し活」に{months}分を入力しました of a calendar of its own name;
  /// さくらさんのシフト, or あなたのシフト, of someone else's with none.
  public var what: String
  /// What is said of the calendar: its name in its brackets, or whose
  /// shifts they are, さくらさんのシフト; empty for its writer's.
  public var calendar: String
  /// 9月26日(土) 出勤→休み, a day changed each, up to `shiftChangeLines`,
  /// then ほか{n}日 for the rest; none when no day had a shift before.
  public var lines: [String]

  /// The days in date order, the changed ones named, as said to `me`,
  /// its owner by their name.
  public init(_ change: ShiftChange, me: String?, nameOf: (String) -> String) {
    let owner = change.ownerID.map { shiftsOwner($0, name: nameOf($0), me: me) }
    let parts = ShiftChangeParts(change.days)
    if parts.named.isEmpty {
      self.init(entered: parts.months, of: change.calendarName, owner: owner)
    } else {
      let changed: [(day: Day, before: String?, after: String?)] = parts.named.map { change in
        (day: change.day, before: change.before?.name, after: change.after?.name)
      }
      self.init(changed: changed, rest: parts.rest, of: change.calendarName, owner: owner)
    }
  }

  /// Days only filled, in `months`.
  private init(entered months: String, of name: String, owner: String?) {
    calendar = Self.said(of: name, owner: owner)
    what =
      name.isEmpty
      ? "\(owner.map { "\($0)の" } ?? "")\(months)のシフトを入力しました"
      : "\(calendar)に\(months)分を入力しました"
    lines = []
  }

  /// Days changed, each with its shift's name before and after, and how
  /// many more days the line has.
  private init(
    changed: [(day: Day, before: String?, after: String?)], rest: Int, of name: String,
    owner: String?
  ) {
    calendar = Self.said(of: name, owner: owner)
    what = "\(calendar.isEmpty ? "シフト" : calendar)を変更しました"
    lines = changed.map { change -> String in
      let before: String = change.before ?? notEntered
      let after: String = change.after ?? notEntered
      return "\(change.day.fullText) \(before)→\(after)"
    }
    if rest > 0 { lines.append("ほか\(rest)日") }
  }

  /// `calendar`, of one named `name`, its `owner` as they are called when
  /// not the writer.
  private static func said(of name: String, owner: String?) -> String {
    name.isEmpty ? owner.map { "\($0)のシフト" } ?? "" : "「\(name)」"
  }

  /// What it says as a notification's body, after its writer's name: what
  /// was done, and its lines under it.
  public func body(by writer: String?) -> String {
    ([writer.map { "\($0)が\(what)" } ?? what] + lines).joined(separator: "\n")
  }

  /// The words of a notification's arguments after its writer's name, as
  /// the server sends them (spec/sync-protocol.md, Push): the months
  /// filled, "YYYY-MM" each, when no day had a shift; else each day it
  /// names as its date, "YYYY-MM-DD", and the names of its shift before
  /// and after ("" for none), then how many more days the line has. None
  /// for arguments of another layout. `name` is the calendar's, sent beside
  /// them for one of its own name, and `owner` what its owner is called
  /// (`shiftsOwner`), for a line by an editor of it.
  ///
  /// The layout is the server's (`apps/server`, CHAT_GROUP_SHIFTS) and the
  /// two must say the same.
  public init?(pushed args: some Collection<String>, calendar: String?, owner: String?) {
    let args = Array(args)
    let name = calendar ?? ""
    if !args.isEmpty, args.allSatisfy({ $0.count == 7 }) {
      let months = args.compactMap { Day("\($0)-01")?.monthText }
      guard months.count == args.count else { return nil }
      self.init(entered: months.joined(separator: "・"), of: name, owner: owner)
      return
    }
    guard args.count >= 4, (args.count - 1) % 3 == 0, let rest = Int(args[args.count - 1])
    else { return nil }
    var named: [(day: Day, before: String?, after: String?)] = []
    for at in stride(from: 0, to: args.count - 1, by: 3) {
      guard let day = Day(args[at]) else { return nil }
      let before: String? = args[at + 1].isEmpty ? nil : args[at + 1]
      let after: String? = args[at + 2].isEmpty ? nil : args[at + 2]
      named.append((day: day, before: before, after: after))
    }
    self.init(changed: named, rest: rest, of: name, owner: owner)
  }
}

/// What a day emptied, or one not entered before, is named.
private let notEntered = "未入力"

/// A line of shifts changed taken apart as its card shows it: the days
/// that had a shift before, the first `shiftChangeLines` of them each a
/// row, and how many more days it has, filled ones among them.
public struct ShiftChangeParts: Hashable, Sendable {
  /// The days named a row each.
  public var named: [ShiftChangeDay]
  /// The rest: ほか{n}日 under the rows, or {n}日分 with none.
  public var rest: Int
  /// The months its days are in, 9月・10月, for a line only filling days.
  public var months: String

  public init(_ days: [ShiftChangeDay]) {
    let sorted = days.sorted { $0.day < $1.day }
    named = Array(sorted.filter { $0.before != nil }.prefix(shiftChangeLines))
    rest = sorted.count - named.count
    var months: [String] = []
    for day in sorted where !months.contains(day.day.monthText) {
      months.append(day.day.monthText)
    }
    self.months = months.joined(separator: "・")
  }
}

/// The latest line of shifts changed of `row`'s calendar that names `day`:
/// when it was written and the day as it changed then, for a day's sheet in the
/// shift table (spec/chat.md, Shifts changed; spec/vectors/shift-changes.json,
/// dayChanged). `lines` are 全体チャット's, in any order.
public func latestChange(
  of row: MemberRow.ID, on day: Day, in lines: [ChatLineRow]
) -> (sentAtMs: Int64, change: ShiftChangeDay)? {
  var latest: (seq: Int64, sentAtMs: Int64, change: ShiftChangeDay)?
  for line in lines where line.seq > latest?.seq ?? .min {
    guard case .shifts(let shifts) = line.content, shifts.row(by: line.authorID) == row,
      let change = shifts.days.first(where: { $0.day == day })
    else { continue }
    latest = (seq: line.seq, sentAtMs: line.sentAtMs, change: change)
  }
  return latest.map { (sentAtMs: $0.sentAtMs, change: $0.change) }
}

/// A group's lines of shifts changed in 全体チャット that the device holds,
/// the latest first: シフトの変更's list, with those its pages brought, and
/// what a day's sheet says of when a member's day changed.
public struct ShiftChangeLinesRequest: FetchKeyRequest, Hashable {
  public let groupID: String

  public init(groupID: String) {
    self.groupID = groupID
  }

  public func fetch(_ db: Database) throws -> [ChatLineRow] {
    try ChatLineRow
      .where { $0.groupID.eq(groupID) }
      .where { $0.threadID.eq(groupThread) }
      .where { $0.kind.eq(LineContent.Kind.shifts) }
      .order { $0.seq.desc() }
    .fetchAll(db)
  }
}

/// A page of 全体チャット's lines of shifts changed, answering a
/// `ChatShiftsRequest`, once its lines are in the database: the line it was
/// asked before, its oldest line, none with none, and whether no line of
/// shifts changed comes before it.
public struct ShiftChangesPage: Sendable, Equatable {
  public let before: Int64
  public let first: Int64?
  public let atStart: Bool

  public init(before: Int64, first: Int64?, atStart: Bool) {
    self.before = before
    self.first = first
    self.atStart = atStart
  }

  init(_ wire: Pochical_V1_ChatShifts) {
    self.init(
      before: Int64(wire.beforeSeq), first: wire.lines.first.map { Int64($0.seq) },
      atStart: wire.atStart)
  }
}

/// How シフトの変更 pages back through the group's lines of shifts changed
/// (spec/sync-protocol.md, Chat; spec/vectors/shift-changes.json, pages):
/// one page at a time, the latest as the list opens and each after it
/// while the list's end is in sight, before the oldest line the pages
/// brought, until they reach the start. The lines
/// themselves go into the database, where the list reads them.
public struct ShiftChangesPaging: Sendable, Equatable {
  /// The list's end is in sight.
  public var inSight = false
  /// The pages reach the first line of shifts changed.
  public private(set) var atStart = false
  /// The line the next page is asked before: 0, the latest, until a page
  /// comes.
  private var from: Int64 = 0
  /// The page asked for and not come yet.
  private var asked: Int64?
  /// The latest page came.
  private var came = false

  public init() {}

  /// The page to ask for now, noted as asked; none while one is on its
  /// way, the end is out of sight after the latest came, or the pages
  /// reach the start.
  public mutating func ask() -> Int64? {
    guard inSight || !came, !atStart, asked == nil else { return nil }
    asked = from
    return from
  }

  /// A page come; one that answers no ask on its way is let be.
  public mutating func take(_ page: ShiftChangesPage) {
    guard page.before == asked else { return }
    asked = nil
    came = true
    from = page.first ?? from
    atStart = page.atStart
  }

  /// The socket dropped: what was asked is asked again.
  public mutating func dropped() {
    asked = nil
  }

  /// The ask for the page before `before` could not be sent: asked again
  /// while it is still the one on its way.
  public mutating func unasked(_ before: Int64) {
    if asked == before { asked = nil }
  }
}

extension DatabaseMigrator {
  /// A chat line may be a member's shifts changed: the lines' table again,
  /// its kinds with `shifts` among them, as SQLite changes no table's
  /// checks in place.
  mutating func registerShiftChanges() {
    registerMigration("Take shifts changed among the chats' lines") { db in
      try #sql(
        """
        CREATE TABLE "chatLinesWithShifts" (
          "groupID" TEXT NOT NULL,
          "threadID" TEXT NOT NULL,
          "seq" INTEGER NOT NULL,
          "authorID" TEXT NOT NULL,
          "sentAtMs" INTEGER NOT NULL,
          "opID" TEXT NOT NULL,
          "content" TEXT NOT NULL CHECK (
            json_extract("content", '$.kind')
              IN (
                'words', 'photos', 'sticker', 'days', 'poll', 'shifts', 'notice', 'unsent',
                'hidden', 'unknown'
              )
          ),
          "reactionsJSON" TEXT NOT NULL DEFAULT '[]',
          "pinnedOrder" INTEGER NOT NULL DEFAULT 0,
          "replyTo" INTEGER,
          PRIMARY KEY ("groupID", "threadID", "seq")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        INSERT INTO "chatLinesWithShifts" (
          "groupID", "threadID", "seq", "authorID", "sentAtMs", "opID", "content",
          "reactionsJSON", "pinnedOrder", "replyTo"
        )
        SELECT
          "groupID", "threadID", "seq", "authorID", "sentAtMs", "opID", "content",
          "reactionsJSON", "pinnedOrder", "replyTo"
        FROM "chatLines"
        """
      )
      .execute(db)
      try #sql(#"DROP TABLE "chatLines""#).execute(db)
      try #sql(#"ALTER TABLE "chatLinesWithShifts" RENAME TO "chatLines""#).execute(db)
    }
  }

  /// A line of shifts changed keeps the calendar it is of beside its days:
  /// those kept before are of the one there was before calendars.
  mutating func registerShiftChangeCalendars() {
    registerMigration("Keep the calendar a line of shifts changed is of") { db in
      try #sql(
        """
        UPDATE "chatLines" SET "content" = json_set(
          "content", '$.shifts', json_object(
            'calendarID', '', 'calendarName', '', 'days', json_extract("content", '$.shifts')
          )
        )
        WHERE json_extract("content", '$.kind') = 'shifts'
        """
      )
      .execute(db)
    }
  }
}

extension OwnValues {
  /// The person finished entering the calendar's days (spec/chat.md, Shifts
  /// changed): put in the outbox after the day edits before it, so it
  /// reaches the groups after them, `today` their device's own date,
  /// before which no day is said. The user's own devices hear of it back
  /// and do nothing with it (`valueKey` is none). Nothing of one gone
  /// meanwhile is said.
  public static func finishEntering(today: Day, of calendar: CalendarID, in db: Database) throws {
    guard try kept(calendar, in: db) != nil else { return }
    var change = Pochical_V1_Change()
    change.entryFinished.today = today.key
    if let owner = calendar.owner {
      try EditorEdits.put(change, of: calendar, owner: owner, clearFrom: nil, in: db)
      return
    }
    let opID = UUID().uuidString.lowercased()
    let data = try change.serializedData()
    // Each its own, so none waits on another.
    try OutboxEdit.insert {
      OutboxEdit.Draft(opID: opID, key: "entryFinished/\(opID)", change: data, clearFrom: nil)
    }
    .execute(db)
  }
}
