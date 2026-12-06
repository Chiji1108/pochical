package app.pochical.kit

import app.pochical.v1.ChatShiftChange
import app.pochical.v1.ClientFrame
import app.pochical.v1.ShiftChangeDay
import app.pochical.v1.change
import app.pochical.v1.chatContent
import app.pochical.v1.chatMute
import app.pochical.v1.chatNotifications
import app.pochical.v1.chatShiftChange
import app.pochical.v1.pattern
import app.pochical.v1.shiftChangeDay
import app.pochical.v1.unreadCount
import java.time.LocalDate
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** A day of a line of shifts changed: its date, and its shift's name before and after, null for none. */
private fun day(date: String, before: String?, after: String?): ShiftChangeDay = shiftChangeDay {
  this.date = date
  before?.let { this.before = pattern { name = it } }
  after?.let { this.after = pattern { name = it } }
}

private fun change(vararg days: ShiftChangeDay): ChatShiftChange = chatShiftChange { this.days += days.toList() }

/** A member's shifts changed as the group writes their line in 全体チャット. */
private fun shiftsLine(seq: Long, author: String, vararg days: ShiftChangeDay) =
  wordsLine(seq, author).toBuilder().setContent(chatContent { shifts = change(*days) }).build()

/** spec/chat.md, Shifts changed: what a line of a member's shifts changed says, and what counts it. */
class ShiftChangesTest {
  @Test
  fun daysOnlyFilledSayTheMonthsAndHowMany() {
    val said = shiftChangeSaid(change(day("2026-10-02", null, "日勤"), day("2026-09-30", null, "休み"), day("2026-10-03", null, "夜勤")))
    assertEquals(ShiftChangeSaid.Filled("9月・10月", 3), said)
  }

  @Test
  fun daysChangedAreNamedInOrderUpToTheLinesAndTheRestCounted() {
    val said =
      shiftChangeSaid(
        change(
          day("2026-09-30", "出勤", "在宅"),
          day("2026-09-26", "出勤", "休み"),
          day("2026-09-27", null, "出勤"),
          day("2026-09-28", "休み", null),
          day("2026-09-29", "出勤", "夜勤"),
          day("2026-10-01", "出勤", "休み"),
        )
      ) as ShiftChangeSaid.Changed
    // The filled day is counted, never named, as is a fifth changed one past SHIFT_CHANGE_LINES.
    assertEquals(listOf("2026-09-26", "2026-09-28", "2026-09-29", "2026-09-30"), said.named.map { it.date })
    assertEquals(2, said.rest)
    assertTrue(!said.named[1].hasAfter())
  }

  @Test
  fun aNotificationsArgumentsSayWhatTheLineDoes() {
    // As the server lays them out after the writer's name (apps/server/src/shift-changes.ts).
    assertEquals(ShiftChangeSaid.Filled("9月・10月", 0), shiftChangeSaidOfPush(listOf("2026-09", "2026-10")))
    val said = shiftChangeSaidOfPush(listOf("2099-01-20", "日勤", "夜勤", "2099-02-03", "日勤", "", "1")) as ShiftChangeSaid.Changed
    assertEquals(listOf(day("2099-01-20", "日勤", "夜勤"), day("2099-02-03", "日勤", null)), said.named)
    assertEquals(1, said.rest)
    // Laid out otherwise, shown as they came.
    assertNull(shiftChangeSaidOfPush(listOf("2026-09-26", "出勤", "0")))
    assertNull(shiftChangeSaidOfPush(listOf("9/26/2026x", "出勤", "休み", "0")))
    assertNull(shiftChangeSaidOfPush(listOf("2026-13")))
    assertNull(shiftChangeSaidOfPush(emptyList()))
  }

  @Test
  fun aDaySaysWhenTheMembersLatestLineChangedIt() {
    val lines =
      listOf(
        ChatLine.of(shiftsLine(1, "u2", day("2026-09-26", "出勤", "休み"))),
        ChatLine.of(shiftsLine(3, "u2", day("2026-09-26", null, "夜勤"), day("2026-09-27", "休み", "出勤"))),
        ChatLine.of(shiftsLine(2, "u3", day("2026-09-28", "出勤", "休み"))),
      )
    assertEquals(DayChanged(3000, null), dayChanged(lines, "u2", "2026-09-26"))
    assertEquals(DayChanged(3000, "休み"), dayChanged(lines, "u2", "2026-09-27"))
    assertNull(dayChanged(lines, "u2", "2026-09-28"))
  }

  @Test
  fun inAChatTurnedOffShiftsChangedCountWhileTheirSwitchIsOn() {
    val unread = listOf(LineContent.Words("明日ひま？"), LineContent.Shifts(change(day("2026-09-26", "出勤", "休み"))), LineContent.Words("<@me> 来れる？"))
    assertEquals(3, notifyingUnread(unread, muted = false, ChatNotificationState(), "me"))
    assertEquals(2, notifyingUnread(unread, muted = true, ChatNotificationState(), "me"))
    assertEquals(1, notifyingUnread(unread, muted = true, ChatNotificationState(shiftsWhenMuted = false), "me"))
    assertEquals(1, notifyingUnread(unread, muted = true, ChatNotificationState(mentionsWhenMuted = false), "me"))
    assertEquals(0, notifyingUnread(unread, muted = true, ChatNotificationState(mentionsWhenMuted = false, shiftsWhenMuted = false), "me"))
  }
}

@RunWith(RobolectricTestRunner::class)
class ShiftChangesDatabaseTest {
  private val database = testDatabase()

  @After fun close() = database.close()

  @Test
  fun aLineOfShiftsChangedIsKeptAsItsKind() = runTest {
    database.write { takeChanges(listOf(shiftsLine(1, "u2", day("2026-09-26", "出勤", "休み"))), "g1") }
    assertEquals(1, database.read { linesOf("g1", LineKind.Shifts.key) }.size)
    val line = database.read { chatState("g1", GROUP_THREAD, "me", null, now = 0) }.lines.single()
    assertEquals(LineContent.Shifts(change(day("2026-09-26", "出勤", "休み"))), line.content)
    // Someone's line, counted unread and reported as any message.
    assertEquals(LineWriter.Others, line.writer("me"))
    assertTrue(reportable(line.content.kind, mine = false, placeRules("g1")))
  }

  @Test
  fun aChatTurnedOffCountsItsShiftsChangedWhileTheirSwitchIsOn() = runTest {
    val chats = Chats(database, testLinePhotos(), now = { 0 })
    database.write {
      take(
        listOf(
          change { unreadCount = unreadCount { groupId = "g1"; threadId = GROUP_THREAD; count = 3; mentions = 1; shifts = 1 } },
          change { chatMute = chatMute { groupId = "g1"; threadId = GROUP_THREAD; muted = true } },
        )
      )
      takeChanges(listOf(wordsLine(1, "u2", "<@me> 見て"), shiftsLine(2, "u2", day("2026-09-26", "出勤", "休み")), wordsLine(3, "u3", "ね")), "g1")
    }
    assertEquals(mapOf("g1" to 2), chats.notifyingUnread("me").first())
    // An app that sets メンションはいつも通知 alone leaves シフトの変更はいつも通知 unset: on.
    database.write { take(listOf(change { chatNotifications = chatNotifications { mentionsWhenMuted = false } })) }
    assertEquals(mapOf("g1" to 1), chats.notifyingUnread("me").first())
    database.write { take(listOf(change { chatNotifications = chatNotifications { mentionsWhenMuted = true; shiftsWhenMuted = false } })) }
    assertEquals(mapOf("g1" to 1), chats.notifyingUnread("me").first())
    assertEquals(false, database.read { notificationSettings() }?.shiftsWhenMuted)
  }

  @Test
  fun aFinishOfEnteringGoesAfterTheDaysBeforeIt() = runTest {
    val edits = OwnEdits(database)
    database.write { upsert(patternRow("day")) }
    edits.enter("day", LocalDate.parse("2026-10-01"))
    edits.finishEntering(LocalDate.parse("2026-09-30"))
    edits.finishEntering(LocalDate.parse("2026-10-01"))
    val frames = database.read { frames(after = 0) }.first
    assertEquals(
      listOf(ClientFrame.KindCase.DAY_EDITS, ClientFrame.KindCase.ENTRY_FINISHED, ClientFrame.KindCase.ENTRY_FINISHED),
      frames.map { it.kindCase },
    )
    assertEquals(listOf("2026-09-30", "2026-10-01"), frames.drop(1).map { it.entryFinished.finished.today })
    // Acknowledged, it goes, and shows nothing of the person's.
    val calendar = database.ownCalendar().first()
    database.write { acknowledge(frames.drop(1).map { it.entryFinished.opId }) }
    assertEquals(listOf(ClientFrame.KindCase.DAY_EDITS), database.read { frames(after = 0) }.first.map { it.kindCase })
    assertEquals(calendar.own, database.ownCalendar().first().own)
  }
}
