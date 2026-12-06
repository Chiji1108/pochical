package app.pochical.kit

import app.pochical.design.SHIFT_CHANGE_LINES
import app.pochical.v1.ChatShiftChange
import app.pochical.v1.ShiftChangeDay
import app.pochical.v1.pattern
import app.pochical.v1.shiftChangeDay
import java.time.LocalDate
import java.time.YearMonth

// A member's shifts changed, their line in 全体チャット (spec/chat.md, Shifts changed), as its card,
// the chat list, シフトの変更, a day's sheet and its notification say it: one reading of the days, in
// one place.

/** What a line of shifts changed says: what its writer did, and the days it names a line each. */
sealed interface ShiftChangeSaid {
  /**
   * No day had a shift before: {months}のシフトを入力しました, the months filled in order ([months],
   * 9月・10月), and under it how many days ([days], {n}日分; 0 where it is not told, a notification).
   */
  data class Filled(val months: String, val days: Int) : ShiftChangeSaid

  /**
   * Some day had: シフトを変更しました, then a line for each of [named], up to `SHIFT_CHANGE_LINES` of
   * those that had a shift, in date order, and ほか{n}日 for the [rest].
   */
  data class Changed(val named: List<ShiftChangeDay>, val rest: Int) : ShiftChangeSaid
}

/** What [change] says (spec/chat.md, Shifts changed). */
fun shiftChangeSaid(change: ChatShiftChange): ShiftChangeSaid {
  val days = change.daysList.sortedBy { it.date }
  val changed = days.filter { it.hasBefore() }
  if (changed.isEmpty()) return ShiftChangeSaid.Filled(monthsText(days.mapNotNull { dayOf(it.date) }), days.size)
  val named = changed.take(SHIFT_CHANGE_LINES)
  return ShiftChangeSaid.Changed(named, days.size - named.size)
}

/** 9月・10月: the months [days] are in, in order, each once. */
private fun monthsText(days: List<LocalDate>): String = days.map(YearMonth::from).distinct().joinToString("・") { "${it.monthValue}月" }

/** The key of a group chat line's body that says a member's shifts changed (spec/sync-protocol.md, Push). */
const val SHIFTS_KEY = "CHAT_GROUP_SHIFTS"

/**
 * What a notification of shifts changed says, from its body's arguments after the writer's name,
 * as the server lays them out (`CHAT_GROUP_SHIFTS`; spec/sync-protocol.md, Push): "months" and the
 * months filled, or "days" and each day named as its date ("YYYY-MM-DD"), its shift's name before
 * and after ("" for none), then how many more. Null for arguments laid out otherwise, which the
 * notification shows as they came.
 */
fun shiftChangeSaidOfPush(args: List<String>): ShiftChangeSaid? =
  when (args.firstOrNull()) {
    "months" -> args.getOrNull(1)?.let { ShiftChangeSaid.Filled(it, 0) }
    "days" -> {
      val named = args.drop(1).dropLast(1)
      val rest = args.drop(1).lastOrNull()?.toIntOrNull()
      if (rest == null || named.size % 3 != 0) null
      else
        named.chunked(3).map { (date, before, after) ->
          if (dayOf(date) == null) return null
          shiftChangeDay {
            this.date = date
            if (before.isNotEmpty()) this.before = pattern { name = before }
            if (after.isNotEmpty()) this.after = pattern { name = after }
          }
        }.let { ShiftChangeSaid.Changed(it, rest) }
    }
    else -> null
  }

/** When a member's shift on [date] last changed, by their latest line of shifts changed naming it (spec/chat.md, Shifts changed: A day's sheet). */
data class DayChanged(
  /** When the line was written, in ms since the epoch. */
  val atMs: Long,
  /** The day's shift's name before, null for a day filled. */
  val before: String?,
)

/** When [userId]'s shift on [date] last changed, from the group chat's lines of shifts changed [lines], null when none names it. */
fun dayChanged(lines: List<ChatLine>, userId: String, date: String): DayChanged? =
  lines.filter { it.authorId == userId }.sortedByDescending { it.seq }.firstNotNullOfOrNull { line ->
    val shifts = line.content as? LineContent.Shifts ?: return@firstNotNullOfOrNull null
    shifts.change.daysList.firstOrNull { it.date == date }?.let { DayChanged(line.sentAtMs, if (it.hasBefore()) it.before.name else null) }
  }

private fun dayOf(date: String): LocalDate? = runCatching { LocalDate.parse(date) }.getOrNull()
