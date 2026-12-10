package app.pochical.kit

import android.content.Context
import androidx.room3.AutoMigration
import androidx.room3.Database
import androidx.room3.Room
import androidx.room3.RoomDatabase
import androidx.room3.migration.Migration
import androidx.room3.withReadTransaction
import androidx.room3.withWriteTransaction
import androidx.sqlite.SQLiteConnection
import androidx.sqlite.execSQL
import app.pochical.v1.calendarShare
import app.pochical.v1.calendarShares
import kotlinx.serialization.json.Json

/**
 * The device's database: what it holds of the user's own values and of their groups, and its outbox
 * (spec/sync-protocol.md).
 *
 * A stored database is migrated, never erased: what it holds that the server does not yet (the
 * outbox) is the person's. A table changes shape under a new [VERSION] with its migration, an
 * `AutoMigration(from, to)` in `autoMigrations` below where Room can write it from the schemas
 * `kit/schemas` holds, else a `Migration` added in [open] (AGENTS.md, How to build). The first
 * release's is version 11, the baseline, so no migration starts below it. Room refuses to open a
 * database whose shape changed under the same version, or whose version has no migration to
 * [VERSION], a newer app's among them, rather than erase it, and CI fails a build that rewrites the
 * schema `kit/schemas` holds for a version (`mise run android:db:check`).
 */
@Database(
  version = AppDatabase.VERSION,
  autoMigrations =
    [
      // シフトの変更はいつも通知 beside メンションはいつも通知, on in a row kept before it, and how many
      // unread lines are shifts changed, none counted in a row kept before it.
      AutoMigration(from = 11, to = 12),
      // Calendars (spec/sync-protocol.md, Calendars): each day, pattern and order of the user's and
      // of their groups' members keyed by its calendar, every row kept before them the "" calendar's;
      // a member's calendars shown; and the user's calendars, their order and their shares.
      AutoMigration(from = 12, to = 13),
      // Editors (spec/sync-protocol.md, Editors): who edits a member's calendars and the order of
      // their patterns, the edits waiting for a group's socket, and the calendars kept off home.
      AutoMigration(from = 14, to = 15),
      // Where the calendars whose owner changed went (spec/sync-protocol.md, Passing a calendar on).
      AutoMigration(from = 15, to = 16),
    ],
  entities =
    [
      DayRow::class,
      PatternRow::class,
      PatternOrderRow::class,
      RepeatOrderRow::class,
      CalendarRow::class,
      CalendarOrderRow::class,
      CalendarSharesRow::class,
      HiddenCalendarRow::class,
      CalendarMoveRow::class,
      CoworkerRow::class,
      CoworkerOrderRow::class,
      PreferenceRow::class,
      ServerValue::class,
      OutboxEdit::class,
      EditorOutboxRow::class,
      SyncState::class,
      GroupRow::class,
      GroupMemberRow::class,
      MemberDayRow::class,
      MemberPatternRow::class,
      MemberPatternOrderRow::class,
      MemberOrderRow::class,
      MemberCalendarRow::class,
      GroupCursorRow::class,
      GroupEndRow::class,
      ProfileRow::class,
      ChatLineRow::class,
      ReadMarkRow::class,
      ChatOutboxRow::class,
      UnreadCountRow::class,
      BlockRow::class,
      ChatMuteRow::class,
      ChatNotificationSettingsRow::class,
      ChatDraftRow::class,
    ],
)
abstract class AppDatabase : RoomDatabase() {
  internal abstract fun sync(): SyncDao

  /** What the screens read, as it changes. */
  abstract fun values(): Values

  /** Runs [block] in one write transaction, as everything sync takes in or sends from does. */
  internal suspend fun <T> write(block: suspend SyncDao.() -> T): T = withWriteTransaction { sync().block() }

  /** Runs [block] in one read transaction, as what a socket sends is read. */
  internal suspend fun <T> read(block: suspend SyncDao.() -> T): T = withReadTransaction { sync().block() }

  /**
   * The user whose data the database holds, the one the device is signed in as, known without the
   * network or a session as the app wakes in the background; null while it is no one's.
   */
  suspend fun owner(): String? = read { state().owner }.ifEmpty { null }

  companion object {
    const val VERSION = 16

    /** The app's database in [context]'s files, or one in memory alone for tests. */
    fun open(context: Context, inMemory: Boolean = false): AppDatabase =
      (if (inMemory) Room.inMemoryDatabaseBuilder(context, AppDatabase::class.java)
        else Room.databaseBuilder(context, AppDatabase::class.java, "pochical.db"))
        .addMigrations(CalendarSharesWhole)
        .addCallback(TakeAllAgainIfOlder)
        .build()
  }
}

/**
 * A group's calendars shown as their message, so each keeps whether its changes are told
 * (`CalendarShare.notify_changes`), in place of their ids, which go into it with that unset.
 */
private object CalendarSharesWhole : Migration(13, 14) {
  override suspend fun migrate(connection: SQLiteConnection) {
    val kept =
      connection.prepare("SELECT groupId, calendarIds FROM calendarShares").use { row ->
        buildList { while (row.step()) add(row.getText(0) to Json.decodeFromString<List<String>>(row.getText(1))) }
      }
    connection.execSQL("DROP TABLE calendarShares")
    connection.execSQL(
      "CREATE TABLE IF NOT EXISTS `calendarShares` (`groupId` TEXT NOT NULL, `shares` BLOB NOT NULL, PRIMARY KEY(`groupId`))"
    )
    for ((group, ids) in kept) {
      val shares = calendarShares {
        groupId = group
        calendars += ids.map { calendarShare { calendarId = it } }
      }
      connection.prepare("INSERT INTO calendarShares (groupId, shares) VALUES (?, ?)").use {
        it.bindText(1, group)
        it.bindBlob(2, shares.toByteArray())
        it.step()
      }
    }
  }
}

/**
 * A device that took its values under an older sync schema than the app's moves every cursor back
 * to the start, its User DO's and every group's, so its next Hellos bring everything again, read as
 * the app reads now (spec/sync-protocol.md, Change log and cursor). Its values stay until
 * overwritten, so its screens still show offline, and its outboxes stay to send. Its chats' lines
 * go, as at a Reset: a catch-up from the start brings only each chat's latest page, so a change to
 * an earlier line held would never come; they come again as pages.
 */
private object TakeAllAgainIfOlder : RoomDatabase.Callback() {
  override suspend fun onOpen(connection: SQLiteConnection) {
    // One transaction, so the schema is never raised without its cursors rewound.
    connection.execSQL("BEGIN IMMEDIATE")
    for (table in listOf("chatLines", "readMarks")) {
      connection.execSQL("DELETE FROM $table WHERE (SELECT schema FROM syncState WHERE id = 1) < $SYNC_SCHEMA")
    }
    connection.execSQL(
      "UPDATE groupCursors SET cursor = 0 WHERE (SELECT schema FROM syncState WHERE id = 1) < $SYNC_SCHEMA"
    )
    connection.execSQL("UPDATE syncState SET cursor = 0, schema = $SYNC_SCHEMA WHERE schema < $SYNC_SCHEMA")
    connection.execSQL("COMMIT")
  }
}
