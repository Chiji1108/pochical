package app.pochical.kit

import app.pochical.design.SHIFT_CHANGE_LINES
import app.pochical.v1.ChatShiftChange
import app.pochical.v1.ChatShifts
import app.pochical.v1.ShiftChangeDay
import app.pochical.v1.pattern
import app.pochical.v1.shiftChangeDay
import java.time.LocalDate
import java.time.YearMonth

// A member's shifts changed, their line in 全体チャット (spec/chat.md, Shifts changed), as its card,
// the chat list, シフトの変更, a day's sheet and its notification say it: one reading of the days, in
// one place.

/** Whose shifts an editor of their calendar changed: their [name] there, or the reader's own ([mine], あなた). */
data class ShiftsOwner(val name: String, val mine: Boolean)

/** The member whose row of the group's tables the days are of, on a line by [writer]: the calendar's owner, where an editor wrote it. */
fun ChatShiftChange.ownerOf(writer: String): String = ownerId.ifEmpty { writer }

/** What a line of shifts changed says: what its writer did, and the days it names a line each. */
sealed interface ShiftChangeSaid {
  /** The calendar's name where the group's tables say it by its own (推し活), empty for a member's shifts. */
  val calendar: String

  /** Whose the shifts are when an editor of them wrote the line, null for the writer's own. */
  val owner: ShiftsOwner?

  /**
   * No day had a shift before: {months}のシフトを入力しました, the months filled in order ([months],
   * 9月・10月), and under it how many days ([days], {n}日分; 0 where it is not told, a notification).
   */
  data class Filled(val months: String, val days: Int, override val calendar: String = "", override val owner: ShiftsOwner? = null) : ShiftChangeSaid

  /**
   * Some day had: シフトを変更しました, then a line for each of [named], up to `SHIFT_CHANGE_LINES` of
   * those that had a shift, in date order, and ほか{n}日 for the [rest].
   */
  data class Changed(
    val named: List<ShiftChangeDay>,
    val rest: Int,
    override val calendar: String = "",
    override val owner: ShiftsOwner? = null,
  ) : ShiftChangeSaid
}

/** What [change] says (spec/chat.md, Shifts changed), [owner] who its `owner_id` is to the reader, null where it has none. */
fun shiftChangeSaid(change: ChatShiftChange, owner: ShiftsOwner?): ShiftChangeSaid {
  val days = change.daysList.sortedBy { it.date }
  val changed = days.filter { it.hasBefore() }
  if (changed.isEmpty()) return ShiftChangeSaid.Filled(monthsText(days.mapNotNull { dayOf(it.date) }), days.size, change.calendarName, owner)
  val named = changed.take(SHIFT_CHANGE_LINES)
  return ShiftChangeSaid.Changed(named, days.size - named.size, change.calendarName, owner)
}

/** 9月・10月: the months [days] are in, in order, each once. */
private fun monthsText(days: List<LocalDate>): String = days.map(YearMonth::from).distinct().joinToString("・") { "${it.monthValue}月" }

/** The key of a group chat line's body that says a member's shifts changed (spec/sync-protocol.md, Push). */
const val SHIFTS_KEY = "CHAT_GROUP_SHIFTS"

/**
 * What a notification of shifts changed says, from its body's arguments after the writer's name,
 * as the server lays them out (`CHAT_GROUP_SHIFTS`; spec/sync-protocol.md, Push; the server's
 * src/shift-changes.ts): with no day that had a shift, the months filled ("YYYY-MM", in order);
 * else each day named as its date ("YYYY-MM-DD"), its shift's name before and after ("" for a day
 * emptied), then how many more. A month's argument is told from a date's by its length. [calendar] is
 * the calendar's own name and [owner] whose it is where an editor changed it, which come beside them. Null for arguments laid out otherwise, which the
 * notification shows as they came.
 */
fun shiftChangeSaidOfPush(args: List<String>, calendar: String, owner: ShiftsOwner?): ShiftChangeSaid? {
  val first = args.firstOrNull() ?: return null
  if (first.length == "YYYY-MM".length) {
    val months = args.map { runCatching { YearMonth.parse(it) }.getOrNull() ?: return null }
    return ShiftChangeSaid.Filled(monthsText(months.map { it.atDay(1) }), 0, calendar, owner)
  }
  val rest = args.last().toIntOrNull() ?: return null
  val named = args.dropLast(1)
  if (named.isEmpty() || named.size % 3 != 0) return null
  return ShiftChangeSaid.Changed(
    named.chunked(3).map { (date, before, after) ->
      if (dayOf(date) == null) return null
      shiftChangeDay {
        this.date = date
        this.before = pattern { name = before }
        if (after.isNotEmpty()) this.after = pattern { name = after }
      }
    },
    rest,
    calendar,
    owner,
  )
}

/** When a member's shift on a day last changed, by the latest line of that calendar's shifts changed naming it, theirs or an editor's (spec/chat.md, Shifts changed: A day's sheet). */
data class DayChanged(
  /** When the line was written, in ms since the epoch. */
  val atMs: Long,
  /** The day's shift's name before, null for a day filled. */
  val before: String?,
)

/** When [userId]'s shift on [date] in their calendar [calendarId] last changed, from the group chat's lines of shifts changed [lines], null when none names it. */
fun dayChanged(lines: List<ChatLine>, userId: String, calendarId: String, date: String): DayChanged? =
  lines.sortedByDescending { it.seq }.firstNotNullOfOrNull { line ->
    val change = (line.content as? LineContent.Shifts)?.change?.takeIf { it.calendarId == calendarId && it.ownerOf(line.authorId) == userId }
    change?.daysList?.firstOrNull { it.date == date }?.let { DayChanged(line.sentAtMs, if (it.hasBefore()) it.before.name else null) }
  }

private fun dayOf(date: String): LocalDate? = runCatching { LocalDate.parse(date) }.getOrNull()

/**
 * A page of 全体チャット's lines of shifts changed, answering a `ChatShiftsRequest`, once its lines are
 * in the database: the line it was asked [before], its oldest line [first], null with none, and
 * whether no line of shifts changed comes before it.
 */
data class ShiftChangesPage(val before: Long, val first: Long?, val atStart: Boolean) {
  companion object {
    fun of(wire: ChatShifts) = ShiftChangesPage(wire.beforeSeq, wire.linesList.firstOrNull()?.seq, wire.atStart)
  }
}

/**
 * How シフトの変更 pages back through the group's lines of shifts changed (spec/sync-protocol.md,
 * Chat; spec/vectors/shift-changes.json, pages): one page at a time, the latest as the list opens
 * and each after it while the list's end is in sight, before the oldest line the pages brought,
 * until they reach the start. The lines
 * themselves go into the database, where the list reads them.
 */
class ShiftChangesPaging {
  /** The list's end is in sight. */
  var inSight = false

  /** The pages reach the first line of shifts changed. */
  var atStart = false
    private set

  /** The line the next page is asked before: 0, the latest, until a page comes. */
  private var from = 0L

  /** The page asked for and not come yet. */
  private var asked: Long? = null

  /** The latest page came. */
  private var came = false

  /** The page to ask for now, noted as asked; null while one is on its way, the end is out of sight after the latest came, or the pages reach the start. */
  fun ask(): Long? {
    if ((!inSight && came) || atStart || asked != null) return null
    asked = from
    return from
  }

  /** A page come; one that answers no ask on its way is let be. */
  fun take(page: ShiftChangesPage) {
    if (page.before != asked) return
    asked = null
    came = true
    from = page.first ?: from
    atStart = page.atStart
  }

  /** The socket dropped: what was asked is asked again. */
  fun dropped() {
    asked = null
  }

  /** The ask for the page before [before] could not be sent: asked again while it is still the one on its way. */
  fun unasked(before: Long) {
    if (asked == before) asked = null
  }
}
