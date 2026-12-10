// The numbers every platform holds to, in one place: apps/web and
// apps/server import them, and `mise run gen` writes them out for the
// native apps (Limits.swift, Limits.kt) and as JSON (spec/design-tokens.json).
// How they are applied (counting, fields, showing long text) is in
// spec/text-limits.md.

// How long free text may be, in characters as a reader sees them
// (grapheme clusters), by what it is.
export const textLimits = {
  // A calendar's name (spec/sync-protocol.md, Calendars).
  calendarName: 20,
  // A message in a group chat or a one-to-one chat.
  chatMessage: 1000,
  // A day's memo.
  dayNote: 100,
  // A group's letters, when its mark is letters.
  groupMark: 2,
  // A group's name, when creating or editing it.
  groupName: 30,
  // Every name of a person, wherever it is typed: the profile's name, a
  // group's name for you (joining, creating or in its settings), and a
  // coworker's name (in the list, or added from a day), so a name that fits
  // in one place fits in all.
  personName: 20,
  // A shift pattern's letter, for the letter look.
  shiftMark: 1,
  // A shift pattern's name.
  shiftName: 8,
} as const;

export type TextKind = keyof typeof textLimits;

// How a field shows its count, `{used}/{limit}`, and how a shift's name
// shortens in a day (spec/text-limits.md).
export const textFields = {
  // A limit this long or shorter shows its count all the while the field
  // is in use…
  countAlwaysUpTo: 30,
  // …a longer one only once this few characters are left, so a memo or a
  // message does not carry a count all the while it is written.
  countWhenLeft: 20,
  // A day of the calendar shows a shift's name up to this many characters,
  // else its first two and …: four would fit, but run to the edges of a
  // day off's tint and the frame round today.
  dayNameLength: 3,
} as const;

// The most days one chat message shares, with everyone's shifts or as a
// poll's choices: a month's worth.
export const SHARED_DAYS_MAX = 31;

// The fewest days a poll puts to the vote: one day would be no choice.
export const POLL_MIN_DAYS = 2;

// The most people in one group. Far past a family's or friends' group, so
// it only caps what a leaked invitation link can let in.
export const GROUP_MAX_MEMBERS = 100;

// The fewest hours ahead a group's end may be set (spec/sync-protocol.md,
// A group's end). The apps offer end dates from tomorrow on, whose end is
// a day away or more on any ordinary clock; the server, which knows no
// one's time zone, holds an end to this, a little under a day so that a
// clock put forward that night refuses no one.
export const GROUP_END_MIN_HOURS = 20;

// How many hours before a group's end its chat says it ends soon, and
// its members' devices are notified (spec/sync-protocol.md, A group's end):
// a day and a half, which is midday of the day before its last day where
// the end date was picked, as an end is that day's end. Near enough to
// the occasion to be remembered, and never in the middle of the night.
export const GROUP_END_NOTICE_HOURS = 36;

// A member's shifts changed are said in 全体チャット as they finish
// entering (spec/chat.md, Shifts changed): this long after their last
// change when no finish came, as when the app is left with ポチポチ入力
// open, so a change is never left unsaid. Long enough not to cut a pause
// in entering in two.
export const SHIFT_CHANGE_SETTLE_MINUTES = 30;

// The changed days one line of shifts changed, and its notification, name
// a line each; past them, ほか{n}日. As many as a notification shows
// opened.
export const SHIFT_CHANGE_LINES = 4;

// The most people one person keeps in 一緒に働く人. Room for a whole
// ward or shop, so it only caps what one account stores and syncs.
export const COWORKERS_MAX = 100;

// The shift buttons on one page of ポチポチ入力, in two rows of five, so
// they fit under a month six weeks tall. More go on to further pages, in
// the order the person puts them.
export const PATTERNS_PER_PAGE = 10;

// How much of what a user owns one synced value may hold
// (spec/sync-protocol.md). Far past what one person keeps, so they only
// bound a value; an edit past them is corrected by the server, but for
// clockAheadMs, past which a frame is refused (CODE_CLOCK_AHEAD).
export const syncLimits = {
  // Calendars one account keeps (spec/sync-protocol.md, Calendars): far
  // past the person's own shifts, a partner's and a few sets of plans.
  calendars: 50,
  // Values in one Changes frame the server sends; a frame stays well
  // under a WebSocket message's size.
  changesPerFrame: 500,
  // How far past the server's time an edit's clock may run, in ms, once
  // the device has corrected its clock by Welcome's server_ms
  // (spec/sync-protocol.md, HLC). A frame with a clock further ahead is
  // refused with CODE_CLOCK_AHEAD.
  clockAheadMs: 300_000,
  // Edits in one frame a device sends (DayEdits, PatternEdits, …); an
  // outbox sends more as several. Past it the server closes the socket.
  editsPerFrame: 500,
  // Calendars one account keeps off its home (spec/calendar.md,
  // Calendars): all of its own, and as many of others' it may edit.
  hiddenCalendars: 100,
  // Characters in an id the apps make (patterns, coworkers, devices) and
  // in an icon's name; ids hold no spaces, which separate a day's people.
  idLength: 64,
  // Repeating orders in one timeline: a change of rotation or job each.
  orders: 200,
  // Shift patterns one person keeps; ポチポチ入力 shows PATTERNS_PER_PAGE to
  // a page.
  patterns: 200,
  // People noted on one day.
  peopleADay: 50,
  // Bytes in one preference's value, its message as the apps encode it
  // (spec/sync-protocol.md, Preferences).
  preferenceLength: 2000,
  // Shifts in one repeating order: a rotation a year long.
  sequence: 366,
} as const;
