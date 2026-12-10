// Code generated from design/ by `mise run gen`. Do not edit.

package app.pochical.design

/** How long free text may be, in characters as a reader sees them, by what it is (spec/text-limits.md). */
object TextLimits {
  const val calendarName = 20
  const val chatMessage = 1000
  const val dayNote = 100
  const val groupMark = 2
  const val groupName = 30
  const val personName = 20
  const val shiftMark = 1
  const val shiftName = 8
}

/** How a field shows its count and how a shift's name shortens in a day (spec/text-limits.md). */
object TextFields {
  const val countAlwaysUpTo = 30
  const val countWhenLeft = 20
  const val dayNameLength = 3
}

/** How much of what a user owns one synced value may hold (spec/sync-protocol.md). */
object SyncLimits {
  const val calendars = 50
  const val changesPerFrame = 500
  const val clockAheadMs = 300000
  const val editsPerFrame = 500
  const val hiddenCalendars = 100
  const val idLength = 64
  const val orders = 200
  const val patterns = 200
  const val peopleADay = 50
  const val preferenceLength = 2000
  const val sequence = 366
}

/** The most days one chat message shares. */
const val SHARED_DAYS_MAX = 31

/** The fewest days a poll puts to the vote. */
const val POLL_MIN_DAYS = 2

/** The most people in one group. */
const val GROUP_MAX_MEMBERS = 100

/** The fewest hours ahead a group's end may be set, as the server holds it: the apps offer days from tomorrow on. */
const val GROUP_END_MIN_HOURS = 20

/** How many hours before a group's end its chat says it ends soon and its members are notified. */
const val GROUP_END_NOTICE_HOURS = 36

/** The most people one person keeps in 一緒に働く人. */
const val COWORKERS_MAX = 100

/** How many minutes after a member's last change their shifts changed are said in 全体チャット when they never finish entering. */
const val SHIFT_CHANGE_SETTLE_MINUTES = 30

/** The changed days one line of shifts changed, and its notification, name a line each; past them, ほか{n}日. */
const val SHIFT_CHANGE_LINES = 4

/** The shift buttons on one page of ポチポチ入力, in two rows of five. */
const val PATTERNS_PER_PAGE = 10
