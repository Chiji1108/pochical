package app.pochical.calendar

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import app.pochical.DeviceSettingsState
import app.pochical.LocalDeviceSettings
import app.pochical.PochicalTheme
import app.pochical.RootPage
import app.pochical.design.ReadyPatterns
import app.pochical.kit.DeviceSettings
import app.pochical.notifications.LocalNotificationAsking
import app.pochical.notifications.NotificationAsking
import java.time.LocalDate
import java.time.YearMonth
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The calendar on a wide window: the month never folds and the day stands in a pane beside it (spec/calendar.md, On a wide screen). */
@RunWith(RobolectricTestRunner::class)
// A tablet on its side, an expanded width.
@Config(qualifiers = "w1280dp-h800dp")
class WideCalendarTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  private val today = LocalDate.now()
  private val test = sampleDays(today)
  private val days = test.days
  private val opened = mutableListOf<RootPage>()
  private var tabBarHidden = false
  private val asking = NotificationAsking(mutableStateOf(NotificationAsking.Asked(mayAsk = false, asked = false))) {}

  @After fun close() = test.close()

  private fun show() {
    val settings = DeviceSettings()
    compose.setContent {
      CompositionLocalProvider(
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
        LocalOwnDays provides days,
        LocalNotificationAsking provides asking,
      ) {
        PochicalTheme(settings) { CalendarScreen(open = { opened += it }, hidesTabBar = { tabBarHidden = it }, closePane = {}) }
      }
    }
  }

  private fun tap(day: LocalDate) {
    compose.onAllNodes(hasContentDescription("${day.monthDayText}(", substring = true)).onFirst().performClick()
    compose.waitForIdle()
  }

  private fun back() {
    compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
    compose.waitForIdle()
  }

  @Test
  fun todaysDetailStandsBesideTheMonthWithoutATap() {
    show()
    compose.onNodeWithContentDescription(YearMonth.from(today).yearMonthText).assertIsDisplayed()
    compose.onNodeWithText(today.fullText).assertIsDisplayed()
    compose.onNodeWithText("ポチポチ入力").assertIsDisplayed()
    // Always there: no ×, and the rail stays.
    compose.onNodeWithContentDescription("閉じる").assertDoesNotExist()
    assertEquals(false, tabBarHidden)
  }

  /** spec/calendar.md, Calendars: Side by side: the table takes the whole page, with no day beside it. */
  @Test
  fun severalCalendarsTakeTheWholePage() {
    val other = checkNotNull(runBlocking { test.edits.makeCalendar("推し活", ReadyPatterns.planSets.first()) })
    show()
    compose.waitUntil(5_000) { days.calendars.value.size == 2 }
    tap(today.withDayOfMonth(if (today.dayOfMonth == 8) 9 else 8))
    days.check(other)
    compose.waitUntil(5_000) { days.shown.value.size == 2 }
    compose.waitForIdle()
    compose.onNodeWithText(today.fullText).assertDoesNotExist()
    compose.onNodeWithText("ポチポチ入力").assertDoesNotExist()
    compose.onNodeWithContentDescription(YearMonth.from(today).yearMonthText).assertIsDisplayed()

    // One again, the day opened before is closed: today's stands beside the month.
    days.show(other)
    compose.waitUntil(5_000) { days.shown.value.size == 1 }
    compose.onNodeWithText(today.fullText).assertIsDisplayed()
  }

  @Test
  fun aDayOpensInThePaneAndABackGoesBackToToday() {
    show()
    val day = today.withDayOfMonth(if (today.dayOfMonth == 8) 9 else 8)
    tap(day)
    compose.onNodeWithText(day.fullText).assertIsDisplayed()
    // The month stays, unfolded, its heading the month's.
    compose.onNodeWithContentDescription(YearMonth.from(today).yearMonthText).assertIsDisplayed()
    assertEquals(false, tabBarHidden)
    back()
    compose.onNodeWithText(today.fullText).assertIsDisplayed()
    compose.onNodeWithText(day.fullText).assertDoesNotExist()
  }

  @Test
  fun enteringClosesTheDayOpenSoTheTrayStaysOnceNarrowed() {
    val settings = DeviceSettings()
    val restoration = StateRestorationTester(compose)
    restoration.setContent {
      CompositionLocalProvider(
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
        LocalOwnDays provides days,
        LocalNotificationAsking provides asking,
      ) {
        PochicalTheme(settings) { CalendarScreen(open = { opened += it }, hidesTabBar = { tabBarHidden = it }, closePane = {}) }
      }
    }
    val day = today.withDayOfMonth(if (today.dayOfMonth == 8) 9 else 8)
    tap(day)
    compose.onNodeWithText("ポチポチ入力").performClick()
    compose.waitForIdle()
    compose.onNodeWithText(day.fullText).assertDoesNotExist()
    // Made again, as a window narrowed is: entering is all that is kept, so a phone's layout shows
    // its tray rather than a day's detail, and a back ends entering.
    restoration.emulateSavedInstanceStateRestore()
    compose.waitForIdle()
    compose.onNodeWithText("完了").assertIsDisplayed()
    compose.onNodeWithText("翌日へ").assertIsDisplayed()
    compose.onNodeWithText(day.fullText).assertDoesNotExist()
    back()
    compose.onNodeWithText("完了").assertDoesNotExist()
  }

  @Test
  fun aMemoBeingWrittenStaysBeingWrittenAsTheWindowNarrowsAndWidens() {
    val settings = DeviceSettings()
    val wide = IntSize(2560, 1600)
    var window by mutableStateOf(wide)
    compose.setContent {
      // The window resized as it runs, the activity not made again.
      val real = LocalWindowInfo.current
      val resized =
        object : WindowInfo by real {
          override val containerSize: IntSize
            get() = window
        }
      CompositionLocalProvider(
        LocalWindowInfo provides resized,
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
        LocalOwnDays provides days,
        LocalNotificationAsking provides asking,
      ) {
        PochicalTheme(settings) { CalendarScreen(open = { opened += it }, hidesTabBar = { tabBarHidden = it }, closePane = {}) }
      }
    }
    val density = compose.activity.resources.displayMetrics.density
    val day = today.withDayOfMonth(if (today.dayOfMonth == 8) 9 else 8)
    tap(day)
    compose.onNode(hasSetTextAction()).performClick()
    compose.onNode(hasSetTextAction()).performTextReplacement("書きかけ")
    compose.onNode(hasSetTextAction()).assertIsFocused()
    // Narrowed to a phone's width: the day folds into its week, the memo still being written.
    window = IntSize((411 * density).toInt(), (891 * density).toInt())
    compose.waitForIdle()
    compose.onNodeWithContentDescription("閉じる").assertIsDisplayed()
    compose.onNode(hasSetTextAction()).assertIsFocused().assertTextContains("書きかけ")
    // And widened again, back into the pane.
    window = wide
    compose.waitForIdle()
    compose.onNodeWithContentDescription("閉じる").assertDoesNotExist()
    compose.onNode(hasSetTextAction()).assertIsFocused().assertTextContains("書きかけ")
  }

  @Test
  fun theNextDayPastThePageTurnsToItsMonth() {
    show()
    val month = YearMonth.from(today)
    tap(month.atEndOfMonth())
    // The next month's first days are on this page's last week, faded; a week on, the page turns.
    repeat(7) {
      compose.onNodeWithContentDescription("次の日").performClick()
      compose.waitForIdle()
    }
    compose.onNodeWithText(month.atEndOfMonth().plusDays(7).fullText).assertIsDisplayed()
    compose.onNodeWithContentDescription(month.plusMonths(1).yearMonthText).assertIsDisplayed()
  }
}
