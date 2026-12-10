package app.pochical

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.navigation3.runtime.NavBackStack
import androidx.room3.executeSQL
import androidx.room3.useWriterConnection
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.TestDays
import app.pochical.design.ReadyPatterns
import app.pochical.design.SyncLimits
import app.pochical.groups.CalendarEditorsPage
import app.pochical.groups.GroupCalendarPage
import app.pochical.groups.GroupCalendars
import app.pochical.groups.LocalDatabase
import app.pochical.groups.LocalGroupCalls
import app.pochical.groups.LocalValues
import app.pochical.kit.Blanks
import app.pochical.kit.CalendarId
import app.pochical.kit.DeviceSettings
import app.pochical.kit.Editors
import app.pochical.kit.PochicalKit
import app.pochical.kit.calendarShares
import app.pochical.kit.editing
import app.pochical.kit.share
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

/** カレンダー, the calendars' page, and カレンダーの設定 over it (spec/calendar.md, Calendars). */
@RunWith(RobolectricTestRunner::class)
class CalendarPagesTest {
  // Outside the page, so its reads are over before the database closes.
  @get:Rule(order = 0) val test = TestDays()
  @get:Rule(order = 1) val compose = createComposeRule()

  private val kit = PochicalKit(RuntimeEnvironment.getApplication())
  private val navigator = RootNavigator(NavBackStack(), mutableStateOf(RootTab.Settings))
  private val owner =
    object : LifecycleOwner {
      override val lifecycle = LifecycleRegistry.createUnsafe(this).apply { currentState = Lifecycle.State.RESUMED }
    }
  private val navigation = PageNavigation(navigator, owner.lifecycle)

  /** The person's first calendar, then calendars of plans named [names]. */
  private fun calendars(vararg names: String) {
    runBlocking { for (name in names) test.days.addCalendar(name, ReadyPatterns.planSets.first()) }
    compose.waitUntil(5_000) { test.days.calendars.value.size == names.size + 1 }
  }

  /** The person is in the group 家族. */
  private fun inGroup() = runBlocking {
    test.database.useWriterConnection { connection ->
      connection.executeSQL("INSERT INTO groups (id, name, joinedAtMs, emoji, icon, letter, color, photoId) VALUES ('g', '家族', 1, '🏠', '', '', 0, '')")
    }
  }

  private fun show(page: @Composable () -> Unit) {
    val settings = DeviceSettings()
    compose.setContent {
      CompositionLocalProvider(
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
        LocalOwnDays provides test.days,
        LocalDatabase provides test.database,
        LocalValues provides test.database.values(),
        LocalGroupCalls provides kit.groups,
        LocalAccount provides kit.account,
      ) {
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
    show { CalendarOptionsPage(CalendarId.original, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("休みの日は入れない"))
    compose.onNodeWithText("休みの日は入れない").performClick()
    compose.waitUntil(5_000) { blanks() == Blanks.Off }
    compose.onNodeWithText("休みの日は入れない").assertIsOn()
    compose.onNodeWithText("休みの日は入れない").performClick()
    compose.waitUntil(5_000) { blanks() == Blanks.Unentered }
  }

  @Test
  fun inNoGroupACalendarHasNoneToBeShownTo() {
    calendars()
    show { CalendarOptionsPage(CalendarId.original, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("端末カレンダーに追加"))
    compose.onNodeWithText("グループに見せる").assertDoesNotExist()
  }

  @Test
  fun aCalendarSaysWhichGroupsItIsShownToAndOpensEach() {
    inGroup()
    calendars("推し活")
    val added = test.days.calendars.value.last().id
    show { CalendarOptionsPage(added, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("家族"))
    compose.waitUntil(5_000) { compose.onAllNodesWithText("見せない").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText("家族").performClick()
    assertEquals(RootPage.GroupCalendar("g", added, titledByGroup = true), navigator.routes.last())
  }

  @Test
  fun aGroupSaysWhichCalendarsItIsShown() {
    inGroup()
    calendars("推し活")
    val opened = mutableListOf<CalendarId>()
    show { GroupCalendars("g") { opened += it } }
    compose.waitUntil(5_000) { compose.onAllNodesWithText("見せる・変更を知らせる").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText("見せない").assertExists()
    compose.onNodeWithText("シフト").performClick()
    assertEquals(listOf(CalendarId.original), opened)
  }

  @Test
  fun theChangesOfACalendarAreToldOnlyWhileItIsShown() {
    inGroup()
    calendars("推し活")
    val added = test.days.calendars.value.last().id
    show { GroupCalendarPage("g", added, titledByGroup = true, onBack = {}, onEditors = {}) }
    compose.waitUntil(5_000) { compose.onAllNodesWithText("見せる").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText("見せる").assertIsOff()
    compose.onNodeWithText("変更を知らせる").assertDoesNotExist()

    compose.onNodeWithText("見せる").performClick()
    compose.waitUntil(5_000) { compose.onAllNodesWithText("変更を知らせる").fetchSemanticsNodes().isNotEmpty() }
    // Plans are not told of until turned on.
    compose.onNodeWithText("変更を知らせる").assertIsOff()
    compose.onNodeWithText("変更を知らせる").performClick()
    compose.waitUntil(5_000) { runBlocking { test.database.values().calendarShares("g").first() }.share(added.id)?.notifyChanges == true }

    compose.onNodeWithText("見せる").performClick()
    compose.waitUntil(5_000) { compose.onAllNodesWithText("変更を知らせる").fetchSemanticsNodes().isEmpty() }
  }

  /** spec/calendar.md, 編集できる人. */
  @Test
  fun whoEditsACalendarInAGroupIsEveryoneOrThoseChecked() {
    calendars()
    test.editsSakuras()
    val mine = CalendarId.original
    test.days.setShown("g", mine, true)
    val editors = { runBlocking { test.database.values().calendarShares("g").first() }.share(mine.id)?.editing }
    compose.waitUntil(5_000) { editors() == Editors.none }
    var choosing by mutableStateOf(false)
    show { if (choosing) CalendarEditorsPage("g", mine, onBack = {}) else GroupCalendarPage("g", mine, titledByGroup = true, onBack = {}) { choosing = true } }
    compose.waitUntil(5_000) { compose.onAllNodesWithText("自分だけ").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText("編集できる人").performClick()

    // No one is checked to begin with.
    compose.waitUntil(5_000) { compose.onAllNodesWithText("さくら").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText("さくら").assertIsOff().performClick()
    compose.waitUntil(5_000) { editors() == Editors(people = listOf(Editors.Editor("sakura", 1))) }
    choosing = false
    compose.waitUntil(5_000) { compose.onAllNodesWithText("さくら").fetchSemanticsNodes().isNotEmpty() }

    choosing = true
    compose.waitUntil(5_000) { compose.onAllNodesWithText("このグループのみんな").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText("このグループのみんな").performClick()
    compose.waitUntil(5_000) { editors() == Editors(everyone = true) }
    compose.onNodeWithText("さくら").assertDoesNotExist()
    choosing = false
    compose.waitUntil(5_000) { compose.onAllNodesWithText("みんな").fetchSemanticsNodes().isNotEmpty() }
  }

  @Test
  fun theLastCalendarIsNotDeleted() {
    calendars()
    show { CalendarOptionsPage(CalendarId.original, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("端末カレンダーに追加"))
    compose.onNodeWithText("カレンダーを消す").assertDoesNotExist()
    // Nor kept off home.
    compose.onNodeWithText("ホームに表示しない").assertDoesNotExist()
  }

  /** spec/calendar.md, Someone else's: what is its owner's to change is shown dimmed. */
  @Test
  fun someoneElsesCalendarSaysWhoseItIsAndChangesNothingOfTheirs() {
    calendars("推し活")
    val sakuras = test.editsSakuras()
    show { CalendarOptionsPage(sakuras, navigation) }
    compose.onNodeWithText("持ち主").assertExists()
    compose.onNodeWithText("名前と設定は、持ち主のさくらさんが変えられます").assertExists()
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("休みの日は入れない"))
    compose.onNodeWithText("休みの日は入れない").assertIsNotEnabled()
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("ホームに表示しない"))
    for (theirs in listOf("リマインド", "端末カレンダーに追加", "グループに見せる", "カレンダーを消す")) compose.onNodeWithText(theirs).assertDoesNotExist()
  }

  /** spec/calendar.md, Changing its owner: offered while there is someone to change it to. */
  @Test
  fun theOwnerOfACalendarShownToOthersMayChange() {
    calendars("推し活")
    val added = test.days.calendars.value.last().id
    test.editsSakuras()
    show { CalendarOptionsPage(added, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("端末カレンダーに追加"))
    compose.onNodeWithText("持ち主を変える").assertDoesNotExist()
    test.days.setShown("g", added, true)
    compose.waitUntil(5_000) { compose.onAllNodesWithText("持ち主を変える").fetchSemanticsNodes().isNotEmpty() }
  }

  /** spec/calendar.md, Home. */
  @Test
  fun aCalendarKeptOffHomeIsListedAsHiddenAndNotShown() {
    calendars()
    val sakuras = test.editsSakuras()
    test.days.show(sakuras)
    test.awaitCalendar(compose) { it.id == sakuras }
    var listed by mutableStateOf(false)
    show { if (listed) CalendarsPage(navigation) else CalendarOptionsPage(sakuras, navigation) }
    compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("ホームに表示しない"))
    compose.onNodeWithText("ホームに表示しない").performClick()
    test.awaitCalendar(compose) { it.id == CalendarId.original }

    listed = true
    compose.onNodeWithText("さくら").assertExists()
    compose.onNodeWithText("持ち主 さくら・非表示").assertExists()
    // Theirs are in no order of the person's.
    compose.onNodeWithText("並び替え").assertDoesNotExist()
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
    compose.waitUntil(5_000) { test.days.calendars.value.map { it.id } == listOf(CalendarId.original) }
  }
}
