// Code generated from design/ by `mise run gen`. Do not edit.

/// How long free text may be, in characters as a reader sees them, by what it is (spec/text-limits.md).
public enum TextLimits {
  public static let calendarName = 20
  public static let chatMessage = 1000
  public static let dayNote = 100
  public static let groupMark = 2
  public static let groupName = 30
  public static let personName = 20
  public static let shiftMark = 1
  public static let shiftName = 8
}

/// How a field shows its count and how a shift's name shortens in a day (spec/text-limits.md).
public enum TextFields {
  public static let countAlwaysUpTo = 30
  public static let countWhenLeft = 20
  public static let dayNameLength = 3
}

/// How much of what a user owns one synced value may hold (spec/sync-protocol.md).
public enum SyncLimits {
  public static let calendars = 50
  public static let changesPerFrame = 500
  public static let clockAheadMs = 300000
  public static let editsPerFrame = 500
  public static let hiddenCalendars = 100
  public static let idLength = 64
  public static let orders = 200
  public static let patterns = 200
  public static let peopleADay = 50
  public static let preferenceLength = 2000
  public static let sequence = 366
}

/// The most days one chat message shares.
public let sharedDaysMax = 31

/// The fewest days a poll puts to the vote.
public let pollMinDays = 2

/// The most people in one group.
public let groupMaxMembers = 100

/// The fewest hours ahead a group's end may be set, as the server holds it: the apps offer days from tomorrow on.
public let groupEndMinHours = 20

/// How many hours before a group's end its chat says it ends soon and its members are notified.
public let groupEndNoticeHours = 36

/// The most people one person keeps in 一緒に働く人.
public let coworkersMax = 100

/// How many minutes after a member's last change their shifts changed are said in 全体チャット when they never finish entering.
public let shiftChangeSettleMinutes = 30

/// The changed days one line of shifts changed, and its notification, name a line each; past them, ほか{n}日.
public let shiftChangeLines = 4

/// The shift buttons on one page of ポチポチ入力, in two rows of five.
public let patternsPerPage = 10
