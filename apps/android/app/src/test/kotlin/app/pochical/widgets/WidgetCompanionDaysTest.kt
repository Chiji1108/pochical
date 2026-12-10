package app.pochical.widgets

import app.pochical.kit.Blanks
import app.pochical.kit.GroupMember
import app.pochical.kit.KeptCalendar
import app.pochical.kit.ORIGINAL_CALENDAR
import app.pochical.kit.OwnCalendar
import app.pochical.kit.OwnDay
import app.pochical.kit.PatternRow
import app.pochical.kit.ShownCalendar
import app.pochical.kit.Week
import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private val today = LocalDate.parse("2026-10-15")

private val patterns =
  listOf(false, true).map { off ->
    val id = if (off) "off" else "day"
    PatternRow(id, id, emoji = "", symbol = "", icon = "", color = 0, start = null, end = null, countsAsOff = off, nextDay = null, archived = false)
  }

/** A calendar of [days] ahead of today, by how many days on, each a pattern's id. */
private fun calendar(blanks: Blanks, vararg days: Pair<Long, String>) =
  OwnCalendar(patterns, days.associate { (inDays, shift) -> today.plusDays(inDays) to OwnDay(shift) }, emptyList(), blanks = blanks)

private fun them(vararg calendars: OwnCalendar) =
  GroupMember("aya", "あや", photoId = "", markStyle = "", markFill = true, calendars = calendars.mapIndexed { index, days -> ShownCalendar(KeptCalendar.original, named = index > 0, days) })

private fun companion(kind: WidgetWith.Kind, vararg people: GroupMember) =
  WidgetCompanion(WidgetWith(kind, "あや", "g"), people.toList(), WidgetWith(WidgetWith.Kind.Person, "わたし", "g"))

private fun OwnCalendar.entryWith(companion: WidgetCompanion) = widgetEntry(ORIGINAL_CALENDAR, today.atTime(12, 0).atZone(ZoneId.of("Asia/Tokyo")), Week(), { false }, companion)

// What the widgets set to someone or a group read of each one's blank days (spec/widgets.md, offs
// and pair): a blank day off counts, the person's and theirs alike; a calendar of plans is never off.
class WidgetCompanionDaysTest {
  @Test
  fun blankDaysOffCountTogetherAndShowBesideThePersonsWithoutADash() {
    // Both off on their blank days between their days at work.
    val mine = calendar(Blanks.Off, -1L to "day", 3L to "day")
    val aya = calendar(Blanks.Off, -2L to "day", 1L to "day", 5L to "day")
    val entry = mine.entryWith(companion(WidgetWith.Kind.Person, them(aya)))

    assertEquals(true, entry.offs.today)
    assertEquals(today.plusDays(2), entry.offs.next?.day?.date)
    val pair = entry.pair!!
    assertEquals(Blanks.Off, pair.days[0].theirs?.blank)
    assertEquals(true, pair.days[0].together)
    assertEquals("day", pair.days[1].theirs?.pattern?.id)
    // Past what they have entered, their blank day is not entered: no day of theirs.
    assertNull(pair.days[6].theirs)
  }

  @Test
  fun someoneWhoseCalendarIsOfPlansIsNeverOffTogether() {
    val mine = calendar(Blanks.Unentered, 0L to "off", 1L to "off")
    val plans = calendar(Blanks.None, 1L to "off")
    val entry = mine.entryWith(companion(WidgetWith.Kind.Person, them(plans)))

    assertEquals(false, entry.offs.today)
    assertNull(entry.offs.next)
    assertEquals(Blanks.None, entry.pair!!.days[0].theirs?.blank)
  }

  @Test
  fun someoneWithTwoJobsShowsTheFirstAndIsOffWhenBothAre() {
    val mine = calendar(Blanks.Unentered, 0L to "off", 1L to "off")
    val entry = mine.entryWith(companion(WidgetWith.Kind.Person, them(calendar(Blanks.Unentered, 0L to "off", 1L to "off"), calendar(Blanks.Unentered, 0L to "day", 1L to "off"))))

    assertEquals(false, entry.offs.today)
    assertEquals(today.plusDays(1), entry.offs.next?.day?.date)
    assertEquals(listOf("off", "off"), entry.pair!!.days.take(2).map { it.theirs?.pattern?.id })
    assertEquals(listOf(false, true), entry.pair!!.days.take(2).map { it.together })
  }

  @Test
  fun someoneWhoShowsNoneIsNeitherOffNorWaitedOn() {
    val mine = calendar(Blanks.Unentered, 0L to "off", 1L to "off")
    val aya = calendar(Blanks.Unentered, 0L to "day", 1L to "off")

    val entry = mine.entryWith(companion(WidgetWith.Kind.Person, them()))
    assertEquals(false, entry.offs.today)
    assertNull(entry.offs.next)
    assertEquals(Blanks.None, entry.pair!!.days[0].theirs?.blank)
    // In a group the others are counted without them.
    assertEquals(today.plusDays(1), mine.entryWith(companion(WidgetWith.Kind.Group, them(), them(aya))).offs.next?.day?.date)
  }
}
