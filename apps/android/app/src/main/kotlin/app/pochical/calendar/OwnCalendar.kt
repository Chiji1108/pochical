package app.pochical.calendar

import androidx.compose.runtime.staticCompositionLocalOf
import app.pochical.kit.Blanks
import app.pochical.kit.CalendarId
import app.pochical.kit.Editors
import app.pochical.kit.KeptCalendar
import app.pochical.kit.fixedCalendar
import app.pochical.design.PlanSet
import app.pochical.design.ReadyPatterns
import app.pochical.kit.PageSummary
import app.pochical.kit.PatternRefusal
import app.pochical.kit.Reminder
import app.pochical.kit.ReminderFiring
import app.pochical.kit.RepeatOrder
import app.pochical.kit.ShiftPeriod
import app.pochical.kit.ShiftTime
import java.time.LocalDate
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.Serializable

/** A pattern as the calendar draws it and offers it for a day. */
@Serializable
data class Pattern(
  val id: String,
  val name: String,
  val icon: String,
  val emoji: String,
  val symbol: String,
  /** Its slot in the テーマ's shift colors. */
  val color: Int,
  /** Its standard hours; none for a pattern without a time. */
  val time: ShiftTime?,
  val countsAsOff: Boolean,
  /** Another pattern's id, entered on the following day too, as 明け after 夜勤 (spec/shift-patterns.md, The next day). */
  val nextDay: String? = null,
  /** Kept for the days that show it, offered nowhere a pattern is picked (spec/vectors/patterns.json, newJob). */
  val archived: Boolean = false,
)

/**
 * A day's shift as it shows: its pattern, the day's own hours where they
 * differ from the pattern's, and the coworkers on it by id.
 */
data class DayEntry(
  val shift: String,
  val start: String? = null,
  val end: String? = null,
  val people: List<String> = emptyList(),
)

/** Someone the person works with (一緒に働く人). */
data class Coworker(val id: String, val name: String)

/**
 * A calendar of the person's, or someone else's they edit (spec/calendar.md, Someone else's), at one
 * moment, as iOS's OwnCalendar: what the calendar screen reads. A day shows its own shift, else its repeating
 * order's (spec/shift-patterns.md); the memo is the day's whether it has a
 * shift or not.
 */
interface OwnCalendar {
  /** Which calendar it is (spec/sync-protocol.md, Calendars), and whose. */
  val id: CalendarId

  /** The patterns in the person's order. */
  val patterns: List<Pattern>

  /** 一緒に働く人, in the person's order. */
  val coworkers: List<Coworker>

  /** Every day from `from` through `through` that shows a shift. */
  fun shown(from: LocalDate, through: LocalDate): Map<LocalDate, DayEntry>

  /** What 今月のお休み and 今月の内訳 count on the page from `first` through `last`. */
  fun summary(first: LocalDate, last: LocalDate): PageSummary

  /** What the calendar's blank days mean (spec/calendar.md, Days left blank). */
  val blanks: Blanks

  /**
   * The シフトの期間 its pages are (spec/calendar.md, The shift period): its own, else [account], the
   * account's of before (DeviceSettings.accountPeriod); by the month for a calendar of plans.
   */
  fun period(account: ShiftPeriod): ShiftPeriod

  /** What `day` is when it shows no shift: not entered, a day off, or nothing. */
  fun blank(day: LocalDate): Blanks

  /**
   * The day 次の休み opens from `today`, not set to anyone: the next day off, today on one, else
   * today (spec/shortcuts.md).
   */
  fun nextDayOff(today: LocalDate): LocalDate

  /** The day's memo, or none. */
  fun note(day: LocalDate): String?

  /** The pattern entering `shift` puts on the following day too, as 明け after 夜勤; none when it names one that is gone. */
  fun nextDay(shift: String): String?

  /** The repeating orders, in their timeline's order: what refuses archiving or deleting a pattern. */
  val orders: List<RepeatOrder>

  /** Whether the person set the day's shift themselves, which stays over any order. */
  fun hasOwnShift(day: LocalDate): Boolean

  /** What `reminder` sends for the shifts from `from` through `through`, in order (spec/calendar.md, Reminders). */
  fun firings(reminder: Reminder, from: LocalDate, through: LocalDate): List<ReminderFiring>
}

/**
 * Where the calendars come from and where their edits go ([SyncedDays]): [shown] are those of the
 * calendars on home カレンダー shows, checked in the calendar menu, and every edit of days, patterns
 * and orders names the calendar it is of, the one its screen is bound to as it opens
 * ([boundCalendar]), never whichever is shown when it is made (spec/calendar.md, Calendars).
 */
interface OwnDays {
  /** The calendars カレンダー shows, in their order, never none: one its month, more side by side. */
  val shown: StateFlow<List<OwnCalendar>>

  /** The calendar shown, the first of [shown], for what reads one calendar of what is shown. */
  val calendar: StateFlow<OwnCalendar>

  /**
   * Every calendar カレンダー lists: the person's in their order (spec/vectors/calendars.json, shown),
   * then those others let them edit, each saying whether it is on home, where [shown] are picked from.
   */
  val calendars: StateFlow<List<KeptCalendar>>

  /** Shows the calendar [id] alone, kept on the device as a view is. */
  fun show(id: CalendarId)

  /** Shows the calendar [id] beside those shown or takes it from them, the last one staying. */
  fun check(id: CalendarId)

  /** The calendar [id] as it is now, again as it changes; nothing once it is gone but what it held then. */
  fun calendar(id: CalendarId): Flow<OwnCalendar>

  /**
   * Shows the calendar [id] alone once the calendars are read, if it is one on home, as a link
   * naming it opens it, else the calendar shown, and gives it once it is the one shown and read.
   */
  suspend fun showKept(id: CalendarId?): OwnCalendar

  /**
   * Shows the calendar what answers without a calendar picked reads, the launcher's 今日のシフト and
   * 次の休み ([fixedCalendar]), alone, and gives it once read; kept off home, the calendar shown.
   */
  suspend fun showFixed(): OwnCalendar

  /**
   * カレンダーを追加: makes a calendar of plans named [name], of [planSet], last in the order, and
   * shows it alone at once. False when none is made, past `syncLimits.calendars`.
   */
  suspend fun addCalendar(name: String, planSet: PlanSet): Boolean

  /**
   * カレンダーを追加: makes a calendar of shifts named [name] with the job はじめの設定's questions
   * gave (the ready-made patterns [ids], and [sequence] repeating counted from [anchor], a roster's
   * [period] its シフトの期間), all at once, last in the order, and shows it alone. False when none is
   * made.
   */
  suspend fun addCalendar(name: String, ids: List<String>, sequence: List<String>, anchor: LocalDate, period: ShiftPeriod?): Boolean

  /** Whether any of the person's calendars has a pattern, null until read: はじめの設定 asks until one has. */
  val holdsPatterns: StateFlow<Boolean?>

  /** The person's calendars whose リマインド is on, in their order. */
  val reminded: StateFlow<List<OwnCalendar>>

  /** Gives the calendar [id] a new name. */
  fun renameCalendar(id: CalendarId, name: String)

  /** Turns the calendar [id]'s リマインド on or off. */
  fun setReminds(id: CalendarId, on: Boolean)

  /** Turns the calendar [id]'s 端末カレンダーに追加 on or off. */
  fun setAddsToDeviceCalendar(id: CalendarId, on: Boolean)

  /** Sets the calendar [id]'s シフトの期間 (カレンダーの設定's シフトの期間). */
  fun setPeriod(id: CalendarId, period: ShiftPeriod)

  /** Shows the group [group] the calendar [id], or shows it no more (グループに見せる's 見せる). */
  fun setShown(group: String, id: CalendarId, on: Boolean)

  /** Turns 変更を知らせる of the calendar [id] in the group [group] on or off. */
  fun setTells(group: String, id: CalendarId, on: Boolean)

  /** Sets who edits the calendar [id] in the group [group] besides the person (編集できる人). */
  fun setEditors(group: String, id: CalendarId, editors: Editors)

  /** Keeps the calendar [id] [off] the person's home, or puts it back on it (ホームに表示しない). */
  fun setOffHome(id: CalendarId, off: Boolean)

  /** Puts the person's calendars in this order. */
  fun orderCalendars(ids: List<CalendarId>)

  /** Deletes the calendar [id] for good, with what it holds; never the last. */
  fun deleteCalendar(id: CalendarId)

  /** Returns once [calendar] holds what the device keeps, not the nothing it starts from. */
  suspend fun awaitRead()

  /**
   * How many times the person put something on their days (a shift, its hours or people, a memo)
   * since the app started: the calendar asks for a review once they are done (spec/review.md).
   */
  val dayEdits: StateFlow<Int>

  /** Puts `entry` on `day`; none clears its shift with its hours and people, keeping the memo. */
  fun set(calendar: CalendarId, day: LocalDate, entry: DayEntry?)

  /**
   * Enters `shift` on `day` as ポチポチ入力's keys do, a pattern's next day on the day after too;
   * none clears the day's shift, keeping its memo.
   */
  fun enter(calendar: CalendarId, day: LocalDate, shift: String?)

  /** Puts `shift` on each of `days`, the blank days 完了 asks about. */
  fun fill(calendar: CalendarId, days: List<LocalDate>, shift: String)

  /** Sets what the calendar [id]'s blank days mean (カレンダーの設定's 休みの日は入れない), writing nothing on the days. */
  fun setBlanks(id: CalendarId, blanks: Blanks)

  /**
   * The person finished entering (spec/chat.md, Shifts changed): ポチポチ入力 and its question closed,
   * a day's detail left. Said to their groups after the days, only when the days changed since the
   * last finish, so a finish with nothing entered says nothing: one for the person's own calendars,
   * and one for each of others' they changed.
   */
  fun finishEntering()

  /**
   * The days of [calendar] from `from` through `through` that show a shift once every edit made
   * before this is written, which it may not show yet: what 完了 asks about must count the last key.
   */
  suspend fun shownOnceWritten(calendar: CalendarId, from: LocalDate, through: LocalDate): Set<LocalDate>

  /**
   * Keeps `pattern` as it is now, a new one at the end of the order (設定 › シフトパターン); a
   * refusal says why it was not kept (spec/shift-patterns.md, Patterns no longer used).
   */
  suspend fun savePattern(calendar: CalendarId, pattern: Pattern): PatternRefusal?

  /** Deletes a pattern, the days that show it keeping its id; a refusal says why it was not. */
  suspend fun deletePattern(calendar: CalendarId, id: String): PatternRefusal?

  /** Puts the patterns in this order, ポチポチ入力's keys with them. */
  fun orderPatterns(calendar: CalendarId, ids: List<String>)

  /** How many days show the pattern, of their own or from an order, once every edit before is written. */
  suspend fun daysShowing(calendar: CalendarId, id: String): Int

  /**
   * 繰り返し's periods: `order` put in on its start among the others, or set again; the days the
   * person entered stay over it.
   */
  suspend fun putOrder(calendar: CalendarId, order: RepeatOrder)

  /** Moves the period starting on `from` to start on `to`; false when that runs over a period around it. */
  suspend fun moveOrder(calendar: CalendarId, from: LocalDate, to: LocalDate): Boolean

  /** Takes out the period starting on `start`, the one before running on. */
  suspend fun removeOrder(calendar: CalendarId, start: LocalDate)

  /** Turns 祝日は休みにする on or off for the period starting on `start`, holidays taking `picked`. */
  suspend fun setHolidaysOff(calendar: CalendarId, on: Boolean, picked: String?, start: LocalDate)

  /**
   * 新しい仕事にする: the ready-made patterns `ids` take over from `start`, and `sequence` repeats
   * from there counted from `anchor`; an empty one ends repeating, and a roster's `period`, when
   * asked, becomes the calendar's シフトの期間. False when nothing is kept: the new job's patterns,
   * with those still on the days before it, are more than the server takes.
   */
  suspend fun changeJob(calendar: CalendarId, ids: List<String>, sequence: List<String>, start: LocalDate, anchor: LocalDate, period: ShiftPeriod?): Boolean

  /**
   * はじめの設定: the ready-made patterns `ids` become the person's, and `sequence`, when there is
   * one, repeats counted from `anchor`, the days just past showing it too; a roster's `period`,
   * when asked, becomes the calendar's シフトの期間.
   */
  suspend fun begin(calendar: CalendarId, ids: List<String>, sequence: List<String>, anchor: LocalDate, period: ShiftPeriod?)

  /** Keeps `note` as the date's memo, whichever calendar is shown; "" clears it. */
  fun setNote(day: LocalDate, note: String)

  /** Adds `name` at the end of 一緒に働く人. */
  fun addCoworker(name: String): Coworker

  /** Gives someone of 一緒に働く人 a new name, on every day they are on too. */
  fun renameCoworker(id: String, name: String)

  /** Takes someone off 一緒に働く人, and so off the days that note them. */
  fun deleteCoworker(id: String)

  /** Puts 一緒に働く人 in this order, as a day's details list them. */
  fun orderCoworkers(ids: List<String>)
}

/** The person's days for the screens under the app's root. */
val LocalOwnDays = staticCompositionLocalOf<OwnDays> { error("No days above this screen") }
