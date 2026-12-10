package app.pochical.groups

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.room3.executeSQL
import androidx.room3.useWriterConnection
import app.pochical.DeviceSettingsState
import app.pochical.LocalAccount
import app.pochical.LocalDeviceSettings
import app.pochical.PochicalTheme
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.TestDays
import app.pochical.calendar.markedPattern
import app.pochical.chat.LocalChats
import app.pochical.kit.Blanks
import app.pochical.kit.CalendarId
import app.pochical.kit.DeviceSettings
import app.pochical.kit.GroupMember
import app.pochical.kit.KeptCalendar
import app.pochical.kit.ORIGINAL_CALENDAR
import app.pochical.kit.PochicalKit
import java.time.LocalDate
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.GraphicsMode

private const val NONE_SHOWN = "まだ誰もカレンダーを見せていません"
private const val BOTH_OFF = "薄い枠の日は、自分も休みの日です。"

/** The group's tables as they are on screen (spec/shift-patterns.md, Calendars in a group). */
@RunWith(RobolectricTestRunner::class)
class GroupTablesTest {
  // Outside the page, so its reads are over before the database closes.
  @get:Rule(order = 0) val test = TestDays()
  @get:Rule(order = 1) val compose = createComposeRule()

  private val kit = PochicalKit(RuntimeEnvironment.getApplication())
  private val saturday = LocalDate.parse("2026-10-24")

  private fun show(page: @Composable () -> Unit) {
    val settings = DeviceSettings()
    compose.setContent {
      CompositionLocalProvider(
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
        LocalOwnDays provides test.days,
        LocalValues provides kit.database.values(),
        LocalChats provides kit.chats,
        LocalAccount provides kit.account,
      ) {
        PochicalTheme(settings) { page() }
      }
    }
  }

  @Test
  fun theHubSaysNoOneShowsACalendarInPlaceOfItsDays() {
    show { MemberWeek(listOf(member("a"), member("b")), "g", saturday, onOpen = {}) }

    compose.onNodeWithText(NONE_SHOWN).assertIsDisplayed()
    compose.onNodeWithText("次のみんな休み").assertDoesNotExist()
  }

  @Test
  fun theMonthsPageSaysNoOneShowsACalendarInEveryLayout() {
    runBlocking {
      kit.database.useWriterConnection { connection ->
        connection.executeSQL("INSERT INTO groups (id, name, joinedAtMs, emoji, icon, letter, color, photoId) VALUES ('g', '家族', 1, '🏠', '', '', 0, '')")
      }
    }
    show { GroupShiftsPage("g", opening = null, onBack = {}, onShare = {}) }
    compose.waitUntil(5_000) { compose.onAllNodes(hasText(NONE_SHOWN)).fetchSemanticsNodes().isNotEmpty() }

    // With nothing to lay out there is no layout to pick.
    compose.onNodeWithText("一覧").assertDoesNotExist()
  }

  // Text as tall as a device draws it.
  @GraphicsMode(GraphicsMode.Mode.NATIVE)
  @Test
  fun aCalendarOfItsOwnNameStandsOverItsOwnersLevelWithTheOthers() {
    show { GroupDayHeader(listOf(member("けんた", shown(emptyMap()), shown(emptyMap(), id = "推し活", named = true))).rows, "g", meId = null, sideways = null, onFace = null) }
    fun top(text: String, index: Int = 0) = compose.onAllNodesWithText(text, useUnmergedTree = true)[index].getUnclippedBoundsInRoot().top

    assertEquals(top("けんた"), top("推し活"))
    assertTrue(top("けんた", index = 1) > top("推し活"))
  }

  /** spec/calendar.md, From a group's table. */
  @Test
  fun aDaysRowOfACalendarThePersonEntersHasItsShiftAsAButton() {
    runBlocking { for (id in listOf("day", "off")) test.edits.savePattern(CalendarId.original, id, markedPattern(id)) }
    val mine = shown(mapOf(saturday to "day")).copy(mayEnter = true)
    val members = listOf(member("me", mine), member("b", mapOf(saturday to "day")))
    show { DaySheetContent(saturday, members.rows, groupDays(members, saturday, saturday), "g", "me", emptyList(), onShare = {}) }

    compose.onAllNodes(hasContentDescription("シフトを変える")).assertCountEquals(1)
    compose.onNode(hasContentDescription("シフトを変える")).performClick()
    compose.waitUntil(5_000) { compose.onAllNodesWithText("⭐️ off").fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText("なし").assertExists()
    compose.onNodeWithText("⭐️ off").performClick()
    test.awaitCalendar(compose) { it.shown(saturday, saturday)[saturday]?.shift == "off" }
  }

  /** The calendar is listed once, as the first group's; the second's row has its shifts all the same. */
  @Test
  fun aRowOfACalendarEnteredInTwoGroupsHasItsShiftsInEach() {
    test.editsSakuras()
    val second = test.editsSakuras("h")
    runBlocking { test.edits.savePattern(second, "day", markedPattern("day")) }
    val row = shown(emptyMap()).copy(kept = KeptCalendar(second, KeptCalendar.original.value), mayEnter = true)
    val members = listOf(member("sakura", row))
    show { DaySheetContent(saturday, members.rows, groupDays(members, saturday, saturday), "h", "me", emptyList(), onShare = {}) }

    compose.onNode(hasContentDescription("シフトを変える")).performClick()
    compose.waitUntil(5_000) { compose.onAllNodesWithText("⭐️ day").fetchSemanticsNodes().isNotEmpty() }
  }

  @Test
  fun aLineOfSomeoneWhoShowsNothingAnyMoreOpensAsWithNoLine() {
    val members = listOf(me, member("a"), member("b", mapOf(saturday to "day")))
    bothOff(members, opening)

    compose.onNode(hasContentDescription("b")).assertIsSelected()
  }

  @Test
  fun aLineOpensTheCalendarItIsOfAndDotsItsDaysThereAlone() {
    val members = listOf(me, member("a", shown(mapOf(saturday to "day")), shown(mapOf(saturday to "day"), Blanks.None, id = "oshi", named = true)))
    fun dotted() = compose.onAllNodes(hasContentDescription("変わった日", substring = true)).fetchSemanticsNodes().size
    bothOff(members, RowChanged("a", "oshi", setOf(saturday)))

    compose.onNode(hasContentDescription("oshi、a")).assertIsSelected()
    assertEquals(1, dotted())
    compose.onNode(hasContentDescription("a")).performClick()
    assertEquals(0, dotted())
  }

  @Test
  fun aLineOfACalendarShownNoMoreOpensItsWritersFirstWithNoDots() {
    bothOff(listOf(me, member("b", mapOf(saturday to "day")), member("a", mapOf(saturday to "day"))), RowChanged("a", "oshi", setOf(saturday)))

    compose.onNode(hasContentDescription("a")).assertIsSelected()
    compose.onNodeWithText("点のついた日は、変わった日です。").assertDoesNotExist()
  }

  /** How many days 1人ずつ says the viewer is off on too, on the page of [row] of [members]. */
  private fun bothOff(members: List<GroupMember>, row: RowChanged): Int {
    show {
      GroupPersonView(members, "g", "me", saturday, "JP", picked = null, onPick = {}, onTogether = {}, daysOf = { groupDays(members, it.atDay(1), it.atEndOfMonth()) }, changed = row)
    }
    return compose.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "自分も休み")).fetchSemanticsNodes().size
  }

  private val me = member("me", mapOf(saturday to "off"))
  private val opening = RowChanged("a", ORIGINAL_CALENDAR, emptySet())

  @Test
  fun aPageOfShiftsFramesTheDaysBothAreOff() {
    assertEquals(1, bothOff(listOf(member("a", mapOf(saturday to "off")), me), opening))
    compose.onNodeWithText(BOTH_OFF).assertExists()
  }

  @Test
  fun aPageOfPlansFramesNoneThoughTheirShiftsAreShownToo() {
    // Their plans alone come first here, the row opened on.
    val a = member("a", shown(mapOf(saturday to "day"), Blanks.None, named = true), shown(mapOf(saturday to "off"), id = "shifts"))

    assertEquals(0, bothOff(listOf(a, me), opening))
    compose.onNodeWithText(BOTH_OFF).assertDoesNotExist()
  }
}
