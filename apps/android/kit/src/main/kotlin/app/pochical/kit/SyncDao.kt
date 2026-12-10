package app.pochical.kit

import androidx.room3.Dao
import androidx.room3.Insert
import androidx.room3.Query
import androidx.room3.Upsert
import kotlinx.coroutines.flow.Flow

/** What sync reads and writes, each call inside the transaction `AppDatabase.write` opens. */
@Dao
internal interface SyncDao : ChatDao {
  @Query("SELECT * FROM syncState WHERE id = 1") suspend fun syncState(): SyncState?

  /** What the device adds to its own time to correct it (HLC), 0 before its first Welcome. */
  @Query("SELECT COALESCE((SELECT offsetMs FROM syncState WHERE id = 1), 0)") fun offsetMs(): Flow<Long>

  @Upsert suspend fun upsert(state: SyncState)

  @Query("SELECT COALESCE((SELECT firstRunDone FROM syncState WHERE id = 1), 0)") fun firstRunDone(): Flow<Boolean>

  // The person's own days, patterns and orders, each of the calendar it is read or written in.

  @Query("SELECT * FROM days WHERE calendarId = :calendarId AND date = :date") suspend fun day(calendarId: String, date: String): DayRow?

  @Query("SELECT * FROM days WHERE calendarId = :calendarId AND date >= :from AND date <= :through")
  suspend fun days(calendarId: String, from: String, through: String): List<DayRow>

  /** The days with a memo, the date's and of no calendar, kept as the `""` calendar's (spec/shift-patterns.md, A day's memo). */
  @Query("SELECT * FROM days WHERE calendarId = '' AND note IS NOT NULL") suspend fun notes(): List<DayRow>

  @Upsert suspend fun upsert(day: DayRow)

  @Query("DELETE FROM days WHERE calendarId = :calendarId AND date = :date") suspend fun deleteDay(calendarId: String, date: String)

  @Upsert suspend fun upsert(pattern: PatternRow)

  @Query("DELETE FROM patterns WHERE calendarId = :calendarId AND id = :id") suspend fun deletePattern(calendarId: String, id: String)

  @Insert suspend fun insertPatternOrder(rows: List<PatternOrderRow>)

  @Query("DELETE FROM patternOrder WHERE calendarId = :calendarId") suspend fun deletePatternOrder(calendarId: String)

  @Insert suspend fun insertRepeatOrders(rows: List<RepeatOrderRow>)

  @Query("DELETE FROM repeatOrders WHERE calendarId = :calendarId") suspend fun deleteRepeatOrders(calendarId: String)

  @Query("SELECT * FROM calendars WHERE id = :id") suspend fun calendar(id: String): CalendarRow?

  @Query("SELECT * FROM calendars") suspend fun calendars(): List<CalendarRow>

  @Query("SELECT calendarId FROM calendarOrder ORDER BY position") suspend fun calendarOrder(): List<String>

  /**
   * Whether the "" calendar is deleted: it has no row, though a value of it was heard or waits, which
   * shows as no row only when it holds no calendar. With none heard it is kept, as nothing set.
   */
  @Query(
    "SELECT NOT EXISTS(SELECT 1 FROM calendars WHERE id = '') AND " +
      "(EXISTS(SELECT 1 FROM serverValues WHERE `key` = 'calendar/') OR EXISTS(SELECT 1 FROM outbox WHERE `key` = 'calendar/'))"
  )
  suspend fun originalCalendarDeleted(): Boolean

  @Upsert suspend fun upsert(calendar: CalendarRow)

  @Query("DELETE FROM calendars WHERE id = :id") suspend fun deleteCalendar(id: String)

  @Insert suspend fun insertCalendarOrder(rows: List<CalendarOrderRow>)

  @Query("DELETE FROM calendarOrder") suspend fun deleteCalendarOrder()

  @Query("SELECT * FROM calendarShares WHERE groupId = :groupId") suspend fun calendarShares(groupId: String): CalendarSharesRow?

  @Upsert suspend fun upsert(shares: CalendarSharesRow)

  @Query("SELECT * FROM hiddenCalendars") suspend fun hiddenCalendars(): List<HiddenCalendarRow>

  @Insert suspend fun insertHiddenCalendars(rows: List<HiddenCalendarRow>)

  @Query("DELETE FROM hiddenCalendars") suspend fun deleteHiddenCalendars()

  /** The members' calendars whose owner changed, each saying where it went. */
  @Query("SELECT * FROM memberCalendars WHERE movedToUser != ''") suspend fun calendarsMoved(): List<MemberCalendarRow>

  @Upsert suspend fun upsert(coworker: CoworkerRow)

  @Query("DELETE FROM coworkers WHERE id = :id") suspend fun deleteCoworker(id: String)

  @Query("SELECT coworkerId FROM coworkerOrder ORDER BY position")
  suspend fun coworkerOrder(): List<String>

  @Query("SELECT patterns.* $PATTERNS_IN_ORDER") suspend fun patterns(calendarId: String): List<PatternRow>

  @Query("SELECT EXISTS(SELECT 1 FROM patterns)") suspend fun holdsPatterns(): Boolean

  @Query("SELECT * FROM repeatOrders WHERE calendarId = :calendarId ORDER BY position")
  suspend fun repeatOrders(calendarId: String): List<RepeatOrderRow>

  @Query("SELECT coworkers.id $COWORKERS_IN_ORDER") suspend fun coworkerIds(): List<String>

  @Query("SELECT coworkers.* $COWORKERS_IN_ORDER") suspend fun coworkers(): List<CoworkerRow>

  @Insert suspend fun insertCoworkerOrder(rows: List<CoworkerOrderRow>)

  @Query("DELETE FROM coworkerOrder") suspend fun deleteCoworkerOrder()

  @Upsert suspend fun upsert(preference: PreferenceRow)

  @Query("DELETE FROM preferences WHERE `key` = :key") suspend fun deletePreference(key: String)

  @Query("DELETE FROM days") suspend fun deleteDays()

  @Query("DELETE FROM patterns") suspend fun deletePatterns()

  @Query("DELETE FROM patternOrder") suspend fun deleteAllPatternOrders()

  @Query("DELETE FROM repeatOrders") suspend fun deleteAllRepeatOrders()

  @Query("DELETE FROM calendars") suspend fun deleteCalendars()

  @Query("DELETE FROM calendarShares") suspend fun deleteCalendarShares()

  @Query("DELETE FROM coworkers") suspend fun deleteCoworkers()

  @Query("DELETE FROM preferences") suspend fun deletePreferences()

  @Query("SELECT * FROM serverValues WHERE `key` = :key") suspend fun serverValue(key: String): ServerValue?

  @Query("SELECT * FROM serverValues") suspend fun serverValues(): List<ServerValue>

  /** The server's day values from the key [first] up to [end], a calendar's "day/YYYY-MM-DD" and "day0", as "0" sorts after "/". */
  @Query("SELECT * FROM serverValues WHERE `key` >= :first AND `key` < :end")
  suspend fun serverDayValues(first: String, end: String): List<ServerValue>

  @Upsert suspend fun upsert(value: ServerValue)

  @Query("DELETE FROM serverValues") suspend fun deleteServerValues()

  @Insert suspend fun insert(edit: OutboxEdit)

  @Query("SELECT * FROM outbox ORDER BY id") suspend fun outbox(): List<OutboxEdit>

  @Query("SELECT * FROM outbox WHERE id > :id ORDER BY id") suspend fun outboxAfter(id: Long): List<OutboxEdit>

  @Query("SELECT * FROM outbox WHERE opId IN (:opIds)") suspend fun outboxEdits(opIds: List<String>): List<OutboxEdit>

  @Query("SELECT * FROM outbox WHERE clearFrom IS NOT NULL") suspend fun waitingOrders(): List<OutboxEdit>

  /** The waiting day edits from the key [first] up to [end], as [serverDayValues] takes them, in outbox order. */
  @Query("SELECT * FROM outbox WHERE `key` >= :first AND `key` < :end ORDER BY id")
  suspend fun waitingDayEdits(first: String, end: String): List<OutboxEdit>

  @Query("SELECT EXISTS(SELECT 1 FROM outbox WHERE `key` = :key)") suspend fun isWaiting(key: String): Boolean

  @Query("DELETE FROM outbox WHERE opId IN (:opIds)") suspend fun deleteOutboxEdits(opIds: List<String>)

  @Query("UPDATE outbox SET change = :change WHERE id = :id") suspend fun restamp(id: Long, change: ByteArray)

  /** The newest edit in the outbox, null when none waits. */
  @Query("SELECT MAX(id) FROM outbox") fun lastWaiting(): Flow<Long?>

  @Insert suspend fun insert(edit: EditorOutboxRow)

  /** The edits of other members' calendars waiting in the group, after [after], in order. */
  @Query("SELECT * FROM editorOutbox WHERE groupId = :groupId AND id > :after ORDER BY id")
  suspend fun editorOutbox(groupId: String, after: Long = 0): List<EditorOutboxRow>

  @Query("SELECT * FROM editorOutbox ORDER BY id") suspend fun allEditorOutbox(): List<EditorOutboxRow>

  @Query("SELECT DISTINCT groupId FROM editorOutbox") suspend fun editorOutboxGroups(): List<String>

  @Query("SELECT * FROM editorOutbox WHERE opId IN (:opIds)") suspend fun editorEdits(opIds: List<String>): List<EditorOutboxRow>

  @Query("DELETE FROM editorOutbox WHERE opId IN (:opIds)") suspend fun deleteEditorEdits(opIds: List<String>)

  @Query("DELETE FROM editorOutbox WHERE groupId = :groupId AND ownerId = :ownerId AND calendarId = :calendarId")
  suspend fun deleteEditorEdits(groupId: String, ownerId: String, calendarId: String)

  @Query("DELETE FROM editorOutbox WHERE groupId = :groupId") suspend fun deleteEditorOutbox(groupId: String)

  @Query("DELETE FROM editorOutbox") suspend fun deleteAllEditorOutbox()

  @Query("UPDATE editorOutbox SET change = :change WHERE id = :id") suspend fun restampEditorEdit(id: Long, change: ByteArray)

  /** The group's newest editor edit waiting, null when none does. */
  @Query("SELECT MAX(id) FROM editorOutbox WHERE groupId = :groupId") fun lastEditorWaiting(groupId: String): Flow<Long?>

  @Upsert suspend fun upsert(profile: ProfileRow)

  @Query("DELETE FROM profile") suspend fun deleteProfile()

  @Upsert suspend fun upsert(group: GroupRow)

  @Query(
    "UPDATE groups SET name = :name, emoji = :emoji, icon = :icon, letter = :letter, color = :color, " +
      "photoId = :photoId WHERE id = :id"
  )
  suspend fun updateGroup(
    id: String,
    name: String,
    emoji: String,
    icon: String,
    letter: String,
    color: Int,
    photoId: String,
  )

  @Query("DELETE FROM groups WHERE id = :id") suspend fun deleteGroup(id: String)

  /** The photos of the group's faces the device knows: its members' and its mark's. */
  @Query("SELECT photoId FROM groupMembers WHERE groupId = :id AND photoId != '' UNION SELECT photoId FROM groups WHERE id = :id AND photoId != ''")
  suspend fun groupFaces(id: String): List<String>

  @Query("SELECT EXISTS(SELECT 1 FROM groups WHERE id = :id)") suspend fun isListed(id: String): Boolean

  /** The groups the user is in, in the order the app lists them. */
  @Query("SELECT id FROM groups ORDER BY joinedAtMs") suspend fun groupIds(): List<String>

  @Query("SELECT * FROM groups ORDER BY joinedAtMs") suspend fun groups(): List<GroupRow>

  @Query("DELETE FROM groups") suspend fun deleteGroups()

  @Query("SELECT COUNT(*) FROM groups") suspend fun groupCount(): Int

  // What the device holds, as the server counts an account's: of every calendar the person holds.

  @Query("SELECT COUNT(*) FROM days WHERE pattern IS NOT NULL AND pattern != ''") suspend fun shiftDayCount(): Int

  @Query("SELECT EXISTS(SELECT 1 FROM repeatOrders)") suspend fun repeats(): Boolean

  @Query("SELECT COUNT(*) FROM coworkers") suspend fun coworkerCount(): Int

  @Upsert suspend fun upsert(member: GroupMemberRow)

  /** Everyone in the group in the order they joined, those who left too. */
  @Query("SELECT * FROM groupMembers WHERE groupId = :groupId ORDER BY joinedAtMs") suspend fun groupMembers(groupId: String): List<GroupMemberRow>

  // A member's calendar [calendarId] as the group holds it, for one who may edit it (OwnCalendar.kt).

  @Query(
    "SELECT date, pattern, start, `end`, NULL AS note, NULL AS people, calendarId FROM memberDays " +
      "WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId AND date >= :from AND date <= :through"
  )
  suspend fun othersDays(groupId: String, userId: String, calendarId: String, from: String, through: String): List<DayRow>

  @Query("SELECT memberPatterns.* $MEMBER_PATTERNS_IN_ORDER")
  suspend fun othersPatterns(groupId: String, userId: String, calendarId: String): List<MemberPatternRow>

  @Query("SELECT * FROM memberOrders WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId ORDER BY position")
  suspend fun othersOrders(groupId: String, userId: String, calendarId: String): List<MemberOrderRow>

  @Query("SELECT * FROM memberCalendars WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId AND movedToUser = ''")
  suspend fun memberCalendar(groupId: String, userId: String, calendarId: String): MemberCalendarRow?

  @Query("SELECT * FROM memberDays WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId AND date = :date")
  suspend fun memberDay(groupId: String, userId: String, calendarId: String, date: String): MemberDayRow?

  @Upsert suspend fun upsert(day: MemberDayRow)

  @Query("DELETE FROM memberDays WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId AND date = :date")
  suspend fun deleteMemberDay(groupId: String, userId: String, calendarId: String, date: String)

  /** The days of a member's calendar from [from] on, "YYYY-MM-DD", as a new job's order takes them back. */
  @Query("DELETE FROM memberDays WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId AND date >= :from")
  suspend fun deleteMemberDaysFrom(groupId: String, userId: String, calendarId: String, from: String)

  @Upsert suspend fun upsert(pattern: MemberPatternRow)

  @Query("DELETE FROM memberPatterns WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId AND id = :id")
  suspend fun deleteMemberPattern(groupId: String, userId: String, calendarId: String, id: String)

  @Insert suspend fun insertMemberPatternOrder(rows: List<MemberPatternOrderRow>)

  @Query("DELETE FROM memberPatternOrder WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId")
  suspend fun deleteMemberPatternOrder(groupId: String, userId: String, calendarId: String)

  @Query("DELETE FROM memberPatternOrder WHERE groupId = :groupId AND userId = :userId")
  suspend fun deleteMemberPatternOrders(groupId: String, userId: String)

  @Query("DELETE FROM memberPatternOrder WHERE groupId = :groupId") suspend fun deleteGroupPatternOrders(groupId: String)

  @Query("DELETE FROM memberPatternOrder") suspend fun deleteAllMemberPatternOrders()

  @Insert suspend fun insertMemberOrders(rows: List<MemberOrderRow>)

  @Query("DELETE FROM memberOrders WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId")
  suspend fun deleteMemberCalendarOrders(groupId: String, userId: String, calendarId: String)

  @Upsert suspend fun upsert(calendar: MemberCalendarRow)

  @Query("DELETE FROM memberCalendars WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId")
  suspend fun deleteMemberCalendar(groupId: String, userId: String, calendarId: String)

  /** Where those whose owner changed went stays. */
  @Query("DELETE FROM memberCalendars WHERE groupId = :groupId AND userId = :userId AND movedToUser = ''")
  suspend fun deleteMemberCalendars(groupId: String, userId: String)

  @Query("DELETE FROM memberCalendars WHERE groupId = :groupId") suspend fun deleteGroupCalendars(groupId: String)

  @Query("DELETE FROM memberCalendars") suspend fun deleteAllMemberCalendars()

  @Query("DELETE FROM memberDays WHERE groupId = :groupId AND userId = :userId")
  suspend fun deleteMemberDays(groupId: String, userId: String)

  @Query("DELETE FROM memberPatterns WHERE groupId = :groupId AND userId = :userId")
  suspend fun deleteMemberPatterns(groupId: String, userId: String)

  @Query("DELETE FROM memberOrders WHERE groupId = :groupId AND userId = :userId")
  suspend fun deleteMemberOrders(groupId: String, userId: String)

  @Query("DELETE FROM groupMembers WHERE groupId = :groupId") suspend fun deleteGroupMembers(groupId: String)

  @Query("DELETE FROM memberDays WHERE groupId = :groupId") suspend fun deleteGroupDays(groupId: String)

  @Query("DELETE FROM memberPatterns WHERE groupId = :groupId") suspend fun deleteGroupPatterns(groupId: String)

  @Query("DELETE FROM memberOrders WHERE groupId = :groupId") suspend fun deleteGroupOrders(groupId: String)

  @Query("SELECT cursor FROM groupCursors WHERE groupId = :groupId") suspend fun groupCursor(groupId: String): Long?

  @Upsert suspend fun upsert(cursor: GroupCursorRow)

  @Query("DELETE FROM groupCursors WHERE groupId = :groupId") suspend fun deleteGroupCursor(groupId: String)

  @Upsert suspend fun upsert(end: GroupEndRow)

  @Query("DELETE FROM groupEnds WHERE groupId = :groupId") suspend fun deleteGroupEnd(groupId: String)

  @Query("DELETE FROM groupEnds") suspend fun deleteGroupEnds()

  @Query("DELETE FROM outbox") suspend fun deleteOutbox()

  @Query("DELETE FROM groupMembers") suspend fun deleteAllMembers()

  @Query("DELETE FROM memberDays") suspend fun deleteAllMemberDays()

  @Query("DELETE FROM memberPatterns") suspend fun deleteAllMemberPatterns()

  @Query("DELETE FROM memberOrders") suspend fun deleteAllMemberOrders()

  @Query("DELETE FROM groupCursors") suspend fun deleteGroupCursors()

}
