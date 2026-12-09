package app.pochical.kit

import app.pochical.v1.Calendar
import java.time.LocalDate

// What a calendar's blank day means (spec/shift-patterns.md, What a blank day means; pinned by
// spec/vectors/blanks.json), as iOS's Blanks.swift.

/**
 * The id of the calendar there was before calendars (spec/sync-protocol.md, Calendars): every day,
 * pattern and order kept before them is of it. Otherwise one of the person's calendars as any other,
 * and groups are shown it alone so far.
 */
const val ORIGINAL_CALENDAR = ""

/** What a day that shows no shift means, the calendar's (`Calendar.blanks`); also what one blank day is. */
enum class Blanks {
  /** 未入力, the default: not entered yet, and 完了 asks about it. */
  Unentered,

  /** 休み: inside what the person has entered, a day off. */
  Off,

  /** 何もない, a calendar of plans': a day with nothing on it, and no day of it is off. */
  None;

  val wire: Calendar.Blanks
    get() =
      when (this) {
        Unentered -> Calendar.Blanks.BLANKS_UNSPECIFIED
        Off -> Calendar.Blanks.BLANKS_OFF
        None -> Calendar.Blanks.BLANKS_NONE
      }

  /**
   * What a blank [day] is under these blanks, [stretch] what the person has entered: under [Off] a
   * day off inside it and not entered outside it; under the others, what they say. Today has no say.
   */
  fun blankDay(day: LocalDate, stretch: Stretch?): Blanks =
    if (this == Off && (stretch == null || day !in stretch)) Unentered else this

  companion object {
    fun of(wire: Calendar.Blanks): Blanks =
      when (wire) {
        Calendar.Blanks.BLANKS_OFF -> Off
        Calendar.Blanks.BLANKS_NONE -> None
        else -> Unentered
      }
  }
}

/** What the person has entered: from the first day that shows a shift to the last, [last] none while an order repeats on without end. */
data class Stretch(val first: LocalDate, val last: LocalDate?) {
  operator fun contains(day: LocalDate): Boolean = day >= first && (last == null || day <= last)

  companion object {
    /** The stretch of the days that show a shift, [shown], none for no day. */
    fun of(shown: Collection<LocalDate>): Stretch? = shown.minOrNull()?.let { Stretch(it, shown.max()) }
  }
}

/**
 * What the person has entered (spec/vectors/blanks.json, stretch), from their [own] days and
 * [orders], [known] their patterns: a day shows its own shift, else its order's, when that is one of
 * [known]. None when no day shows one; no last day when the last order repeats on.
 */
fun stretchOf(own: Map<LocalDate, OwnDay>, orders: List<RepeatOrder>, known: Set<String>): Stretch? {
  fun shows(day: LocalDate, planned: String?) = (own[day]?.shift ?: planned) in known
  val days = own.filterValues { it.shift in known }.keys.toMutableList()
  val ordered = orders.sortedBy { it.start }
  var endless = false
  // A run of an order shows a shift within its first days, unless the person's own days or the
  // holidays take them: no more of them than this.
  val reach = own.size + 366L
  for ((index, order) in ordered.withIndex()) {
    if (order.sequence.isEmpty()) continue
    val end = ordered.getOrNull(index + 1)?.start?.minusDays(1)
    val head = plannedShifts(listOf(order), known, order.start, minOf(end ?: LocalDate.MAX, order.start.plusDays(reach + order.sequence.size)))
    val first = head.keys.sorted().firstOrNull { shows(it, head[it]) } ?: continue
    days += first
    if (end == null) {
      endless = true
    } else {
      val tail = plannedShifts(listOf(order), known, maxOf(order.start, end.minusDays(reach + order.sequence.size)), end)
      tail.keys.sortedDescending().firstOrNull { shows(it, tail[it]) }?.let { days += it }
    }
  }
  val first = days.minOrNull() ?: return null
  return Stretch(first, if (endless) null else days.max())
}
