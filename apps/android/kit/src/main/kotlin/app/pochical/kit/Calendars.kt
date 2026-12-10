package app.pochical.kit

import app.pochical.v1.Calendar
import app.pochical.v1.CalendarShare
import app.pochical.v1.CalendarShares
import app.pochical.v1.calendarShare
import app.pochical.v1.calendarShares
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json

// The user's calendars as the device keeps them (spec/sync-protocol.md, Calendars): each one's
// value, their order and which each group is shown, as the server sent them or a waiting edit set
// them, and how the apps list them and pick one (spec/vectors/calendars.json).

private val idsSerializer = ListSerializer(String.serializer())

/** Calendar ids as a row keeps them, a JSON array, so "" and none are told apart. */
internal fun calendarIdsJson(ids: List<String>): String = Json.encodeToString(idsSerializer, ids)

/** The calendar as the row keeps it. */
val CalendarRow.value: Calendar
  get() = Calendar.parseFrom(calendar)

/** What the calendar's blank days mean. */
val CalendarRow.blanks: Blanks
  get() = Blanks.of(value.blanks)

/** The ids of the calendars the member shows the group, in their order; the "" calendar alone while none are said. */
internal val GroupMemberRow.calendarsShown: List<String>
  get() = shownCalendars?.let { Json.decodeFromString(idsSerializer, it) } ?: listOf(ORIGINAL_CALENDAR)

/** The groups the device holds [userId] in as showing the calendar [calendarId] of theirs. */
internal suspend fun SyncDao.groupsShown(calendarId: String, userId: String): List<String> =
  groupIds().filter { groupId -> groupMembers(groupId).any { it.userId == userId && !it.left && calendarId in it.calendarsShown } }

/** The member shows the group none of their calendars: they only look (見るだけ). */
val GroupMemberRow.onlyLooks: Boolean
  get() = calendarsShown.isEmpty()

/** Whose a calendar of someone else's is, as the group it is edited in knows them: their [name], and their photo there, empty for none. */
data class CalendarOwner(val name: String, val photoId: String)

/**
 * A calendar: its [id] and its [value]. One of the person's own has it whole, so an edit of one field
 * sends the rest as kept, the "" calendar with no value heard being one with nothing set; someone
 * else's has what the group is shown of it.
 */
data class KeptCalendar(
  val id: CalendarId,
  val value: Calendar,
  /** Whose it is, for someone else's the person edits; null for their own. */
  val owner: CalendarOwner? = null,
  /** The calendar menu lists it and the page may show it: not kept off home (ホームに表示しない). */
  val onHome: Boolean = true,
) {
  /** Its own name, empty for none, for which the app names it by what it holds. */
  val name: String
    get() = value.name

  /** What its blank days mean: a calendar of plans' are [Blanks.None]. */
  val blanks: Blanks
    get() = Blanks.of(value.blanks)

  /** A calendar of plans, made as one (予定): its blank days are nothing. */
  val plans: Boolean
    get() = blanks == Blanks.None

  /** Its shifts are reminded of (spec/calendar.md, Reminders). */
  val reminds: Boolean
    get() = switchOn(blanks, if (value.hasRemind()) value.remind else null)

  /** Its shifts are kept in the device's calendar while 自動で反映 is on (Reflecting automatically). */
  val addsToDeviceCalendar: Boolean
    get() = switchOn(blanks, if (value.hasAddToDeviceCalendar()) value.addToDeviceCalendar else null)

  /** The シフトの期間 it pages by, [account] the account's of before ([calendarPeriod]). */
  fun period(account: ShiftPeriod): ShiftPeriod = calendarPeriod(blanks, value.ownPeriod, account)

  /** Its changes are said in the group it is shown as [share] (spec/vectors/calendars.json, notify). */
  fun tells(share: CalendarShare): Boolean = switchOn(blanks, if (share.hasNotifyChanges()) share.notifyChanges else null)

  companion object {
    /** The "" calendar with no value heard: one with nothing set. */
    val original = KeptCalendar(CalendarId.original, Calendar.getDefaultInstance())
  }
}

/** What the group [group] is shown while nothing is kept for it: the "" calendar alone, with nothing set. */
internal fun sharesUnset(group: String): CalendarShares = calendarShares {
  groupId = group
  calendars += calendarShare { calendarId = ORIGINAL_CALENDAR }
}

/** Which of the person's calendars the group [group] is shown, as the row keeps it or with none ([sharesUnset]). */
internal fun CalendarSharesRow?.shares(group: String): CalendarShares = this?.let { CalendarShares.parseFrom(it.shares) } ?: sharesUnset(group)

/** Which of the person's calendars the group [groupId] is shown, again whenever sync or an edit changes it. */
fun Values.calendarShares(groupId: String): Flow<CalendarShares> = calendarSharesRow(groupId).map { it.shares(groupId) }

/** How the group is shown the person's calendar [calendarId], null while it is not. */
fun CalendarShares.share(calendarId: String): CalendarShare? = calendarsList.find { it.calendarId == calendarId }

/** The calendar's own シフトの期間, the day its pages start on, null unset. */
val Calendar.ownPeriod: Int?
  get() = if (hasPeriodStartDay()) periodStartDay else null

/**
 * The シフトの期間 a calendar of [blanks] pages by (spec/calendar.md, The shift period;
 * spec/vectors/calendars.json, period): its [own] (`period_start_day`, null unset), else [account],
 * the account's period.v2, which every calendar had before each had its own; a calendar of plans
 * by the month whatever it keeps. An own day no month has, as a newer app might keep, reads as unset.
 */
fun calendarPeriod(blanks: Blanks, own: Int?, account: ShiftPeriod): ShiftPeriod =
  when {
    blanks == Blanks.None -> ShiftPeriod()
    own != null && own in ShiftPeriod.STARTS -> ShiftPeriod(own)
    else -> account
  }

/**
 * Whether a calendar's switch, リマインド, 端末カレンダーに追加 or a group's 変更を知らせる, is on, [set] as
 * kept, null unset: as set, else on but for a calendar of plans (spec/vectors/calendars.json,
 * switches and notify).
 */
fun switchOn(blanks: Blanks, set: Boolean?): Boolean = set ?: (blanks != Blanks.None)

/**
 * The calendars in the order the apps list them (spec/vectors/calendars.json, shown): those [order]
 * names that are [kept], each once, in its order, then the kept ones it does not name, by id, "" first.
 */
fun shownCalendars(kept: Collection<String>, order: List<String>): List<String> {
  val named = order.filter { it in kept }.distinct()
  return named + kept.filter { it !in named }.sorted()
}

/**
 * The calendars カレンダー shows (spec/vectors/calendars.json, together), one its month and more side by
 * side: those [picked] among [shown], the calendars in the order the apps list them, in that order,
 * else the first of them alone.
 */
fun <Id> calendarsTogether(picked: List<Id>?, shown: List<Id>): List<Id> = shown.filter { it in picked.orEmpty() }.ifEmpty { shown.take(1) }

/**
 * What a tap on [tapped] in the calendar menu makes of [picked], what カレンダー shows
 * (spec/vectors/calendars.json, checked), in the order of [shown]: taken out while another stays, put
 * in when it is not there, the last one left staying.
 */
fun <Id> calendarsChecked(tapped: Id, picked: List<Id>, shown: List<Id>): List<Id> =
  shown.filter { (it in picked) != (it == tapped) }.ifEmpty { picked }

/**
 * The calendar a widget reads (spec/vectors/calendars.json, widget): its [picked] one while it is
 * among [shown], else the first of them.
 */
fun calendarPicked(picked: String?, shown: List<String>): String = picked?.takeIf { it in shown } ?: shown.firstOrNull() ?: ORIGINAL_CALENDAR

/**
 * The calendar what answers without a calendar picked reads, the launcher's 今日のシフト and 次の休み
 * (spec/shortcuts.md; spec/vectors/calendars.json, fixed): the first of [shown], the calendars in
 * the order the apps list them, that is a calendar of shifts, else the first of them.
 */
fun fixedCalendar(shown: List<KeptCalendar>): CalendarId = (shown.firstOrNull { !it.plans } ?: shown.firstOrNull())?.id ?: CalendarId.original

/** The person's own calendars in the order the apps list them, read in the transaction it runs in. */
internal suspend fun SyncDao.keptCalendars(): List<KeptCalendar> {
  val values = calendars().associate { it.id to it.value }.toMutableMap()
  if (ORIGINAL_CALENDAR !in values && !originalCalendarDeleted()) values[ORIGINAL_CALENDAR] = KeptCalendar.original.value
  return shownCalendars(values.keys, calendarOrder()).map { KeptCalendar(CalendarId.Own(it), values.getValue(it)) }
}

/** Those that are the person's own, which the widgets and the groups' 見せる are of. */
val List<KeptCalendar>.own: List<KeptCalendar>
  get() = filter { it.id is CalendarId.Own }

/**
 * Every calendar カレンダー lists, the person's own in their order and then those others let them
 * edit ([listedCalendars]), again whenever sync or an edit changes them.
 */
fun AppDatabase.calendars(): Flow<List<KeptCalendar>> =
  invalidationTracker
    .createFlow("calendars", "calendarOrder", "serverValues", "outbox", "hiddenCalendars", "calendarMoves", "groups", "groupMembers", "memberCalendars", "syncState")
    .map { read { listedCalendars() } }
    .distinctUntilChanged()
