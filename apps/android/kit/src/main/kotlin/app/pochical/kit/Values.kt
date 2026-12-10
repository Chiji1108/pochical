package app.pochical.kit

import androidx.room3.Dao
import androidx.room3.Query
import kotlinx.coroutines.flow.Flow

/** The patterns of the calendar `:calendarId` in their order, one the order does not name yet after those it does, by id. */
internal const val PATTERNS_IN_ORDER =
  "FROM patterns LEFT JOIN " +
    "(SELECT patternId, MIN(position) AS position FROM patternOrder WHERE calendarId = :calendarId GROUP BY patternId) AS placed " +
    "ON placed.patternId = patterns.id WHERE patterns.calendarId = :calendarId ORDER BY placed.position IS NULL, placed.position, patterns.id"

/** The patterns of the member `:userId`'s calendar `:calendarId` in the group `:groupId`, in their order as [PATTERNS_IN_ORDER]. */
internal const val MEMBER_PATTERNS_IN_ORDER =
  "FROM memberPatterns LEFT JOIN " +
    "(SELECT patternId, MIN(position) AS position FROM memberPatternOrder " +
    "WHERE groupId = :groupId AND userId = :userId AND calendarId = :calendarId GROUP BY patternId) AS placed " +
    "ON placed.patternId = memberPatterns.id " +
    "WHERE memberPatterns.groupId = :groupId AND memberPatterns.userId = :userId AND memberPatterns.calendarId = :calendarId " +
    "ORDER BY placed.position IS NULL, placed.position, memberPatterns.id"

/** The coworkers in their order, one the order does not name yet after those it does, by name. */
internal const val COWORKERS_IN_ORDER =
  "FROM coworkers LEFT JOIN " +
    "(SELECT coworkerId, MIN(position) AS position FROM coworkerOrder GROUP BY coworkerId) AS placed " +
    "ON placed.coworkerId = coworkers.id ORDER BY placed.position IS NULL, placed.position, coworkers.name"

/**
 * What the screens read, each a Flow that gives the values as they are and again whenever sync or
 * an edit changes them: the user's own values as the device shows them (the latest waiting edit's,
 * else the server's), their groups, and what each group holds of its members.
 */
@Dao
interface Values {
  /** The days of the person's calendar [calendarId] from [from] through [through], "YYYY-MM-DD", in date order. */
  @Query("SELECT * FROM days WHERE calendarId = :calendarId AND date >= :from AND date <= :through ORDER BY date")
  fun days(calendarId: String, from: String, through: String): Flow<List<DayRow>>

  /** The patterns of the person's calendar [calendarId] in their order; one the order does not name yet comes after those it does. */
  @Query("SELECT patterns.* $PATTERNS_IN_ORDER") fun patterns(calendarId: String): Flow<List<PatternRow>>

  /** Whether any of the person's calendars has a pattern. */
  @Query("SELECT EXISTS(SELECT 1 FROM patterns)") fun hasPatterns(): Flow<Boolean>

  /**
   * Each day's people that notes anyone, of every calendar, as 一緒に働く人 are the account's:
   * coworker ids separated by spaces.
   */
  @Query("SELECT people FROM days WHERE people IS NOT NULL") fun dayPeople(): Flow<List<String>>

  /** The preferences the account holds, each its message's bytes by key. */
  @Query("SELECT * FROM preferences") fun preferences(): Flow<List<PreferenceRow>>

  /** The user's usual name and photo, null before they set either. */
  @Query("SELECT * FROM profile WHERE id = 1") fun profile(): Flow<ProfileRow?>

  /** The user whose data the database holds, as their groups know them; empty while it is no one's. */
  @Query("SELECT owner FROM syncState WHERE id = 1") fun owner(): Flow<String?>

  /** The user's groups in the order they joined them. */
  @Query("SELECT * FROM groups ORDER BY joinedAtMs") fun groups(): Flow<List<GroupRow>>

  /** When the group ends for everyone, in ms since the epoch, as the wire says it: 0 for one with no end. */
  @Query("SELECT COALESCE((SELECT endsAtMs FROM groupEnds WHERE groupId = :groupId), 0)") fun groupEnd(groupId: String): Flow<Long>

  /** Which of the person's calendars the group is shown as kept, none while nothing is ([calendarShares]). */
  @Query("SELECT * FROM calendarShares WHERE groupId = :groupId") fun calendarSharesRow(groupId: String): Flow<CalendarSharesRow?>

  /** Everyone in the group in the order they joined, those who left too, for their lines' names. */
  @Query("SELECT * FROM groupMembers WHERE groupId = :groupId ORDER BY joinedAtMs")
  fun members(groupId: String): Flow<List<GroupMemberRow>>

  // What the group holds of its members is of every calendar of theirs; which they show it is the
  // member's own (groupMembers).

  /**
   * The group's members' own days from [from] through [through], as the group sees them, and every day
   * of those [whole] names.
   */
  @Query(
    "SELECT * FROM memberDays WHERE groupId = :groupId AND (date >= :from AND date <= :through OR userId IN (:whole))"
  )
  fun memberDays(groupId: String, from: String, through: String, whole: List<String> = emptyList()): Flow<List<MemberDayRow>>

  @Query("SELECT * FROM memberPatterns WHERE groupId = :groupId")
  fun memberPatterns(groupId: String): Flow<List<MemberPatternRow>>

  @Query("SELECT * FROM memberOrders WHERE groupId = :groupId ORDER BY userId, calendarId, position")
  fun memberOrders(groupId: String): Flow<List<MemberOrderRow>>

  /** What each of the members' calendars is: its name and what its blank days mean. */
  @Query("SELECT * FROM memberCalendars WHERE groupId = :groupId AND movedToUser = ''")
  fun memberCalendars(groupId: String): Flow<List<MemberCalendarRow>>

  /** Whom the user has blocked (spec/chat.md, Reporting and blocking). */
  @Query("SELECT * FROM blocks") fun blocks(): Flow<List<BlockRow>>

  /** Those the user has blocked as each group they were in with them knows them, for their names and faces. */
  @Query("SELECT * FROM groupMembers WHERE userId IN (SELECT userId FROM blocks) ORDER BY joinedAtMs")
  fun blockedMembers(): Flow<List<GroupMemberRow>>

  /** Everyone in each of the user's groups, those who left too, for their names and faces wherever a chat is listed. */
  @Query("SELECT * FROM groupMembers ORDER BY joinedAtMs") fun allMembers(): Flow<List<GroupMemberRow>>

  /** The chats whose notifications the user turned off (spec/chat.md, Notifications). */
  @Query("SELECT * FROM chatMutes") fun chatMutes(): Flow<List<ChatMuteRow>>

  /** メンションはいつも通知, once the user has set it; null before, when it is on. */
  @Query("SELECT * FROM chatNotificationSettings WHERE id = 1")
  fun chatNotificationSettings(): Flow<ChatNotificationSettingsRow?>
}
