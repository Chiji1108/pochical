package app.pochical.kit

import java.time.LocalDate

/** The days everyone in a group is off (みんな休み), and whether another day may yet be one. */
data class Together(val days: List<LocalDate>, val unsure: Boolean)

/**
 * Whether the calendar's days count in みんな休み (spec/shift-patterns.md, Days everyone is off): a
 * calendar of plans' are left out, neither making a day nor stopping one, and nothing is waited on
 * them.
 */
val OwnCalendar.sharesDaysOff: Boolean
  get() = blanks != Blanks.None

/**
 * みんな休み from [from] through [through] (spec/shift-patterns.md, Days everyone is off), of the
 * members' [calendars], those of plans left out: a day each is off, a blank day off among them, and
 * one someone has not entered never counts; with no one left in, none. Someone's two jobs are two of
 * them, so they are off when both are. A day is unsure when no one who has entered it works
 * but someone has not entered it (spec/vectors/together.json). How few members count none is the
 * group's screens'.
 */
fun together(calendars: List<OwnCalendar>, from: LocalDate, through: LocalDate): Together {
  val members = calendars.filter { it.sharesDaysOff }.map { it to it.shown(from, through) }
  if (members.isEmpty()) return Together(emptyList(), unsure = false)
  val days = mutableListOf<LocalDate>()
  var unsure = false
  for (day in daysFrom(from, through)) {
    val offs = members.map { (calendar, shown) -> calendar.offOn(day, shown) }
    when {
      allOff(offs) -> days += day
      mayAllBeOff(offs) -> unsure = true
    }
  }
  return Together(days, unsure)
}

/** Whether a day is one everyone is off, from each one's day: off, at work, or not entered (null). */
fun allOff(offs: List<Boolean?>): Boolean = offs.all { it == true }

/**
 * Whether someone is off on a day, from the day in each of their calendars of shifts: at work in one,
 * at work; else not entered in one, not entered (null). With none, no day is off nor waited on.
 */
fun offInAll(offs: List<Boolean?>): Boolean? = if (offs.isEmpty() || !mayAllBeOff(offs)) false else if (allOff(offs)) true else null

/** Whether a day may yet be one everyone is off: no one who has entered it works. */
fun mayAllBeOff(offs: List<Boolean?>): Boolean = offs.none { it == false }
