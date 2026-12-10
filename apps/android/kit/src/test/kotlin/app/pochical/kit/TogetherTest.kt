package app.pochical.kit

import java.time.LocalDate
import kotlinx.serialization.Serializable
import org.junit.Test

@Serializable
private data class TogetherVectors(val together: List<Case>, val offInAll: List<OffCase>) {
  @Serializable data class Member(val days: Map<String, String>, val blanks: String = "unentered")

  @Serializable data class Expected(val days: List<String>, val unsure: Boolean)

  @Serializable
  data class Case(
    override val name: String,
    val members: List<Member>,
    val from: String,
    val to: String,
    val expected: Expected,
  ) : VectorCase

  /** A member's calendars, and whether they are off on each day, one not entered left out. */
  @Serializable
  data class OffCase(
    override val name: String,
    val calendars: List<Member>,
    val from: String,
    val to: String,
    val expected: Map<String, Boolean>,
  ) : VectorCase
}

/** The two kinds of day a member's days give, as patterns: "off" counts as off, "work" does not. */
private val kinds = listOf(patternRow("off").copy(countsAsOff = true), patternRow("work"))

/** Their days are every day their calendar shows a shift, so their stretch runs from the first to the last. */
private fun TogetherVectors.Member.calendar() =
  OwnCalendar(kinds, days.entries.associate { (day, kind) -> LocalDate.parse(day) to OwnDay(shift = kind) }, emptyList(), blanks = blanksOf(blanks))

class TogetherTest {
  @Test
  fun together() =
    vectors<TogetherVectors>("together").together.checkEach({ Together(it.expected.days.map(LocalDate::parse), it.expected.unsure) }) {
      together(
        it.members.map { member -> member.calendar() },
        LocalDate.parse(it.from),
        LocalDate.parse(it.to),
      )
    }

  @Test
  fun offInAll() =
    vectors<TogetherVectors>("together").offInAll.checkEach({ it.expected }) {
      val from = LocalDate.parse(it.from)
      val to = LocalDate.parse(it.to)
      val person = widgetPerson("", it.calendars.map { calendar -> calendar.calendar() }, from, to)
      generateSequence(from) { day -> day.plusDays(1) }.takeWhile { day -> day <= to }
        .mapNotNull { day -> person.offOn(day)?.let { off -> day.toString() to off } }
        .toMap()
    }
}
