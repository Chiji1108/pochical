package app.pochical.groups

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.room3.executeSQL
import androidx.room3.useWriterConnection
import app.pochical.DeviceSettingsState
import app.pochical.LocalAccount
import app.pochical.LocalDeviceSettings
import app.pochical.PochicalTheme
import app.pochical.chat.LocalChats
import app.pochical.kit.Blanks
import app.pochical.kit.DeviceSettings
import app.pochical.kit.GroupMember
import app.pochical.kit.PochicalKit
import java.time.LocalDate
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

private const val NONE_SHOWN = "まだ誰もカレンダーを見せていません"
private const val BOTH_OFF = "薄い枠の日は、自分も休みの日です。"

/** The group's tables as they are on screen (spec/shift-patterns.md, Calendars in a group). */
@RunWith(RobolectricTestRunner::class)
class GroupTablesTest {
  @get:Rule val compose = createComposeRule()

  private val kit = PochicalKit(RuntimeEnvironment.getApplication())
  private val saturday = LocalDate.parse("2026-10-24")

  @After fun close() = kit.database.close()

  private fun show(page: @Composable () -> Unit) {
    val settings = DeviceSettings()
    compose.setContent {
      CompositionLocalProvider(
        LocalDeviceSettings provides DeviceSettingsState(settings) {},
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

  /** How many days 1人ずつ says the viewer is off on too, on the page of [row] of [members]. */
  private fun bothOff(members: List<GroupMember>, row: PersonOpening): Int {
    show {
      GroupPersonView(members, "g", "me", saturday, "JP", picked = null, onPick = {}, onTogether = {}, daysOf = { groupDays(members, it.atDay(1), it.atEndOfMonth()) }, opening = row)
    }
    return compose.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "自分も休み")).fetchSemanticsNodes().size
  }

  private val me = member("me", mapOf(saturday to "off"))
  private val opening = PersonOpening("a", null, emptySet())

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
