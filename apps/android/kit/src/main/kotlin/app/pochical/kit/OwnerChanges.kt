package app.pochical.kit

import androidx.room3.Entity
import app.pochical.v1.CalendarValue
import app.pochical.v1.LeaveGroupRequest
import app.pochical.v1.OwnerChange
import app.pochical.v1.calendarPass
import app.pochical.v1.leaveGroupRequest
import com.connectrpc.Code
import com.connectrpc.ConnectException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

// A calendar's owner changing (spec/calendar.md, Changing its owner): whom it may change to, who edits
// it after, which calendars leaving a group asks about, what a card offers the reader
// (spec/vectors/calendars.json and chat.json), and where each calendar whose owner changed went.

/**
 * Where a calendar whose owner changed went (spec/sync-protocol.md, Passing a calendar on), as the
 * user's own value of it or a group's says: whose it was, empty for the user's own, and whose and
 * which it is now.
 */
@Entity(tableName = "calendarMoves", primaryKeys = ["ownerId", "calendarId"])
data class CalendarMoveRow(val ownerId: String, val calendarId: String, val toOwnerId: String, val toCalendarId: String)

/** Keeps where the calendar of [ownerId], empty for the user's own, went, when its value says it did. */
internal suspend fun SyncDao.takeMove(ownerId: String, value: CalendarValue) {
  if (value.movedToUser.isNotEmpty()) upsert(CalendarMoveRow(ownerId, value.id, value.movedToUser, value.movedToCalendar))
}

/** The calendars whose owner changed, for what the device keeps of a calendar to find it again (followed). */
class CalendarMoves internal constructor(rows: List<CalendarMoveRow>, private val me: String) {
  private val to = rows.associate { reference(it.ownerId, it.calendarId) to reference(it.toOwnerId, it.toCalendarId) }

  private fun reference(ownerId: String, calendarId: String) = HiddenCalendarRow(if (ownerId == me) "" else ownerId, calendarId)

  /** What [calendar] is now: the one it went to, and where that went after; itself while nothing moved it. */
  internal fun followed(calendar: HiddenCalendarRow): HiddenCalendarRow = generateSequence(calendar, to::get).last()

  /** Those of [among] that [calendars] are now, one gone left out. */
  fun followed(calendars: List<CalendarId>, among: List<CalendarId>): List<CalendarId> =
    calendars.mapNotNull { calendar -> followed(calendar.hidden).let { now -> among.find { it.hidden == now } } }
}

internal suspend fun SyncDao.moves() = CalendarMoves(calendarMoves(), state().owner)

/** The calendars kept off home, each as what it is now. */
internal suspend fun SyncDao.hiddenNow(): List<HiddenCalendarRow> = moves().let { moves -> hiddenCalendars().map(moves::followed).distinct() }

/** The calendars whose owner changed, again whenever another does. */
fun AppDatabase.moves(): Flow<CalendarMoves> = invalidationTracker.createFlow("calendarMoves").map { read { moves() } }

/** Someone in a group, by the group they are met in. */
internal data class PersonIn(val person: String, val group: String)

/** Whom the owner [me], who keeps [own] calendars, may make the owner of one shown to [groups], each with its members. */
internal fun newOwners(me: String, own: Int, groups: List<Pair<String, List<String>>>): List<PersonIn> =
  if (own < 2) emptyList()
  else groups.flatMap { (group, members) -> members.filter { it != me }.map { PersonIn(it, group) } }.distinctBy { it.person }

/** Who of a group's [members] edits a calendar once its owner is [to] and no longer [from], [editors] those who do now. */
internal fun editorsAfter(members: List<String>, editors: List<String>, from: String, to: String): List<String> =
  members.filter { it == from || (it in editors && it != to) }

/**
 * The calendars of [own] leaving [groups] asks about, each with who may be made its owner: those who
 * edit it there, [groups] giving each calendar's editors by its id.
 */
internal fun leavingAsks(own: List<String>, groups: List<Pair<String, Map<String, List<String>>>>): Map<String, List<PersonIn>> =
  if (own.size < 2) emptyMap()
  else
    own
      .associateWith { id -> groups.flatMap { (group, editors) -> editors[id].orEmpty().map { PersonIn(it, group) } }.distinctBy { it.person } }
      .filterValues { it.isNotEmpty() }

/** What a change of owner's card offers the reader (spec/vectors/chat.json, ownerCard). */
enum class OwnerCardPart {
  /** 受け取る: the calendar is offered to them. */
  Receive,

  /** 持ち主を変える: someone asked them for it. */
  Give,

  /** 取り消す: they proposed it. */
  Cancel,

  /** It waits for someone else, who was offered it. */
  WaitsToReceive,

  /** It waits for its owner, who was asked for it. */
  WaitsForOwner,
}

/** What the card offers [me]; null once it is answered. */
fun OwnerChange.partOf(me: String?): OwnerCardPart? =
  when {
    state != OwnerChange.State.STATE_WAITING -> null
    me == (if (asked) toUserId else fromUserId) -> OwnerCardPart.Cancel
    me == (if (asked) fromUserId else toUserId) -> if (asked) OwnerCardPart.Give else OwnerCardPart.Receive
    else -> if (asked) OwnerCardPart.WaitsForOwner else OwnerCardPart.WaitsToReceive
  }

/** Someone a calendar's owner may change to, as a member of the group [GroupMemberRow.groupId]. */
typealias NewOwner = GroupMemberRow

/** Who edits a calendar in a group once its owner has changed: [everyone], or [people]. */
data class EditorsAfter(val group: GroupRow, val everyone: Boolean, val people: List<GroupMemberRow>)

/** A calendar leaving asks about, with who of those who edit it may be made its owner. */
data class CalendarLeft(val calendar: KeptCalendar, val people: List<NewOwner>)

/** A calendar to pass on as its owner leaves [groupId]. */
data class CalendarPassed(val groupId: String, val calendarId: String, val toUserId: String)

private val changeTables = arrayOf("calendars", "calendarOrder", "calendarShares", "serverValues", "outbox", "groups", "groupMembers")

private fun <T> AppDatabase.changing(read: suspend SyncDao.() -> T): Flow<T> =
  invalidationTracker.createFlow(*changeTables).map { read(read) }.distinctUntilChanged()

private suspend fun SyncDao.membersNow(groupId: String) = groupMembers(groupId).filterNot { it.left }

/** Who edits [ownerId]'s calendar in the group besides them; null while the group is not shown it. */
private suspend fun SyncDao.editorsIn(groupId: String, ownerId: String, calendarId: String): Editors? =
  // The user's own as they set it, which the group says only once it has come back from it.
  if (ownerId == state().owner) calendarShares(groupId).shares(groupId).share(calendarId)?.editing
  else groupMembers(groupId).find { it.userId == ownerId && !it.left && calendarId in it.calendarsShown }?.let { it.editors[calendarId] ?: Editors.none }

/** Whom the user's calendar [calendar] may change its owner to, again as they change; empty for none. */
fun AppDatabase.newOwners(calendar: CalendarId.Own): Flow<List<NewOwner>> = changing {
  val me = state().owner
  val groups = groupIds().filter { editorsIn(it, me, calendar.id) != null }.associateWith { membersNow(it) }
  newOwners(me, keptCalendars().size, groups.map { (group, members) -> group to members.map { it.userId } })
    .map { (person, group) -> groups.getValue(group).first { it.userId == person } }
}

/** Who edits [ownerId]'s calendar [calendarId] in each group it is shown to that both are in, once its owner is [toUserId]. */
fun AppDatabase.editorsAfter(ownerId: String, calendarId: String, toUserId: String): Flow<List<EditorsAfter>> = changing {
  groups().mapNotNull { group ->
    val members = membersNow(group.id)
    val ids = members.map { it.userId }
    val editors = editorsIn(group.id, ownerId, calendarId)
    if (editors == null || ownerId !in ids || toUserId !in ids) return@mapNotNull null
    val now = members.filter { it.userId != ownerId && mayEdit(editors, it.userId, it.joinedAtMs) }.map { it.userId }
    val after = editorsAfter(ids, now, ownerId, toUserId)
    EditorsAfter(group, editors.everyone, members.filter { it.userId in after })
  }
}

/**
 * The calendars leaving the group [groupId], or every group for null, as deleting the account does,
 * asks about, again as they change.
 */
fun AppDatabase.leavingAsks(groupId: String?): Flow<List<CalendarLeft>> = changing {
  val me = state().owner
  val own = keptCalendars().associateBy { it.id.id }
  val members = (groupId?.let(::listOf) ?: groupIds()).associateWith { group -> membersNow(group).filter { it.userId != me } }
  val groups =
    members.map { (group, others) ->
      group to
        own.keys.associateWith { id ->
          val editors = editorsIn(group, me, id)
          others.filter { mayEdit(editors, it.userId, it.joinedAtMs) }.map { it.userId }
        }
    }
  leavingAsks(own.keys.toList(), groups).map { (id, people) ->
    CalendarLeft(own.getValue(id), people.map { (person, group) -> members.getValue(group).first { it.userId == person } })
  }
}

/** Leaving [groupId], the user's calendars among [passes] of that group given their new owners first. */
internal fun leaveRequest(groupId: String, passes: List<CalendarPassed>): LeaveGroupRequest = leaveGroupRequest {
  this.groupId = groupId
  this.passes +=
    passes
      .filter { it.groupId == groupId }
      .map {
        calendarPass {
          calendarId = it.calendarId
          toUserId = it.toUserId
        }
      }
}

/** The user has entered no day in any calendar of their own, nor an order. */
suspend fun AppDatabase.nothingEntered(): Boolean = read { shiftDayCount() == 0 && !repeats() }

/** The calendar did not change its owner, as the new one keeps as many as an account may. */
class CalendarsFull(cause: ConnectException) : Exception(cause)

/** The server's refusal of a change of owner: [CalendarsFull], or as it is. */
internal fun ownerChangeFailure(e: ConnectException): Exception = if (e.code == Code.RESOURCE_EXHAUSTED) CalendarsFull(e) else e
