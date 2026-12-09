package app.pochical.kit

import java.time.LocalDate
import java.time.YearMonth
import kotlinx.serialization.Serializable
import org.junit.Test

@Serializable
private data class DeviceCalendarVectors(
  val events: List<Events>,
  val shownAtFirst: List<AtFirst>,
  val picks: List<Picks>,
  val marks: List<Marking>,
  val marksRead: List<Reading>,
  val daysOpened: List<Opening>,
  val calendarsOpened: List<Opening>,
  val reflected: List<Reflected>,
  val reflections: List<Reflecting>,
) {
  @Serializable data class Span(val first: String, val last: String)

  @Serializable
  data class Reflected(override val name: String, val today: String, val start: Int = 1, val ahead: Int, val expected: Span) : VectorCase

  @Serializable
  data class There(
    val id: String,
    val calendar: String,
    val day: String,
    val title: String,
    val start: Int?,
    val end: Int?,
    val notes: String,
  )

  @Serializable data class Changes(val remove: List<String>, val add: List<String>)

  @Serializable
  data class Reflecting(
    override val name: String,
    val user: String,
    val calendar: String,
    val wanted: List<Event>,
    val there: List<There>,
    val expected: Changes,
  ) : VectorCase

  @Serializable
  data class Pattern(
    val name: String = "",
    val time: List<String>? = null,
    val off: Boolean = false,
    val nextDay: String? = null,
  )

  @Serializable data class Day(val shift: String, val start: String? = null, val end: String? = null)

  @Serializable
  data class Event(val day: String, val title: String, val start: Int?, val end: Int?, val notes: String? = null)

  @Serializable
  data class Events(
    override val name: String,
    val month: String,
    /** A シフトの期間's first day; the month without it. */
    val start: Int = 1,
    val patterns: Map<String, Pattern>,
    val days: Map<String, Day>,
    val notes: Map<String, String> = emptyMap(),
    val people: Map<String, List<String>> = emptyMap(),
    val shown: List<String>,
    val expected: List<Event>,
  ) : VectorCase

  @Serializable
  data class AtFirst(override val name: String, val patterns: Map<String, Pattern>, val expected: List<String>) : VectorCase

  @Serializable data class Pick(val id: String, val on: Boolean)

  @Serializable data class Kept(val chosen: Map<String, Boolean>, val shown: List<String>)

  @Serializable
  data class Picks(
    override val name: String,
    val patterns: Map<String, Pattern>,
    val chosen: Map<String, Boolean>,
    val pick: Pick? = null,
    val expectedChosen: Map<String, Boolean>,
    val expectedShown: List<String>,
  ) : VectorCase

  @Serializable
  data class Marking(
    override val name: String,
    val day: String,
    val user: String,
    val calendar: String = ORIGINAL_CALENDAR,
    val notes: String? = null,
    val expected: String,
  ) : VectorCase

  /** A mark read, its calendar left out for "". */
  @Serializable data class Mark(val day: String, val user: String, val calendar: String = ORIGINAL_CALENDAR)

  @Serializable data class Reading(override val name: String, val notes: String, val expected: Mark?) : VectorCase

  @Serializable data class Opening(override val name: String, val url: String, val expected: String?) : VectorCase
}

private fun rows(patterns: Map<String, DeviceCalendarVectors.Pattern>): List<PatternRow> =
  patterns.map { (id, it) ->
    PatternRow(id, it.name, "⭐️", id, "star", 0, it.time?.get(0), it.time?.get(1), it.off, it.nextDay, false)
  }

class ShiftEventsTest {
  private val cases = vectors<DeviceCalendarVectors>("device-calendar")

  @Test
  fun events() =
    cases.events.checkEach({ it.expected }) { case ->
      val days = case.days.entries.associate { (day, it) -> LocalDate.parse(day) to ShownDay(it.shift, it.start, it.end) }
      shiftEvents(
          ShiftPeriod(case.start).page(YearMonth.from(LocalDate.parse(case.month))),
          days,
          rows(case.patterns).associateBy { it.id },
          case.shown.toSet(),
          case.notes.mapKeys { LocalDate.parse(it.key) },
          case.people.mapKeys { LocalDate.parse(it.key) },
        )
        .map { DeviceCalendarVectors.Event(it.day.toString(), it.title, it.start, it.end, it.notes) }
    }

  @Test
  fun shownAtFirst() = cases.shownAtFirst.checkEach({ it.expected.sorted() }) { shownAtFirst(rows(it.patterns)).sorted() }

  @Test
  fun picks() =
    cases.picks.checkEach({ DeviceCalendarVectors.Kept(it.expectedChosen, it.expectedShown.sorted()) }) { case ->
      val patterns = rows(case.patterns)
      // The picks of one calendar, as each calendar's are its own.
      val start = ChosenCalendarAdd(calendars = mapOf(ORIGINAL_CALENDAR to case.chosen).filterValues { it.isNotEmpty() })
      val picked = case.pick?.let { start.picking(ORIGINAL_CALENDAR, it.id, it.on, patterns) } ?: start
      DeviceCalendarVectors.Kept(picked.calendars[ORIGINAL_CALENDAR].orEmpty(), picked.resolved.shown(ORIGINAL_CALENDAR, patterns).sorted())
    }

  @Test
  fun marks() =
    cases.marks.checkEach({ it.expected }) { EventMark(LocalDate.parse(it.day), it.user, it.calendar).appendedTo(it.notes) }

  @Test
  fun marksRead() =
    cases.marksRead.checkEach({ it.expected }) { case ->
      EventMark.inNotes(case.notes)?.let { DeviceCalendarVectors.Mark(it.day.toString(), it.user, it.calendar) }
    }

  @Test
  fun reflected() =
    cases.reflected.checkEach({ it.expected }) { case ->
      ShiftPeriod(case.start).reflected(LocalDate.parse(case.today), case.ahead).let {
        DeviceCalendarVectors.Span(it.first.toString(), it.last.toString())
      }
    }

  @Test
  fun reflections() =
    cases.reflections.checkEach({ it.expected }) { case ->
      val wanted = case.wanted.map { ShiftEvent(LocalDate.parse(it.day), it.title, it.start, it.end, it.notes) }
      val there =
        case.there.map {
          PutEvent(it.id, it.calendar == case.calendar, ShiftEvent(LocalDate.parse(it.day), it.title, it.start, it.end, it.notes))
        }
      reflection(wanted, case.user, ORIGINAL_CALENDAR, there).let { changes ->
        DeviceCalendarVectors.Changes(changes.remove, changes.add.map { it.day.toString() })
      }
    }

  @Test
  fun daysOpened() = cases.daysOpened.checkEach({ it.expected }) { (appLink(it.url) as? AppLink.Day)?.day?.toString() }

  @Test fun calendarsOpened() = cases.calendarsOpened.checkEach({ it.expected }) { (appLink(it.url) as? AppLink.Day)?.calendar }
}
