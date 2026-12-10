package app.pochical.kit

import androidx.room3.ColumnInfo
import androidx.room3.Embedded
import androidx.room3.Entity
import androidx.room3.Index
import androidx.room3.PrimaryKey

// The user's own values as the device shows them: the latest of its edits still waiting in the
// outbox, else the server's (OwnValues.kt). Each table holds a value's fields as the wire carries
// them, as iOS's Tables.swift does. A day, a pattern and the orders are each of one calendar
// (spec/sync-protocol.md, Calendars), "" for the one there was before calendars, which every row
// kept before them is of (ORIGINAL_CALENDAR).

/**
 * A day's own values (spec/sync-protocol.md, On the wire): a null field is unset, and a day with
 * every field unset has no row.
 */
@Entity(tableName = "days", primaryKeys = ["calendarId", "date"])
data class DayRow(
  /** "YYYY-MM-DD". */
  val date: String,
  /** A pattern's id, or `Days.noShift` for a day cleared on purpose. */
  val pattern: String? = null,
  val start: String? = null,
  val end: String? = null,
  val note: String? = null,
  /** Coworker ids separated by spaces, in the order they were added. */
  val people: String? = null,
  @ColumnInfo(defaultValue = "") val calendarId: String,
)

/** One of a calendar's patterns, also a member's, embedded in [MemberPatternRow] with its calendar. */
@Entity(tableName = "patterns", primaryKeys = ["calendarId", "id"])
data class PatternRow(
  val id: String,
  val name: String,
  val emoji: String,
  val symbol: String,
  val icon: String,
  val color: Int,
  val start: String?,
  val end: String?,
  val countsAsOff: Boolean,
  val nextDay: String?,
  val archived: Boolean,
  /**
   * The calendar a stored row is of. A pattern as a value, a ready-made copy among them, is of none
   * until it is written, and every write names its own calendar (OwnEdits), so its "" here is the
   * row's alone, never where it goes.
   */
  @ColumnInfo(defaultValue = "") val calendarId: String = ORIGINAL_CALENDAR,
)

/** The order a calendar's patterns are shown in, one row a place. */
@Entity(tableName = "patternOrder", primaryKeys = ["calendarId", "position"])
data class PatternOrderRow(val position: Int, val patternId: String, @ColumnInfo(defaultValue = "") val calendarId: String)

/**
 * A calendar's repeating orders, one row an order, in their timeline's order; also a member's,
 * embedded in [MemberOrderRow] with its calendar.
 */
@Entity(tableName = "repeatOrders", primaryKeys = ["calendarId", "position"])
data class RepeatOrderRow(
  val position: Int,
  val start: String,
  val anchor: String?,
  /** Pattern ids separated by spaces, one a day. */
  val sequence: String,
  val holidaysOff: Boolean,
  val holidayShift: String?,
  val holidayCountry: String,
  @ColumnInfo(defaultValue = "") val calendarId: String,
)

/**
 * One of the user's calendars (spec/sync-protocol.md, Calendars): its `pochical.v1.Calendar`
 * encoded, as the server last sent it or a waiting edit set it, so an edit of one field sends the
 * rest as kept, those this app does not read yet among them. A calendar deleted has no row; the ""
 * calendar with no row and no value of it heard is kept, as one with nothing set (`keptCalendars`).
 */
@Entity(tableName = "calendars")
class CalendarRow(@PrimaryKey val id: String, val calendar: ByteArray)

/** The order the user's calendars are shown in, one row a place. */
@Entity(tableName = "calendarOrder")
data class CalendarOrderRow(@PrimaryKey val position: Int, val calendarId: String)

/**
 * Which of the user's calendars a group is shown, and whether each one's changes are told there: its
 * `pochical.v1.CalendarShares` encoded, as the server last sent it, as a calendar is kept. A group
 * with no row is shown the "" calendar alone.
 */
@Entity(tableName = "calendarShares")
class CalendarSharesRow(@PrimaryKey val groupId: String, val shares: ByteArray)

/**
 * One of the calendars the user keeps off their home (ホームに表示しない; spec/calendar.md,
 * Calendars), as the last `HiddenCalendars` named it: its owner, empty for the user's own, and its id.
 */
@Entity(tableName = "hiddenCalendars", primaryKeys = ["ownerId", "calendarId"])
data class HiddenCalendarRow(val ownerId: String, val calendarId: String)

@Entity(tableName = "coworkers")
data class CoworkerRow(@PrimaryKey val id: String, val name: String)

/** The order the coworkers are listed in, one row a place. */
@Entity(tableName = "coworkerOrder")
data class CoworkerOrderRow(@PrimaryKey val position: Int, val coworkerId: String)

/**
 * One of the user's preferences (spec/sync-protocol.md, Preferences): the message its key names,
 * encoded (proto/pochical/v1/preferences.proto).
 */
@Entity(tableName = "preferences")
class PreferenceRow(@PrimaryKey val key: String, val value: ByteArray)

/** The last change the server sent for each value, as a `pochical.v1.Change`. */
@Entity(tableName = "serverValues")
class ServerValue(@PrimaryKey val key: String, val change: ByteArray)

/**
 * The device's own edits not yet acknowledged, in the order they were made: each its value as a
 * `pochical.v1.Change`, stamped with its clock.
 */
@Entity(tableName = "outbox", indices = [Index("opId", unique = true), Index("key")])
class OutboxEdit(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  val opId: String,
  val key: String,
  val change: ByteArray,
  /** A repeating-orders edit's `clear_from`, "YYYY-MM-DD". */
  val clearFrom: String?,
)

/**
 * The device's edits of other members' calendars not yet acknowledged (spec/sync-protocol.md,
 * Editors), in the order they were made, each sent on the socket of the group it was made in: as the
 * outbox's, its value as its owner's own edit of it, with whose calendar it is.
 */
@Entity(tableName = "editorOutbox", indices = [Index("opId", unique = true), Index("groupId")])
class EditorOutboxRow(
  @PrimaryKey(autoGenerate = true) val id: Long = 0,
  val groupId: String,
  val ownerId: String,
  val calendarId: String,
  val opId: String,
  val key: String,
  val change: ByteArray,
  /** A repeating-orders edit's `clear_from`, "YYYY-MM-DD". */
  val clearFrom: String?,
) {
  /** The edit as its owner's own outbox would keep it. */
  val edit: OutboxEdit
    get() = OutboxEdit(id = id, opId = opId, key = key, change = change, clearFrom = clearFrom)
}

/**
 * The device's own place in sync (spec/sync-protocol.md, HLC; Change log and cursor): its id, its
 * last clock, what it adds to its own time to correct it, the last change it took from its User DO,
 * whose data it holds, and the sync schema it took its values under. One row.
 */
@Entity(tableName = "syncState")
data class SyncState(
  @PrimaryKey val id: Int = 1,
  /** The device's own id, a UUID as it is written. */
  val deviceId: String,
  val lastMs: Long = 0,
  val lastCounter: Long = 0,
  val offsetMs: Long = 0,
  /** The cursor of the last change taken, 0 before any. */
  val cursor: Long = 0,
  /** The user whose data the database holds, empty while it is no one's (`claim`). */
  val owner: String = "",
  /**
   * The user the device lets go of (its account deleted, ログアウト or はじめから使う), noted before
   * their data is erased, until the next user claims the database: a session of theirs still kept,
   * the app having ended on the way, goes on erasing rather than showing their data or signing in as
   * them.
   */
  val erased: String = "",
  /** Why [erased] is let go of, as `AccountState.Erasing.Why` names it. */
  val erasedWhy: String = "",
  /** The sync schema the values were taken under (`SYNC_SCHEMA`). */
  val schema: Int = SYNC_SCHEMA,
  /**
   * はじめの設定 is done on the device, or patterns came: not asked again, even once every pattern is
   * deleted, nor after a switch to an account in use. Cleared as the device lets go of its user, so
   * whoever it is next starts with it.
   */
  val firstRunDone: Boolean = false,
) {
  val last: HlcTime
    get() = HlcTime(lastMs, lastCounter.toUInt())

  fun withLast(time: HlcTime) = copy(lastMs = time.ms, lastCounter = time.counter.toLong())

  /** The device's time [now] corrected to the server's (HLC), whatever its own clock says. */
  fun corrected(now: Long): Long = now + offsetMs
}

/**
 * A group the user is in, as their User DO sends it (spec/sync-protocol.md, Groups): its name and
 * mark as last heard, for their list of groups.
 */
@Entity(tableName = "groups")
data class GroupRow(
  @PrimaryKey val id: String,
  val name: String,
  /** When the user joined, in ms since the epoch: the list's order. */
  val joinedAtMs: Long,
  @Embedded val mark: GroupMarkValue,
)

/**
 * A group's mark (/design's GroupMark; proto GroupMark): one emoji, one of the mark icons by name,
 * letters in one of the mark palette's colors, or one of the group's photos.
 */
data class GroupMarkValue(
  val emoji: String = "",
  val icon: String = "",
  val letter: String = "",
  val color: Int = 0,
  val photoId: String = "",
)

/**
 * The user's usual name and photo, and the shape their marks are drawn in (spec/sync-protocol.md,
 * Profile), as their User DO last sent them: each group shows them unless the user gave it their
 * own. One row, none before the user sets one.
 */
@Entity(tableName = "profile")
data class ProfileRow(
  @PrimaryKey val id: Int = 1,
  /** Empty for none. */
  val name: String,
  /** One of the user's own photos (/v1/me/photos/{id}); empty for none. */
  val photoId: String,
  /** The shape the account last said the marks are drawn in, a [MarkStyle]'s id; empty before any device sent it. */
  val markStyle: String = "",
  /** Icons drawn filled, as the account last said. */
  val markFill: Boolean = true,
)

// What a group's socket brings (spec/sync-protocol.md, Groups; Group projection): who is in the
// group, and each member's shared days, patterns and repeating orders, kept for each group as the
// server last sent them, or as the user's edit of a calendar they may edit set them (Editors).

/** Someone in a group, as they appear in it. */
@Entity(tableName = "groupMembers", primaryKeys = ["groupId", "userId"])
data class GroupMemberRow(
  val groupId: String,
  val userId: String,
  val displayName: String,
  /** When they joined, in ms since the epoch: the group's order. */
  val joinedAtMs: Long,
  /** They left: kept for the name on their lines in the chats. */
  val left: Boolean,
  /** Their account is deleted: no name, and their lines taken back. */
  val deleted: Boolean,
  /** displayName is a name of their own for this group, not their usual one. */
  val ownName: Boolean,
  /** Their photo as the group shows it; empty for none. */
  val photoId: String,
  /** photoId is the group's own for them, or none on purpose. */
  val ownPhoto: Boolean,
  /** The shape they draw their marks in; empty before it is known. */
  val markStyle: String,
  val markFill: Boolean,
  /** The ids of their calendars they show the group, as a JSON array; null, the "" calendar alone. */
  val shownCalendars: String? = null,
  /** Who edits each of those others may, the [Editors] by its id, as JSON; null for none. */
  val editedCalendars: String? = null,
)

/** A member's day as the group sees it: its pattern and times only. */
@Entity(tableName = "memberDays", primaryKeys = ["groupId", "userId", "calendarId", "date"])
data class MemberDayRow(
  val groupId: String,
  val userId: String,
  val date: String,
  val pattern: String? = null,
  val start: String? = null,
  val end: String? = null,
  @ColumnInfo(defaultValue = "") val calendarId: String,
)

/**
 * One of a member's patterns, so the group can draw their marks: as the member's own row holds it,
 * its calendar with it.
 */
@Entity(tableName = "memberPatterns", primaryKeys = ["groupId", "userId", "calendarId", "id"])
data class MemberPatternRow(val groupId: String, val userId: String, @Embedded val pattern: PatternRow)

/** The order of the patterns of a member's calendar, as the member's own rows hold it, for those who may edit it. */
@Entity(tableName = "memberPatternOrder", primaryKeys = ["groupId", "userId", "calendarId", "position"])
data class MemberPatternOrderRow(val groupId: String, val userId: String, @Embedded val order: PatternOrderRow)

/** One of a member's repeating orders, in their timeline's order, as the member's own row holds it, its calendar with it. */
@Entity(tableName = "memberOrders", primaryKeys = ["groupId", "userId", "calendarId", "position"])
data class MemberOrderRow(val groupId: String, val userId: String, @Embedded val order: RepeatOrderRow)

/**
 * One of a member's calendars the group is shown (`MemberCalendar`): its `pochical.v1.Calendar`
 * encoded, its name, what its blank days mean and its シフトの期間. One whose owner changed
 * ([movedToUser] not empty; spec/sync-protocol.md, Passing a calendar on) is theirs no more, its
 * calendar an empty one, and says where it went, to whom and by which id, for what the device keeps
 * of it to find it there ([CalendarMoves]); it stays after they left.
 */
@Entity(tableName = "memberCalendars", primaryKeys = ["groupId", "userId", "calendarId"])
class MemberCalendarRow(
  val groupId: String,
  val userId: String,
  val calendarId: String,
  val calendar: ByteArray,
  @ColumnInfo(defaultValue = "") val movedToUser: String = "",
  @ColumnInfo(defaultValue = "") val movedToCalendar: String = "",
)

/**
 * When a group ends for everyone (spec/sync-protocol.md, A group's end), in ms since the epoch, as
 * its socket last said with its name and mark: a row only for a group with an end. The user's own
 * socket never says it, so it is kept apart from their list of groups ([GroupRow]), which that
 * socket writes and a Reset of it empties.
 */
@Entity(tableName = "groupEnds")
data class GroupEndRow(@PrimaryKey val groupId: String, val endsAtMs: Long)

/** How far the device has taken a group's log. */
@Entity(tableName = "groupCursors")
data class GroupCursorRow(@PrimaryKey val groupId: String, val cursor: Long)
