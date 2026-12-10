package app.pochical.calendar

import app.pochical.kit.ORIGINAL_CALENDAR
import androidx.room3.useReaderConnection
import app.pochical.kit.RepeatOrder
import app.pochical.design.PlanSet
import app.pochical.design.ReadyPatterns
import app.pochical.kit.ShiftTime
import app.pochical.kit.calendars
import app.pochical.kit.ownCalendar
import kotlinx.coroutines.flow.flowOf
import app.pochical.v1.pattern
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SyncedDaysTest {
  private val test = TestDays()
  private val days = test.days
  private val day = LocalDate.parse("2026-10-20")

  /** 日勤 and 夜勤, and 日勤 every day from October. */
  @Before
  fun putPatterns() = runBlocking {
    test.edits.savePattern(ORIGINAL_CALENDAR, "day", markedPattern("日勤") { start = "09:00"; end = "18:00" })
    test.edits.savePattern(ORIGINAL_CALENDAR, "night", markedPattern("夜勤") { nextDay = "after" })
    test.edits.setRepeatOrders(ORIGINAL_CALENDAR, listOf(RepeatOrder(listOf("day"), LocalDate.parse("2026-10-01"), holidayCountry = "JP")))
    test.awaitCalendar { it.patterns.size == 2 && it.shown(day, day).isNotEmpty() }
    Unit
  }

  @After fun close() = test.close()

  @Test
  fun showsThePatternsInTheirOrderAndTheDaysTheOrderFills() {
    val calendar = days.calendar.value
    assertEquals(
      listOf(
        Pattern("day", "日勤", "star", "⭐️", "日", 0, ShiftTime("09:00", "18:00"), countsAsOff = false),
        Pattern("night", "夜勤", "star", "⭐️", "夜", 0, null, countsAsOff = false, nextDay = "after"),
      ),
      calendar.patterns,
    )
    assertEquals(DayEntry("day"), calendar.shown(day, day)[day])
  }

  /** spec/chat.md, Shifts changed: a finish of entering goes once the days changed since the last. */
  @Test
  fun aFinishOfEnteringIsSentOnlyAfterTheDaysChanged() = runBlocking {
    // The outbox's finishes, by their key (kit's OwnEdits.finishEntering).
    suspend fun finishes() =
      test.database.useReaderConnection { connection ->
        connection.usePrepared("SELECT COUNT(*) FROM outbox WHERE `key` LIKE 'entryFinished/%'") { it.step(); it.getLong(0) }
      }
    // Its orders, set up before, finished entering as they were saved.
    days.shownOnceWritten(ORIGINAL_CALENDAR, day, day)
    val before = finishes()
    days.finishEntering()
    days.enter(ORIGINAL_CALENDAR, day, "night")
    days.finishEntering()
    days.finishEntering()
    days.shownOnceWritten(ORIGINAL_CALENDAR, day, day)
    assertEquals(before + 1, finishes())
  }

  /** spec/calendar.md, Calendars: a calendar added is shown at once, and the page's edits go to it. */
  @Test
  fun aCalendarAddedIsShownAndTakesTheEditsUntilDeleted() = runBlocking {
    assertEquals(true, days.addCalendar("推し活", ReadyPatterns.planSets.first()))
    val made = checkNotNull(test.picked.value).single()
    val shown = test.awaitCalendar { it.id == made }
    assertEquals(ReadyPatterns.planSets.first().patterns.map { it.id }, shown.patterns.map { it.id })
    days.enter(made, day, "live")
    test.awaitCalendar { it.id == made && it.shown(day, day)[day]?.shift == "live" }
    // The calendar shown before keeps its own day.
    assertEquals("day", test.database.ownCalendar(ORIGINAL_CALENDAR).first().shown(day, day)[day]?.shift)

    // Deleted, it gives way to the first of the order.
    days.deleteCalendar(made)
    assertEquals(ORIGINAL_CALENDAR, test.awaitCalendar { it.id != made }.id)
  }

  /** spec/calendar.md, Calendars: a calendar of shifts is made with the job its questions gave, and shown. */
  @Test
  fun aCalendarOfShiftsIsMadeWithItsJobAndShown() = runBlocking {
    assertEquals(true, days.addCalendar("けんた", listOf("day", "night", "off"), listOf("day", "night", "off"), LocalDate.parse("2026-10-01"), null))
    val made = checkNotNull(test.picked.value).single()
    val shown = test.awaitCalendar { it.id == made && it.patterns.size == 3 }
    assertEquals("day", shown.shown(LocalDate.parse("2026-10-01"), LocalDate.parse("2026-10-01")).values.single().shift)
    assertEquals(true, days.holdsPatterns.value)
  }

  /**
   * spec/shortcuts.md and spec/widgets.md, Opening the app: the launcher's shortcuts show the first
   * calendar of shifts, and a link the calendar it names while it is kept.
   */
  @Test
  fun shortcutsShowTheFirstCalendarOfShiftsAndALinkItsKeptCalendar() = runBlocking {
    assertEquals(true, days.addCalendar("推し活", ReadyPatterns.planSets.first()))
    val plans = checkNotNull(test.picked.value).single()
    days.orderCalendars(listOf(plans, ORIGINAL_CALENDAR))
    test.awaitCalendar { it.id == plans }
    withTimeout(5_000) { days.calendars.first { it.firstOrNull()?.id == plans } }

    val fixed = days.showFixed()
    assertEquals(ORIGINAL_CALENDAR, fixed.id)
    assertEquals(listOf("day", "night"), fixed.patterns.map { it.id })
    assertEquals(listOf(ORIGINAL_CALENDAR), test.picked.value)

    // One not kept leaves the one shown; one kept is given once it is the one shown.
    assertEquals(ORIGINAL_CALENDAR, days.showKept("gone").id)
    assertEquals(listOf(ORIGINAL_CALENDAR), test.picked.value)
    assertEquals(ORIGINAL_CALENDAR, days.showKept(null).id)
    assertEquals(plans, days.showKept(plans).id)
    assertEquals(listOf(plans), test.picked.value)
    assertEquals(listOf(plans), days.shown.value.map { it.id })

    // With several side by side, the one a link names is shown alone, and with none named the first.
    days.check(ORIGINAL_CALENDAR)
    awaitShown(plans, ORIGINAL_CALENDAR)
    assertEquals(plans, days.showKept(null).id)
    assertEquals(listOf(plans), days.shown.value.map { it.id })
  }

  private suspend fun awaitShown(vararg ids: String) = withTimeout(5_000) { days.shown.first { shown -> shown.map { it.id } == ids.toList() } }

  /**
   * spec/calendar.md, Calendars: those checked are shown in the calendars' order, the first of them
   * the calendar shown, the last one on staying; one deleted goes from them.
   */
  @Test
  fun calendarsAreShownSideBySideInTheirOrder() = runBlocking {
    val plans = checkNotNull(test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()))
    val other = checkNotNull(test.edits.makeCalendar("けんた"))
    withTimeout(5_000) { days.calendars.first { it.size == 3 } }

    days.check(ORIGINAL_CALENDAR)
    assertEquals("the last one stays", listOf(ORIGINAL_CALENDAR), test.picked.value)
    days.check(other)
    days.check(plans)
    awaitShown(ORIGINAL_CALENDAR, plans, other)
    days.check(ORIGINAL_CALENDAR)
    awaitShown(plans, other)
    withTimeout(5_000) { days.calendar.first { it.id == plans } }

    days.deleteCalendar(plans)
    awaitShown(other)
    days.show(ORIGINAL_CALENDAR)
    awaitShown(ORIGINAL_CALENDAR)
    Unit
  }

  @Test
  fun onceReadTheCalendarHoldsWhatTheDeviceKeeps() = runBlocking {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val opened = SyncedDays(test.database, test.edits, test.database.calendars(), flowOf(null), {}, scope)
    opened.awaitRead()
    assertEquals(listOf("day", "night"), opened.calendar.value.patterns.map { it.id })
    scope.cancel()
  }

  @Test
  fun aDayNotingSomeoneJustAddedShowsTheirName() {
    val coworker = days.addCoworker("佐藤")
    days.set(ORIGINAL_CALENDAR, day, DayEntry("day", people = listOf(coworker.id)))
    // Read with the days in one transaction: the day naming them never shows before they do.
    val calendar = test.awaitCalendar { it.shown(day, day)[day]?.people?.isNotEmpty() == true }
    assertEquals(listOf(coworker), calendar.coworkers)
  }

  @Test
  fun anEntryAndAMemoShowOnTheirDayAlone() {
    days.set(ORIGINAL_CALENDAR, day, DayEntry("night", end = "10:00"))
    days.setNote(ORIGINAL_CALENDAR, day, "早めに出る")
    val calendar = test.awaitCalendar { it.note(day) != null }
    assertEquals(DayEntry("night", end = "10:00"), calendar.shown(day, day)[day])
    assertEquals("早めに出る", calendar.note(day))
    assertEquals(mapOf(day.minusDays(1) to DayEntry("day"), day.plusDays(1) to DayEntry("day")), calendar.shown(day.minusDays(1), day.plusDays(1)) - day)
    days.setNote(ORIGINAL_CALENDAR, day, "")
    assertNull(test.awaitCalendar { it.note(day) == null }.note(day))
  }

  @Test
  fun aClearedDayShowsNothingAndKeepsItsMemo() {
    days.setNote(ORIGINAL_CALENDAR, day, "研修")
    days.set(ORIGINAL_CALENDAR, day, null)
    val calendar = test.awaitCalendar { it.shown(day, day).isEmpty() }
    assertEquals("研修", calendar.note(day))
  }

  @Test
  fun aDayOfAPatternNotAmongThePatternsShowsNothing() {
    days.set(ORIGINAL_CALENDAR, day, DayEntry("duty"))
    days.setNote(ORIGINAL_CALENDAR, day, "研修")
    assertNull(test.awaitCalendar { it.note(day) != null }.shown(day, day)[day])
  }

  @Test
  fun someoneAddedFromADayIsOnItAndAtTheEndOfTheList() {
    val first = days.addCoworker("佐藤")
    val second = days.addCoworker("鈴木")
    days.set(ORIGINAL_CALENDAR, day, DayEntry("day", people = listOf(second.id)))
    val calendar = test.awaitCalendar { it.coworkers.size == 2 && it.shown(day, day)[day]?.people?.isNotEmpty() == true }
    assertEquals(listOf(first, second), calendar.coworkers)
    assertEquals(DayEntry("day", people = listOf(second.id)), calendar.shown(day, day)[day])
  }

  @Test
  fun editsLandInTheOrderTheyWereMade() {
    val a = days.addCoworker("佐藤")
    val b = days.addCoworker("鈴木")
    days.set(ORIGINAL_CALENDAR, day, DayEntry("night", people = listOf(a.id)))
    days.set(ORIGINAL_CALENDAR, day, DayEntry("night", people = listOf(a.id, b.id)))
    days.setNote(ORIGINAL_CALENDAR, day, "done")
    val calendar = test.awaitCalendar { it.note(day) == "done" }
    assertEquals(DayEntry("night", people = listOf(a.id, b.id)), calendar.shown(day, day)[day])
  }
}
