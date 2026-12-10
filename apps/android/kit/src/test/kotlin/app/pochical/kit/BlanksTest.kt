package app.pochical.kit

import app.pochical.design.Widgets
import java.time.LocalDate
import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Test

@Serializable
private data class BlanksVectors(val stretch: List<Stretched>, val summary: List<Summary>, val nextOff: List<NextOff>, val gaps: List<Gaps>) {
  @Serializable data class Order(val sequence: List<String>, val start: String)

  @Serializable
  data class Stretched(
    override val name: String,
    val patterns: List<String>,
    val own: Map<String, String>,
    val orders: List<Order>,
    val expected: List<String?>?,
  ) : VectorCase

  @Serializable data class Pattern(val id: String, val countsAsOff: Boolean, val archived: Boolean = false)

  @Serializable data class Count(val id: String, val days: Int)

  @Serializable
  data class Counted(val daysOff: Int?, val plans: Int?, val counts: List<Count>, val blankOff: Int, val unfilled: Int)

  @Serializable
  data class Summary(
    override val name: String,
    val blanks: String,
    val first: String,
    val last: String,
    val patterns: List<Pattern>,
    val shown: Map<String, String>,
    val expected: Counted,
  ) : VectorCase

  @Serializable data class Offs(val today: Boolean, val next: String?, val none: String? = null)

  /** Someone 次の休み is set to, their patterns the person's. */
  @Serializable data class With(val name: String, val blanks: String, val shown: Map<String, String>)

  @Serializable
  data class NextOff(
    override val name: String,
    val blanks: String,
    val today: String,
    val patterns: List<Pattern>,
    val shown: Map<String, String>,
    val with: List<With> = emptyList(),
    val group: Boolean = false,
    val expected: Offs,
  ) : VectorCase

  @Serializable
  data class Gaps(override val name: String, val blanks: String, val days: List<String>, val page: List<String>, val expected: List<String>) :
    VectorCase
}

/** Blanks as the vectors name them. */
internal fun blanksOf(name: String): Blanks =
  when (name) {
    "unentered" -> Blanks.Unentered
    "off" -> Blanks.Off
    "none" -> Blanks.None
    else -> error("No blanks $name")
  }

private fun List<BlanksVectors.Pattern>.rows() = map { patternRow(it.id).copy(countsAsOff = it.countsAsOff, archived = it.archived) }

private fun Map<String, String>.byDate() = mapKeys { LocalDate.parse(it.key) }

// What a calendar's blank day means (spec/vectors/blanks.json): what the person has entered, what a
// page counts, 次の休み, and the blank days 完了 asks about.
class BlanksTest {
  private val vectors = vectors<BlanksVectors>("blanks")

  @Test
  fun stretch() =
    vectors.stretch.checkEach({ it.expected?.takeIf { ends -> ends.any { end -> end != null } } }) { case ->
      val orders = case.orders.map { RepeatOrder(it.sequence, LocalDate.parse(it.start), holidayCountry = "JP") }
      val own = case.own.byDate().mapValues { OwnDay(shift = it.value) }
      stretchOf(own, orders, case.patterns.toSet())?.let { listOf(it.first.toString(), it.last?.toString()) }
    }

  @Test
  fun summary() =
    vectors.summary.checkEach({ it.expected }) { case ->
      val shown = case.shown.byDate()
      val summary =
        PageSummary.of(
          LocalDate.parse(case.first),
          LocalDate.parse(case.last),
          shown,
          case.patterns.rows(),
          blanksOf(case.blanks),
          Stretch.of(shown.keys),
        )
      BlanksVectors.Counted(
        summary.daysOff,
        summary.plans,
        summary.counts.map { (id, days) -> BlanksVectors.Count(id, days) },
        summary.blankOff,
        summary.unfilled,
      )
    }

  @Test
  fun nextOff() =
    vectors.nextOff.checkEach({ it.expected }) { case ->
      val today = LocalDate.parse(case.today)
      val through = today.plusDays(Widgets.offLookaheadDays.toLong())
      fun calendar(shown: Map<String, String>, blanks: String) =
        OwnCalendar(case.patterns.rows(), shown.byDate().mapValues { OwnDay(shift = it.value) }, emptyList(), blanks = blanksOf(blanks))
      val calendar = calendar(case.shown, case.blanks)
      val shown = calendar.shown(today, through)
      fun day(inDays: Int) = calendar.widgetDay(today.plusDays(inDays.toLong()), shown, Week(), holiday = false)
      // Set to someone, as the app's widgets read a member: their calendar as a person beside the person's.
      val people = case.with.map { widgetPerson(it.name, listOf(calendar(it.shown, it.blanks)), today, through) }
      val offs = widgetOffs(day(0), people, case.group, ::day)
      // Why nothing counts, where a case says.
      val none = if (case.expected.none == null) null else (offs.none as? NoOff.Uncounted)?.let { "uncounted" }
      BlanksVectors.Offs(offs.today, offs.next?.day?.date?.toString(), none)
    }

  /** Someone with two jobs is off on a day both of them are, and plans beside them have no say. */
  @Test
  fun someoneWithTwoJobsIsOffWhenBothAre() {
    val today = LocalDate.parse("2026-10-15")
    val patterns = listOf(patternRow("off").copy(countsAsOff = true), patternRow("day"))
    fun calendar(vararg days: String, blanks: Blanks = Blanks.Unentered) =
      OwnCalendar(patterns, days.withIndex().associate { (index, shift) -> today.plusDays(index.toLong()) to OwnDay(shift) }, emptyList(), blanks = blanks)
    fun offs(vararg calendars: OwnCalendar) = widgetPerson("あや", calendars.toList(), today, today.plusDays(9)).let { person -> (0L..2L).map { person.offOn(today.plusDays(it)) } }

    assertEquals(listOf(true, false, null), offs(calendar("off", "off", "off"), calendar("off", "day"), calendar("day", "day", "day", blanks = Blanks.None)))
    assertEquals(listOf(false, false, false), offs(calendar("off", blanks = Blanks.None)))
    assertEquals(false, widgetPerson("あや", listOf(calendar(blanks = Blanks.None)), today, today).sharesDaysOff)
    assertEquals(false, widgetPerson("あや", emptyList(), today, today).sharesDaysOff)
  }

  @Test
  fun gaps() =
    vectors.gaps.checkEach({ it.expected.map(LocalDate::parse) }) { case ->
      val entered = case.days.mapTo(HashSet(), LocalDate::parse)
      gapDays(blanksOf(case.blanks), LocalDate.parse(case.page[0]), LocalDate.parse(case.page[1]), entered::contains)
    }
}
