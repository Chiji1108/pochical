package app.pochical.calendar

import androidx.room3.executeSQL
import androidx.room3.useWriterConnection
import app.pochical.kit.AppDatabase
import app.pochical.kit.CalendarId
import app.pochical.kit.OwnEdits
import app.pochical.kit.firstCharacter
import app.pochical.kit.calendars
import app.pochical.v1.Pattern
import app.pochical.v1.PatternKt
import app.pochical.v1.pattern
import androidx.compose.ui.test.junit4.ComposeTestRule
import java.io.Closeable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.rules.ExternalResource
import org.robolectric.RuntimeEnvironment

/** A pattern named [name] with a star for its mark, as the server takes one, and [more] set. */
fun markedPattern(name: String, more: PatternKt.Dsl.() -> Unit = {}): Pattern = pattern {
  this.name = name
  emoji = "⭐️"
  symbol = firstCharacter(name)
  icon = "star"
  more()
}

/**
 * The person's days as the app keeps them, over a database in memory, closed as a test's rule ends:
 * outside the Compose rule of a test that shows pages, which read it until they are taken away.
 */
class TestDays : ExternalResource(), Closeable {
  val database = AppDatabase.open(RuntimeEnvironment.getApplication(), inMemory = true)
  val edits = OwnEdits(database)
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  /** The calendars picked to show, kept on the device; none shows the first of the order. */
  val picked = MutableStateFlow<List<CalendarId>?>(null)
  val days: OwnDays = SyncedDays(database, edits, database.calendars(), picked, { change -> picked.update(change) }, scope)

  init {
    // Read from the start, as the app's screens read it, so there is a calendar to wait on.
    scope.launch { days.calendar.collect {} }
  }

  /**
   * さくら's "" calendar in the group [groupId], which the person edits with everyone there, listed once
   * this ends: as the first group's it is asked for.
   */
  fun editsSakuras(groupId: String = "g"): CalendarId.Others = runBlocking {
    val sakuras = CalendarId.Others(groupId, "sakura", CalendarId.original.id)
    // An edit first, as the row of the device's clock that names its user comes with one.
    edits.setNote("2026-01-01", "メモ")
    database.useWriterConnection { connection ->
      connection.executeSQL("UPDATE syncState SET owner = 'me'")
      connection.executeSQL("INSERT INTO groups (id, name, joinedAtMs, emoji, icon, letter, color, photoId) VALUES ('$groupId', '家族', (SELECT count(*) FROM groups), '🏠', '', '', 0, '')")
      for ((id, edited) in listOf("me" to "NULL", "sakura" to "'{\"\":{\"everyone\":true}}'")) {
        connection.executeSQL(
          "INSERT INTO groupMembers (groupId, userId, displayName, joinedAtMs, left, deleted, ownName, photoId, ownPhoto, markStyle, markFill, editedCalendars) " +
            "VALUES ('$groupId', '$id', '${if (id == "me") "まい" else "さくら"}', 1, 0, 0, 0, '', 0, '', 1, $edited)"
        )
      }
    }
    withTimeout(5_000) { days.calendars.first { kept -> kept.any { (it.id as? CalendarId.Others)?.ownerId == "sakura" } } }
    sakuras
  }

  /** The calendar once it shows what [shows] asks for: edits reach it a moment after they are made. */
  fun awaitCalendar(shows: (OwnCalendar) -> Boolean): OwnCalendar = runBlocking {
    withTimeout(5_000) { days.calendar.first(shows) }
  }

  /**
   * The calendar once it shows what [shows] asks for, waited on with [compose]'s main thread going
   * on: a page's coroutine resumes there between its writes, as it does in the app.
   */
  fun awaitCalendar(compose: ComposeTestRule, shows: (OwnCalendar) -> Boolean): OwnCalendar {
    compose.waitUntil(5_000) { shows(days.calendar.value) }
    return days.calendar.value
  }

  override fun after() = close()

  // The calendar's reads end before the database closes: one still running on another thread would
  // throw past the test, into the next one's.
  override fun close() {
    runBlocking { scope.coroutineContext.job.cancelAndJoin() }
    database.close()
  }
}
