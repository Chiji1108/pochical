package app.pochical.groups

import app.pochical.kit.Blanks
import app.pochical.kit.Look
import app.pochical.kit.MarkStyle
import app.pochical.kit.GroupMember
import app.pochical.kit.KeptCalendar
import app.pochical.kit.ORIGINAL_CALENDAR
import app.pochical.kit.OwnCalendar
import app.pochical.kit.OwnDay
import app.pochical.kit.PatternRow
import app.pochical.kit.ShownCalendar
import app.pochical.calendar.spokenText
import app.pochical.kit.TimeChange
import app.pochical.name
import app.pochical.string
import app.pochical.v1.Calendar
import app.pochical.vectors
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import app.pochical.kit.Together
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

private val saturday = LocalDate.parse("2026-10-24")
private val sunday = saturday.plusDays(1)

private fun pattern(id: String, off: Boolean) =
  PatternRow(id, id, emoji = "", symbol = "", icon = "", color = 0, start = null, end = null, countsAsOff = off, nextDay = null, archived = false)

/** A calendar called [id] of [days], each a pattern's id. */
internal fun shown(days: Map<LocalDate, String>, blanks: Blanks = Blanks.Unentered, id: String = ORIGINAL_CALENDAR, named: Boolean = false) =
  ShownCalendar(
    KeptCalendar(id, Calendar.newBuilder().setName(id).build()),
    named,
    OwnCalendar(listOf(pattern("off", off = true), pattern("day", off = false)), days.mapValues { OwnDay(it.value) }, emptyList(), blanks = blanks),
  )

internal fun member(id: String, vararg calendars: ShownCalendar, style: String = "", fill: Boolean = true) =
  GroupMember(id, id, photoId = "", markStyle = style, markFill = fill, calendars = calendars.toList())

internal fun member(id: String, days: Map<LocalDate, String>, style: String = "", fill: Boolean = true, blanks: Blanks = Blanks.Unentered) =
  member(id, shown(days, blanks), style = style, fill = fill)

class GroupDaysTest {
  @Test
  fun aDayEveryoneIsOffIsTogether() {
    val members = listOf(member("a", mapOf(saturday to "off", sunday to "day")), member("b", mapOf(saturday to "off", sunday to "off")))

    assertEquals(Together(listOf(saturday), unsure = false), groupDays(members, saturday, sunday).together)
  }

  @Test
  fun aDaySomeoneHasNotEnteredLeavesItUnsure() {
    val members = listOf(member("a", mapOf(saturday to "off")), member("b", emptyMap()))

    assertEquals(Together(emptyList(), unsure = true), groupDays(members, saturday, saturday).together)
  }

  @Test
  fun onePersonsDaysOffAreNotShared() {
    assertEquals(Together(emptyList(), unsure = false), groupDays(listOf(member("a", mapOf(saturday to "off"))), saturday, saturday).together)
  }

  @Test
  fun aMembersBlankDayOffIsOffAndSaidSo() {
    val friday = saturday.minusDays(1)
    val monday = sunday.plusDays(1)
    // Off on blank days, between Friday's and Monday's 日勤.
    val partTimer = member("a", mapOf(friday to "day", monday to "day"), blanks = Blanks.Off)
    val members = listOf(partTimer, member("b", mapOf(saturday to "off", sunday to "day")))
    val days = groupDays(members, saturday, sunday)

    assertEquals(Together(listOf(saturday), unsure = false), days.together)
    assertEquals(Blanks.Off, days.blank(members.rows[0], saturday))
    assertEquals(null, days.blank(members.rows[1], saturday))
    assertEquals(true, days.off(partTimer, saturday))
    assertEquals("a：休み", spokenShift("a", null, null, words, Blanks.Off))
  }

  @Test
  fun aMemberWhoseCalendarIsOfPlansIsLeftOutAndSaysNothing() {
    val plans = member("a", mapOf(saturday to "day"), blanks = Blanks.None)
    val days = groupDays(listOf(plans, member("b", mapOf(saturday to "off")), member("c", mapOf(saturday to "off", sunday to "off"))), saturday, sunday)

    assertEquals(Together(listOf(saturday), unsure = true), days.together)
    assertEquals(Blanks.None, days.blank(listOf(plans).rows.single(), sunday))
    assertEquals(false, days.off(plans, sunday))
    assertEquals(null, spokenShift("a", null, null, words, Blanks.None))
  }

  @Test
  fun someoneWithTwoJobsIsOffWhenBothAreAndCountsAsOneMember() {
    val twoJobs = member("a", shown(mapOf(saturday to "off", sunday to "off")), shown(mapOf(saturday to "off", sunday to "day"), id = "baito", named = true))
    val both = groupDays(listOf(twoJobs, member("b", mapOf(saturday to "off", sunday to "off"))), saturday, sunday)

    assertEquals(Together(listOf(saturday), unsure = false), both.together)
    assertEquals(listOf(true, false), listOf(saturday, sunday).map { both.off(twoJobs, it) })
    assertEquals(Together(emptyList(), unsure = false), groupDays(listOf(twoJobs), saturday, sunday).together)
  }

  @Test
  fun plansBesideShiftsAreARowThatHasNoSayInDaysOff() {
    val a = member("a", shown(mapOf(saturday to "off")), shown(mapOf(saturday to "day"), Blanks.None, id = "推し活", named = true))
    val members = listOf(a, member("looks"), member("b", mapOf(saturday to "off")))
    val days = groupDays(members, saturday, saturday)

    assertEquals(listOf("a/", "a/推し活", "b/"), members.rows.map { it.key })
    assertEquals(Together(listOf(saturday), unsure = false), days.together)
    assertEquals(listOf("off", "day", "off"), members.rows.map { days.shift(it, saturday)?.pattern?.id })
    assertEquals(true, days.off(a, saturday))
    // Someone who only looks is neither off nor waited on.
    assertEquals(false, days.off(members[1], saturday))
  }

  @Test
  fun withOnlyOneMemberLeftInNoDayIsShared() {
    val members = listOf(member("a", emptyMap(), blanks = Blanks.None), member("b", mapOf(saturday to "off")))

    assertEquals(Together(emptyList(), unsure = false), groupDays(members, saturday, saturday).together)
  }

  @Test
  fun aMembersLegendListsShiftsByStartThenThoseWithoutHoursThenDaysOff() {
    fun timed(id: String, start: String) = pattern(id, off = false).copy(start = start, end = "23:00")
    val patterns = listOf(pattern("休み", off = true), pattern("研修", off = false), timed("夜勤", "17:00"), timed("日勤", "09:00"))

    assertEquals(listOf("日勤", "夜勤", "研修", "休み"), legendPatterns(OwnCalendar(patterns, emptyMap(), emptyList())).map { it.name })
  }

  @Test
  fun aGroupOfUpToFourIsNamedUpToSevenMarkedAndBiggerScrollsSideways() {
    assertEquals(
      listOf(DayRowsDensity.Names, DayRowsDensity.Names, DayRowsDensity.Marks, DayRowsDensity.Marks, DayRowsDensity.Scroll),
      listOf(1, 4, 5, 7, 8).map(DayRowsDensity::of),
    )
  }

  @Test
  fun eachMembersMarksAreDrawnInTheirOwnShapeWithTheViewersColors() {
    val viewer = Look(style = MarkStyle.Icon, fill = true, colored = false)

    assertEquals(Look(MarkStyle.Badge, fill = false, colored = false), viewer.drawing(member("a", emptyMap(), style = "badge", fill = false)))
    // Before theirs is known, the app's default, filled icons, whatever the viewer's.
    assertEquals(
      Look(MarkStyle.Icon, fill = true, colored = false),
      Look(MarkStyle.Emoji, fill = false, colored = false).drawing(member("a", emptyMap())),
    )
  }

  private val words = ShiftWords(unentered = "未入力", blankOff = "休み", early = "早出", late = "残業", moved = "時間変更")

  private fun spoken(shift: JsonObject): String? {
    val change = shift["change"]?.takeUnless { it is JsonNull }?.jsonObject
    return spokenShift(
      shift.string("member")!!,
      shift.string("pattern"),
      change?.let { TimeChange(it.getValue("early").jsonPrimitive.boolean, it.getValue("late").jsonPrimitive.boolean) },
      words,
    )
  }

  @Test
  fun aMembersDayIsReadWithItsShiftAndMovedHours() {
    for (case in vectors("spoken-days", "shifts")) assertEquals(case.name(), case.string("expected"), spoken(case))
  }

  @Test
  fun aGroupsDayLeavesOutACalendarWithNothingToSay() {
    val shifts = listOf(spokenShift("けんた", "日勤", null, words), spokenShift("推し活、けんた", null, null, words, Blanks.None), spokenShift("あや", null, null, words))

    assertEquals("10月24日、けんた：日勤、あや：未入力", spokenGroupDay("10月24日", null, shifts))
  }

  @Test
  fun aGroupsDayIsReadWithWhoHasWhichShift() {
    for (case in vectors("spoken-days", "groupDays")) {
      val day = LocalDate.parse(case.string("day"))
      val today = LocalDate.parse(case.string("today"))
      val read =
        spokenGroupDay(
          day.spokenText("今日".takeIf { day == today }, case.string("holiday"), now = today),
          "みんな休み".takeIf { case.getValue("together").jsonPrimitive.boolean },
          case.getValue("shifts").jsonArray.map { spoken(it.jsonObject) },
        )
      assertEquals(case.name(), case.string("expected"), read)
    }
  }
}
