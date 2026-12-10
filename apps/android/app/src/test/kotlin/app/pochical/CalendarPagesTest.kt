package app.pochical

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.navigation3.runtime.NavBackStack
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.TestDays
import app.pochical.design.ReadyPatterns
import app.pochical.design.SyncLimits
import app.pochical.kit.Blanks
import app.pochical.kit.DeviceSettings
import app.pochical.kit.ORIGINAL_CALENDAR
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** カレンダー, the calendars' page, and カレンダーの設定 over it (spec/calendar.md, Calendars). */
@RunWith(RobolectricTestRunner::class)
class CalendarPagesTest {
  @get:Rule val compose = createComposeRule()

  private val test = TestDays()
  private val navigator = RootNavigator(NavBackStack(), mutableStateOf(RootTab.Settings))
  private val owner =
    object : LifecycleOwner {
      override val lifecycle = LifecycleRegistry.createUnsafe(this).apply { currentState = Lifecycle.State.RESUMED }
    }
  private val navigation = PageNavigation(navigator, owner.lifecycle)

  @After fun close() = test.close()

  /** The person's first calendar, then calendars of plans named [names]. */
  private fun calendars(vararg names: String) {
    runBlocking { for (name in names) test.days.addCalendar(name, ReadyPatterns.planSets.first()) }
    compose.waitUntil(5_000) { test.days.calendars.value.size == names.size + 1 }
  }

  private fun show(page: @Composable () -> Unit) {
    val settings = DeviceSettings()
    compose.setContent {
      CompositionLocalProvider(LocalDeviceSettings provides DeviceSettingsState(settings) {}, LocalOwnDays provides test.days) {
        PochicalTheme(settings) { page() }
      }
    }
  }

  @Test
  fun aCalendarAloneHasNoOrder() {
    calendars()
    show { CalendarsPage(navigation) }
    compose.onNodeWithText("シフト").assertExists()
    compose.onNodeWithText("カレンダーを追加").assertExists()
    compose.onNodeWithText("並び替え").assertDoesNotExist()
    compose.onNodeWithText("いちばん上のシフトのカレンダーを、ショートカットが使います").assertDoesNotExist()
  }

  @Test
  fun aRowOpensItsCalendarAndNoneWhileTheyAreSorted() {
    calendars("推し活")
    val added = test.days.calendars.value.last().id
    show { CalendarsPage(navigation) }
    compose.onNodeWithText("いちばん上のシフトのカレンダーを、ショートカットが使います").assertExists()
    compose.onNodeWithText("推し活").performClick()
    assertEquals(listOf(Tabs, RootPage.CalendarOptions(added)), navigator.routes)

    compose.onNodeWithText("並び替え").performClick()
    compose.onNodeWithContentDescription("推し活を移動").assertExists()
    compose.onNodeWithText("カレンダーを追加").assertDoesNotExist()
    compose.onNodeWithText("推し活").performClick()
    assertEquals(2, navigator.routes.size)
  }

  @Test
  fun noneIsAddedPastTheLimit() {
    calendars(*Array(SyncLimits.calendars - 1) { "予定$it" })
    show { CalendarsPage(navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("いちばん上のシフトのカレンダーを、ショートカットが使います"))
    compose.onNodeWithText("カレンダーを追加").assertDoesNotExist()
  }

  @Test
  fun theSwitchMakesBlankDaysOffAndBack() {
    calendars()
    fun blanks() = test.days.calendars.value.single().blanks
    show { CalendarOptionsPage(ORIGINAL_CALENDAR, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("休みの日は入れない"))
    compose.onNodeWithText("休みの日は入れない").performClick()
    compose.waitUntil(5_000) { blanks() == Blanks.Off }
    compose.onNodeWithText("休みの日は入れない").assertIsOn()
    compose.onNodeWithText("休みの日は入れない").performClick()
    compose.waitUntil(5_000) { blanks() == Blanks.Unentered }
  }

  @Test
  fun theLastCalendarIsNotDeleted() {
    calendars()
    show { CalendarOptionsPage(ORIGINAL_CALENDAR, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("端末カレンダーに追加"))
    compose.onNodeWithText("カレンダーを消す").assertDoesNotExist()
  }

  @Test
  fun aCalendarIsDeletedOnceAsked() {
    calendars("推し活")
    val added = test.days.calendars.value.last().id
    show { CalendarOptionsPage(added, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("カレンダーを消す"))
    compose.onNodeWithText("カレンダーを消す").performClick()
    compose.onNodeWithText("「推し活」を消しますか？").assertExists()
    compose.onNodeWithText("消す").performClick()
    compose.waitUntil(5_000) { test.days.calendars.value.map { it.id } == listOf(ORIGINAL_CALENDAR) }
  }
}
