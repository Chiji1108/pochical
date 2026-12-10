package app.pochical.calendar

import app.pochical.kit.CalendarId
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertContentDescriptionContains
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.hasAnyChild
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeLeft
import app.pochical.DayOpening
import app.pochical.DeviceSettingsState
import app.pochical.LocalDeviceSettings
import app.pochical.PochicalTheme
import app.pochical.RootPage
import app.pochical.design.ReadyPatterns
import app.pochical.kit.Blanks
import app.pochical.kit.ChosenPeriod
import app.pochical.kit.DeviceSettings
import app.pochical.kit.ShiftPeriod
import app.pochical.kit.pageHolding
import app.pochical.notifications.LocalNotificationAsking
import app.pochical.notifications.NotificationAsking
import app.pochical.v1.pattern
import androidx.compose.ui.test.hasClickAction
import java.time.LocalDate
import java.time.YearMonth
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
// A phone's screen, so a day's detail shows whole under its week.
@Config(qualifiers = "w411dp-h891dp")
class CalendarScreenTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  private val today = LocalDate.now()
  private val test = sampleDays(today)
  private val days = test.days

  @After fun close() = test.close()
  private val opened = mutableListOf<RootPage>()
  private var tabBarHidden = false

  /** The question whether the app may notify, which the calendar may not put here. */
  private val asking = NotificationAsking(mutableStateOf(NotificationAsking.Asked(mayAsk = false, asked = false))) {}

  /** The day a link asks to open, as the navigator holds it. */
  private var opening by mutableStateOf<DayOpening?>(null)

  private fun show(settings: DeviceSettings = DeviceSettings()) {
    compose.setContent {
      CompositionLocalProvider(
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
        LocalOwnDays provides days,
        LocalNotificationAsking provides asking,
      ) {
        PochicalTheme(settings) {
          CalendarScreen(open = { opened += it }, hidesTabBar = { tabBarHidden = it }, closePane = {}, opening = opening, onOpening = { opening = null })
        }
      }
    }
  }

  private fun heading(month: YearMonth) = month.yearMonthText

  @Test
  fun aLinkedDayOpensOverADayRestoredOpen() {
    val settings = DeviceSettings()
    val restoration = StateRestorationTester(compose)
    restoration.setContent {
      CompositionLocalProvider(
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
        LocalOwnDays provides days,
        LocalNotificationAsking provides asking,
      ) {
        PochicalTheme(settings) {
          CalendarScreen(open = { opened += it }, hidesTabBar = { tabBarHidden = it }, closePane = {}, opening = opening, onOpening = { opening = null })
        }
      }
    }
    tap(today.withDayOfMonth(8))
    // Made again with the day open: its week shows, and the month's pages are not laid out.
    restoration.emulateSavedInstanceStateRestore()
    val linked = today.plusMonths(2).withDayOfMonth(3)
    opening = DayOpening(linked, CalendarId.original)
    compose.waitForIdle()
    assertNull("the link is taken", opening)
    compose.onNodeWithText(linked.fullText).assertIsDisplayed()
    back()
    compose.onNodeWithContentDescription(heading(YearMonth.from(linked))).assertIsDisplayed()
  }

  /** Taps `day`'s cell on the month shown. */
  private fun tap(day: LocalDate) {
    compose.onAllNodes(hasContentDescription("${day.monthDayText}(", substring = true)).onFirst().performClick()
    compose.waitForIdle()
  }

  private fun back() {
    compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
    compose.waitForIdle()
  }

  @Test
  fun opensOnThisMonthWithItsMemos() {
    show()
    compose.onNodeWithContentDescription(heading(YearMonth.from(today))).assertIsDisplayed()
    val memos =
      compose
        .onAllNodes(hasContentDescription("メモあり", substring = true))
        .fetchSemanticsNodes()
        .map { it.config[SemanticsProperties.ContentDescription].single() }
    // The sample's memos fall on the 8th and the 16th of this month.
    for (day in listOf(8, 16)) {
      assertTrue(memos.toString(), memos.any { it.contains("${today.monthValue}月${day}日(") })
    }
  }

  @Test
  fun aSwipeTurnsTheMonthAndThisMonthBringsItBack() {
    show()
    compose.onNodeWithText("今月").assertDoesNotExist()
    compose.onRoot().performTouchInput { swipeLeft() }
    compose.waitForIdle()
    compose.onNodeWithContentDescription(heading(YearMonth.from(today).plusMonths(1))).assertIsDisplayed()
    compose.onNodeWithText("今月").performClick()
    compose.waitForIdle()
    compose.onNodeWithContentDescription(heading(YearMonth.from(today))).assertIsDisplayed()
    compose.onNodeWithText("今月").assertDoesNotExist()
  }

  @Test
  fun aDayOpensUnderItsWeekAndABackClosesIt() {
    show()
    val day = today.withDayOfMonth(8)
    tap(day)
    assertTrue(tabBarHidden)
    compose.onNodeWithText(day.fullText).assertIsDisplayed()
    compose.onNodeWithText("棚卸し").assertIsDisplayed()
    compose.onNodeWithText("残業").assertIsDisplayed()
    back()
    assertEquals(false, tabBarHidden)
    compose.onNodeWithText(day.fullText).assertDoesNotExist()
  }

  @Test
  fun pullingTheWeekDownUnfoldsTheMonthWithoutPressingADay() {
    show()
    val day = today.withDayOfMonth(8)
    tap(day)
    compose
      .onAllNodes(hasContentDescription("${day.plusDays(1).monthDayText}(", substring = true))
      .onFirst()
      .performTouchInput { swipeDown(startY = centerY, endY = centerY + 1500f, durationMillis = 600) }
    compose.waitForIdle()
    assertEquals(false, tabBarHidden)
    compose.onNodeWithText(day.fullText).assertDoesNotExist()
    compose.onNodeWithText(day.plusDays(1).fullText).assertDoesNotExist()
  }

  @Test
  fun theNextAndPreviousDayGoPastTheWeeksEnd() {
    show()
    val day = today.withDayOfMonth(8)
    tap(day)
    repeat(7) { compose.onNodeWithContentDescription("次の日").performClick() }
    compose.waitForIdle()
    compose.onNodeWithText(day.plusDays(7).fullText).assertIsDisplayed()
    compose.onNodeWithContentDescription("前の日").performClick()
    compose.waitForIdle()
    compose.onNodeWithText(day.plusDays(6).fullText).assertIsDisplayed()
  }

  @Test
  fun aMemoIsKeptAsItsDayCloses() {
    show()
    val day = today.withDayOfMonth(20)
    tap(day)
    compose.onNode(hasSetTextAction()).performTextReplacement("早めに出る")
    compose.waitForIdle()
    // Not on each letter: only as the day closes. Edits land in the order they are made, so a memo
    // shown on another day after it shows that nothing was written before.
    val other = today.withDayOfMonth(1).minusMonths(1)
    days.setNote(other, "先月")
    assertNull(test.awaitCalendar(compose) { it.note(other) != null }.note(day))
    compose.onNodeWithContentDescription("閉じる").performClick()
    compose.waitForIdle()
    assertEquals("早めに出る", test.awaitCalendar(compose) { it.note(day) != null }.note(day))
  }

  @Test
  fun aMemoArrivingWhileItsDayIsOpenShowsAndStays() {
    show()
    val day = today.withDayOfMonth(20)
    tap(day)
    days.setNote(day, "歯医者")
    test.awaitCalendar(compose) { it.note(day) != null }
    compose.waitForIdle()
    compose.onNode(hasSetTextAction()).assertTextContains("歯医者")
    compose.onNodeWithContentDescription("閉じる").performClick()
    compose.waitForIdle()
    val other = today.withDayOfMonth(1).minusMonths(1)
    days.setNote(other, "先月")
    assertEquals("歯医者", test.awaitCalendar(compose) { it.note(other) != null }.note(day))
  }

  /**
   * spec/calendar.md, The shift period: each calendar pages by its own シフトの期間 over the
   * account's of before, and a calendar of plans by the month.
   */
  @Test
  fun eachCalendarPagesByItsOwnPeriod() {
    runBlocking { test.edits.setPeriod(CalendarId.original, ShiftPeriod(20)) }
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    test.awaitCalendar(compose) { it.period(ShiftPeriod()) == ShiftPeriod(20) }
    show(DeviceSettings(chosenPeriod = ChosenPeriod(15)))
    compose.onNodeWithContentDescription(ShiftPeriod(20).pageHolding(today).title(english = false)).assertIsDisplayed()

    // The page holding today goes to the other's holding it, and back.
    days.show(other)
    test.awaitCalendar(compose) { it.id == other }
    compose.waitForIdle()
    compose.onNodeWithContentDescription(heading(YearMonth.from(today))).assertIsDisplayed()
    days.show(CalendarId.original)
    test.awaitCalendar(compose) { it.id == CalendarId.original }
    compose.waitForIdle()
    compose.onNodeWithContentDescription(ShiftPeriod(20).pageHolding(today).title(english = false)).assertIsDisplayed()
  }

  /** spec/calendar.md, The shift period: another calendar shown, of another period, keeps the month shown. */
  @Test
  fun anotherCalendarOfAnotherPeriodKeepsTheMonthShown() {
    runBlocking { test.edits.setPeriod(CalendarId.original, ShiftPeriod(20)) }
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    test.awaitCalendar(compose) { it.period(ShiftPeriod()) == ShiftPeriod(20) }
    show()
    // Two pages on from the month the screen opened on.
    compose.onNode(hasScrollToIndexAction()).performScrollToIndex(122)
    compose.waitForIdle()

    days.show(other)
    test.awaitCalendar(compose) { it.id == other }
    compose.waitForIdle()
    compose.onNodeWithContentDescription(heading(YearMonth.from(today).plusMonths(2))).assertIsDisplayed()
  }

  /**
   * spec/calendar.md, Calendars: the day open is of the calendar it opened on; another shown in its
   * place closes it, a dialog of it with it, and nothing is written in the other.
   */
  @Test
  fun anotherCalendarShownClosesTheDayOpenAndItsDialog() {
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    show()
    val day = today.withDayOfMonth(8)
    tap(day)
    compose.onAllNodes(hasText(":", substring = true) and hasClickAction()).onFirst().performClick()
    compose.onNodeWithText("OK").assertIsDisplayed()

    days.show(other)
    test.awaitCalendar(compose) { it.id == other }
    compose.waitForIdle()
    compose.onNodeWithText("OK").assertDoesNotExist()
    compose.onNodeWithText(day.fullText).assertDoesNotExist()
    assertTrue(days.calendar.value.shown(day, day).isEmpty())
  }

  /** Turns [names] on or off in the calendar menu, which stays open. */
  private fun check(vararg names: String) {
    compose.onNode(hasContentDescription("カレンダー:", substring = true)).performClick()
    for (name in names) {
      val on = compose.onNode(hasText(name) and isToggleable()).fetchSemanticsNode().config[SemanticsProperties.ToggleableState]
      compose.onNode(hasText(name) and isToggleable()).performClick()
      compose.waitUntil(5_000) {
        compose.onNode(hasText(name) and isToggleable()).fetchSemanticsNode().config[SemanticsProperties.ToggleableState] != on
      }
    }
    compose.onNodeWithText("カレンダーを編集…").assertIsDisplayed()
  }

  /**
   * spec/calendar.md, Calendars: Side by side: two checked in the menu are a month's table to look
   * over, by the month whatever their シフトの期間, and a tap on a name shows that calendar alone, the
   * month shown kept there and back.
   */
  @Test
  fun twoCalendarsCheckedAreAMonthsTableAndATapOnANameShowsItAlone() {
    runBlocking { test.edits.setPeriod(CalendarId.original, ShiftPeriod(20)) }
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    test.awaitCalendar(compose) { it.period(ShiftPeriod()) == ShiftPeriod(20) }
    show()
    compose.onNode(hasScrollToIndexAction()).performScrollToIndex(122)
    compose.waitForIdle()
    val month = YearMonth.from(today).plusMonths(2)
    days.enter(CalendarId.original, month.atDay(2), "day")
    days.enter(CalendarId.original, month.atDay(3), null)

    check("推し活")
    compose.onNodeWithContentDescription("カレンダー: シフト、推し活").assertIsDisplayed()
    compose.onNodeWithContentDescription(heading(month)).assertIsDisplayed()
    // A day's row as a group's is read: each calendar's shift, a blank day as it means there, one of plans left out.
    fun row(day: Int) = compose.onNodeWithContentDescription("${month.atDay(day).spokenText(null, month.atDay(day).holidayName(holidayCountry()))}、", substring = true)
    compose.waitUntil(5_000) { runCatching { row(2).assertContentDescriptionContains("、シフト：日勤", substring = true) }.isSuccess }
    row(3).assertContentDescriptionContains("、シフト：未入力", substring = true).assert(hasContentDescription("推し活", substring = true).not()).assertHasNoClickAction()
    // To look over: nothing entered, counted or saved from it.
    for (gone in listOf("ポチポチ入力", "お休み")) compose.onNode(hasText(gone, substring = true)).assertDoesNotExist()
    compose.onNodeWithContentDescription("この月のシフトを保存").assertDoesNotExist()
    assertEquals(false, tabBarHidden)

    // Months turn by swiping under the same heading.
    row(3).performTouchInput { swipeLeft() }
    compose.waitForIdle()
    compose.onNodeWithContentDescription(heading(month.plusMonths(1))).assertIsDisplayed()

    // The name over its column, not the menu's.
    compose.onNode(hasText("推し活") and isToggleable().not()).performClick()
    test.awaitCalendar(compose) { it.id == other }
    compose.onNodeWithText("ポチポチ入力").assertIsDisplayed()
    compose.onNodeWithContentDescription(heading(month.plusMonths(1))).assertIsDisplayed()
    compose.onNodeWithContentDescription("カレンダー: 推し活").assertIsDisplayed()
  }

  /**
   * spec/calendar.md, Calendars: Side by side: this month's table opens with today in sight, 今月
   * brings it back so however it was scrolled, and another month's opens from its 1st. On a screen
   * too short for a month's rows.
   */
  @Test
  @Config(qualifiers = "w411dp-h560dp")
  fun thisMonthsTableOpensWithTodayInSight() {
    runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) }
    show()
    compose.waitUntil(5_000) { days.calendars.value.size == 2 }
    fun row(day: LocalDate) = hasContentDescription("${day.spokenText("今日".takeIf { day == today }, day.holidayName(holidayCountry()))}、シフト：", substring = true)
    check("推し活")
    compose.onNode(row(today)).assertIsDisplayed()

    // The end of the month today is further from.
    val away = if (today.dayOfMonth > 15) 0 else today.lengthOfMonth() - 1
    compose.onNode(hasScrollToIndexAction() and hasAnyChild(row(today))).performScrollToIndex(away)
    compose.waitForIdle()
    compose.onNode(row(today)).assertIsNotDisplayed()
    compose.onNode(row(today.withDayOfMonth(away + 1))).performTouchInput { swipeLeft() }
    compose.waitForIdle()
    compose.onNode(row(today.plusMonths(1).withDayOfMonth(1))).assertIsDisplayed()

    compose.onNodeWithText("今月").performClick()
    compose.waitForIdle()
    compose.onNodeWithContentDescription(heading(YearMonth.from(today))).assertIsDisplayed()
    compose.onNode(row(today)).assertIsDisplayed()
  }

  /** spec/calendar.md, Calendars: the last calendar on stays on, and one deleted leaves the table, the month again once one is left. */
  @Test
  fun theLastCalendarStaysOnAndADeletedOneLeavesTheTable() {
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    show()
    compose.waitUntil(5_000) { days.calendars.value.size == 2 }
    compose.onNodeWithContentDescription("カレンダー: シフト").performClick()
    compose.onNode(hasText("シフト") and isToggleable()).performClick().assertIsOn()
    check("推し活")
    compose.onNodeWithText("ポチポチ入力").assertDoesNotExist()

    days.deleteCalendar(other)
    compose.waitUntil(5_000) { days.shown.value.size == 1 }
    compose.onNodeWithText("ポチポチ入力").assertIsDisplayed()
  }

  /** spec/calendar.md, Calendars: a link's calendar is shown alone, its day opened once it is. */
  @Test
  fun aLinkedDayWaitsForItsCalendarToBeShownAlone() {
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    compose.waitUntil(5_000) { days.calendars.value.size == 2 }
    days.check(other)
    compose.waitUntil(5_000) { days.shown.value.size == 2 }
    show()
    val linked = today.withDayOfMonth(12)
    opening = DayOpening(linked, CalendarId.original)
    compose.waitForIdle()
    assertEquals(DayOpening(linked, CalendarId.original), opening)

    days.show(CalendarId.original)
    compose.waitUntil(5_000) { opening == null }
    compose.onNodeWithText(linked.fullText).assertIsDisplayed()
  }

  @Test
  fun clearingAShiftWithItsOwnHoursAsksFirstAndKeepsTheMemo() {
    show()
    val day = today.withDayOfMonth(8)
    tap(day)
    compose.onNodeWithText("この日のシフトを消す").performClick()
    compose.onNodeWithText("時間の変更も消えます。").assertIsDisplayed()
    compose.onNodeWithText("消す").performClick()
    compose.waitForIdle()
    val calendar = test.awaitCalendar(compose) { it.shown(day, day).isEmpty() }
    assertEquals("棚卸し", calendar.note(day))
  }

  @Test
  fun thisWeekComesBackFromADayAtEitherEndOfTheMonths() {
    show()
    for (page in listOf(0, 240)) {
      compose.onNode(hasScrollToIndexAction()).performScrollToIndex(page)
      compose.waitForIdle()
      val month = YearMonth.from(today).plusMonths(page - 120L)
      val day = if (page == 0) month.atDay(1) else month.atEndOfMonth()
      tap(day)
      compose.onNodeWithText(day.fullText).assertIsDisplayed()
      compose.onNodeWithText("今週").performClick()
      compose.waitForIdle()
      compose.onNodeWithText(today.fullText).assertIsDisplayed()
      back()
    }
  }

  @Test
  fun theShiftOpensItsOwnPageForTheDay() {
    show()
    val day = today.withDayOfMonth(8)
    tap(day)
    compose.onNodeWithText("シフト").performClick()
    assertEquals(listOf<RootPage>(RootPage.ShiftChoice(CalendarId.original, day.toString())), opened)
  }

  private fun startEntering() {
    compose.onNodeWithText("ポチポチ入力").performClick()
    compose.waitForIdle()
  }

  /** What the tray says, which a screen reader hears as it changes. */
  private fun traySays(words: String) = compose.onNodeWithContentDescription(words).assertIsDisplayed()

  @Test
  fun aNightShiftEnteredFillsItsNextDayAndMovesPastIt() {
    show()
    startEntering()
    assertTrue(tabBarHidden)
    // A day in the middle of the month, which no page beside it shows too.
    val night = today.withDayOfMonth(10)
    tap(night)
    traySays("入力する日付：${night.monthDayText}")
    compose.onNodeWithText("夜勤").performClick()
    compose.waitForIdle()
    val after = night.plusDays(1)
    val calendar = test.awaitCalendar(compose) { it.shown(night, after)[night]?.shift == "night" }
    assertEquals("after", calendar.shown(after, after)[after]?.shift)
    traySays("${night.monthDayText}、夜勤を入力しました。翌日は明けです。${night.dayOfMonth + 2}日を選択中")
  }

  @Test
  fun theKeysStayOnTheirPageAsDaysAreEntered() {
    // Seven more than the sample's four: a second page of keys.
    runBlocking {
      for (number in 1..7) {
        test.edits.savePattern(CalendarId.original, "extra$number", pattern {
          name = "追加$number"
          emoji = "⭐️"
          symbol = "追"
          icon = "star"
        })
      }
    }
    test.awaitCalendar(compose) { it.patterns.size == 11 }
    show()
    startEntering()
    // Further than the key itself, which is narrower than half a page.
    compose.onNodeWithText("日勤").performTouchInput { swipe(centerRight, Offset(centerX - width * 5, centerY)) }
    compose.waitForIdle()
    compose.onNodeWithText("追加7").assertIsDisplayed()
    val day = today.withDayOfMonth(10)
    tap(day)
    repeat(3) {
      compose.onNodeWithText("追加7").performClick()
      compose.waitForIdle()
    }
    compose.onNodeWithText("追加7").assertIsDisplayed()
    traySays("${day.plusDays(2).monthDayText}、追加7を入力しました。${day.plusDays(3).dayText}を選択中")
  }

  /** spec/calendar.md, Calendars: ポチポチ入力 offers no other calendar while it is entering. */
  @Test
  fun enteringOffersNoOtherCalendar() {
    show()
    val button = hasContentDescription("カレンダー:", substring = true)
    compose.onNode(button).assertIsDisplayed()
    startEntering()
    compose.onNode(button).assertDoesNotExist()
    back()
    compose.onNode(button).assertIsDisplayed()
  }

  /**
   * spec/widgets.md, Opening the app: a link to a day of another calendar while entering waits for
   * that calendar to show, which ends entering first, then opens the day.
   */
  @Test
  fun aLinkToAnotherCalendarEndsEnteringAndOpensItsDay() {
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    show()
    startEntering()
    val linked = today.withDayOfMonth(12)
    opening = DayOpening(linked, other)
    compose.waitForIdle()
    assertEquals("waits for its calendar", DayOpening(linked, other), opening)
    assertTrue(tabBarHidden)

    days.show(other)
    compose.waitUntil(5_000) { opening == null }
    compose.onNodeWithText(linked.fullText).assertIsDisplayed()
    back()
    compose.onNodeWithText("ポチポチ入力").assertIsDisplayed()
  }

  @Test
  fun aBackEndsEntering() {
    show()
    startEntering()
    back()
    assertEquals(false, tabBarHidden)
    compose.onNodeWithText("ポチポチ入力").assertIsDisplayed()
  }

  @Test
  fun entersOnTheMonthsLastDayUntilDone() {
    show()
    startEntering()
    val last = YearMonth.from(today).atEndOfMonth()
    tap(last)
    compose.onNodeWithText("日勤").performClick()
    compose.waitForIdle()
    traySays("${last.monthDayText}、日勤を入力しました。月末です。入力が終わったら完了を押してください")
    compose.onNodeWithText("翌日へ").assertIsNotEnabled()
  }

  @Test
  fun doneAsksAboutTheBlankDaysAndFillsThemWithADayOff() {
    show()
    startEntering()
    // Days in the middle of the month, which no page beside it shows too.
    val blanks = listOf(today.withDayOfMonth(12), today.withDayOfMonth(14))
    for (day in blanks) {
      tap(day)
      compose.onNodeWithText("消す").performClick()
    }
    // At once, as a person taps it: 完了 counts the keys whose days the calendar may not show yet.
    compose.onNodeWithText("完了").performClick()
    compose.waitForIdle()
    assertEquals(false, tabBarHidden)
    compose.onNodeWithText("この2日はお休みですか？").assertIsDisplayed()
    compose.onNodeWithText("休みにする").performClick()
    compose.waitForIdle()
    val calendar = test.awaitCalendar(compose) { calendar -> blanks.all { calendar.shown(it, it).isNotEmpty() } }
    assertEquals(listOf("off", "off"), blanks.map { calendar.shown(it, it).getValue(it).shift })
    compose.onNodeWithText("この2日はお休みですか？").assertDoesNotExist()
  }

  @Test
  fun alwaysOffLeavesTheBlankDaysBlankAndAsksNoMore() {
    show()
    startEntering()
    val blanks = listOf(today.withDayOfMonth(12), today.withDayOfMonth(14))
    for (day in blanks) {
      tap(day)
      compose.onNodeWithText("消す").performClick()
    }
    compose.onNodeWithText("完了").performClick()
    compose.waitForIdle()
    compose.onNodeWithText("入れていない日はいつも休み（次から聞かない）").performClick()
    compose.waitForIdle()
    val calendar = test.awaitCalendar(compose) { it.blanks == Blanks.Off }
    // Nothing filled: the days are blank, and off as they lie before the last day entered.
    assertEquals(listOf(Blanks.Off, Blanks.Off), blanks.map { if (calendar.shown(it, it).isEmpty()) calendar.blank(it) else null })
    compose.onAllNodes(hasText("お休みですか", substring = true)).assertCountEquals(0)
    // A screen reader says what the eye cannot tell from a day not entered.
    compose.onAllNodes(hasContentDescription("${blanks.first().monthDayText}(", substring = true)).onFirst()
      .assert(hasContentDescription("、休み", substring = true))

    // Asked no more.
    startEntering()
    tap(blanks.first())
    compose.onNodeWithText("翌日へ").performClick()
    compose.onNodeWithText("完了").performClick()
    compose.waitForIdle()
    compose.onAllNodes(hasText("お休みですか", substring = true)).assertCountEquals(0)
    assertEquals(false, tabBarHidden)
  }
}
