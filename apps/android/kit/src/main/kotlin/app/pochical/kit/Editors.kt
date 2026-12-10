package app.pochical.kit

import app.pochical.v1.Calendar
import app.pochical.v1.CalendarEditors
import app.pochical.v1.CalendarShare
import app.pochical.v1.calendarEditor
import app.pochical.v1.calendarEditors
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// Who edits a calendar in a group besides its owner (spec/sync-protocol.md, Editors), and the
// calendars on the person's home: their own and those others let them edit (spec/calendar.md,
// Calendars: Home), by spec/vectors/calendars.json.

/** 編集できる人 of a calendar in a group: [everyone] in it, or the [people] picked. */
@Serializable
data class Editors(val everyone: Boolean = false, val people: List<Editor> = emptyList()) {
  /** Someone picked, as of the joining they were picked in ([joinedAtMs], `GroupMemberRow.joinedAtMs`). */
  @Serializable data class Editor(val userId: String, val joinedAtMs: Long)

  /** The editors as the wire carries them, unset for no one. */
  internal val wire: CalendarEditors?
    get() =
      if (this == none) null
      else
        calendarEditors {
          everyone = this@Editors.everyone
          people +=
            this@Editors.people.map { editor ->
              calendarEditor {
                userId = editor.userId
                joinedAtMs = editor.joinedAtMs
              }
            }
        }

  companion object {
    /** 自分だけ: the calendar's owner alone. */
    val none = Editors()

    fun of(editors: CalendarEditors) = Editors(editors.everyone, editors.peopleList.map { Editor(it.userId, it.joinedAtMs) })
  }
}

/** Who edits the calendar there besides its owner. */
val CalendarShare.editing: Editors
  get() = if (hasEditors()) Editors.of(editors) else Editors.none

/**
 * Whether [userId], who joined the group at [joinedAtMs], edits a calendar someone else shows it
 * (spec/vectors/calendars.json, mayEdit): one who left and came back is picked no more.
 */
fun mayEdit(editors: Editors?, userId: String, joinedAtMs: Long): Boolean =
  editors != null && (editors.everyone || Editors.Editor(userId, joinedAtMs) in editors.people)

/** The editors of each of [shares], a member's calendars others edit, by its id, as the member's row keeps them. */
internal fun editorsJson(shares: List<CalendarShare>): String? =
  if (shares.isEmpty()) null else Json.encodeToString(shares.associate { it.calendarId to it.editing })

/** Who edits each of the member's calendars in the group, by its id; none for one its owner alone edits. */
internal val GroupMemberRow.editors: Map<String, Editors>
  get() = editedCalendars?.let { Json.decodeFromString<Map<String, Editors>>(it) }.orEmpty()

/** The calendar as those kept off home name it, the group it is edited in aside. */
internal val CalendarId.hidden: HiddenCalendarRow
  get() =
    when (this) {
      is CalendarId.Own -> HiddenCalendarRow(ownerId = "", calendarId = id)
      is CalendarId.Others -> HiddenCalendarRow(ownerId, id)
    }

/**
 * The calendars カレンダー lists: the person's [own], then those they may edit ([editable], by group,
 * member and the member's order), one edited in several groups once, as of the first.
 */
internal fun listed(own: List<CalendarId.Own>, editable: List<CalendarId.Others>): List<CalendarId> = own + editable.distinctBy { it.hidden }

/**
 * Those of them on the person's home (spec/vectors/calendars.json, home): the ones not [hidden],
 * else the first of their own.
 */
internal fun homeCalendars(own: List<CalendarId.Own>, editable: List<CalendarId.Others>, hidden: Set<HiddenCalendarRow>): List<CalendarId> =
  listed(own, editable).filter { it.hidden !in hidden }.ifEmpty { own.take(1) }

/**
 * Someone else's calendar [calendar] as the group holds it, null while its value has not come: it
 * pages by its own シフトの期間, else the month, as the account's of before is its owner's alone.
 */
internal suspend fun SyncDao.othersValue(calendar: CalendarId.Others): Calendar? {
  val value =
    memberCalendar(calendar.groupId, calendar.ownerId, calendar.id)?.let { Calendar.parseFrom(it.calendar) }
      ?: KeptCalendar.original.value.takeIf { calendar.id == ORIGINAL_CALENDAR }
  return value?.let { if (it.hasPeriodStartDay()) it else it.toBuilder().setPeriodStartDay(ShiftPeriod().start).build() }
}

/** The calendars of others the person may edit in the group [groupId], by member and the member's order. */
private suspend fun SyncDao.editable(groupId: String): Map<CalendarId.Others, KeptCalendar> {
  val me = state().owner
  val members = groupMembers(groupId).filterNot { it.left }
  val joinedAtMs = members.find { it.userId == me }?.joinedAtMs ?: return emptyMap()
  return buildMap {
    for (owner in members) {
      if (owner.userId == me) continue
      val editors = owner.editors
      for (calendarId in owner.calendarsShown) {
        if (!mayEdit(editors[calendarId], me, joinedAtMs)) continue
        val id = CalendarId.Others(groupId, owner.userId, calendarId)
        othersValue(id)?.let { put(id, KeptCalendar(id, it, CalendarOwner(owner.displayName, owner.photoId))) }
      }
    }
  }
}

/** Whether the person may enter [calendar] now: one of their own they keep, or someone else's they edit. */
internal suspend fun SyncDao.mayEnter(calendar: CalendarId): Boolean =
  when (calendar) {
    is CalendarId.Own -> keptCalendars().any { it.id == calendar }
    is CalendarId.Others -> isListed(calendar.groupId) && calendar in editable(calendar.groupId)
  }

/**
 * Every calendar カレンダー lists, each saying whether it is on home ([KeptCalendar.onHome]), read in
 * the transaction it runs in.
 */
internal suspend fun SyncDao.listedCalendars(): List<KeptCalendar> {
  val own = keptCalendars().associateBy { CalendarId.Own(it.id.id) }
  val editable = buildMap { for (groupId in groupIds()) putAll(editable(groupId)) }
  val home = homeCalendars(own.keys.toList(), editable.keys.toList(), hiddenCalendars().toSet())
  return listed(own.keys.toList(), editable.keys.toList()).map { id -> (own + editable).getValue(id).copy(onHome = id in home) }
}
