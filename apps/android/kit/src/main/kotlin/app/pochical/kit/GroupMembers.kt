package app.pochical.kit

import app.pochical.v1.Calendar
import app.pochical.v1.Calendar.Blanks as WireBlanks
import java.time.LocalDate
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest

/**
 * Someone in a group with the calendars they show it (spec/shift-patterns.md, Calendars in a group;
 * spec/sync-protocol.md, Group projection).
 */
data class GroupMember(
  val userId: String,
  /** As they appear in the group. */
  val name: String,
  /** Their photo as the group shows it, one of its photos; empty for none. */
  val photoId: String,
  /** The shape they draw their marks in ("icon", "emoji" or "badge"); empty before it is known. */
  val markStyle: String,
  /** Their icons drawn filled. */
  val markFill: Boolean,
  /** The rows they have in the group's tables ([memberRows]); none for someone who only looks. */
  val calendars: List<ShownCalendar>,
) {
  /** Those of their calendars days off are shared by ([OwnCalendar.sharesDaysOff]): every one of shifts they show. */
  val shifts: List<OwnCalendar>
    get() = calendars.map { it.days }.filter { it.sharesDaysOff }
}

/**
 * A calendar a member shows the group, a row of its tables: what it is ([kept]), and its [days] over
 * its repeating orders, worked out as their own devices work them out, so it is an [OwnCalendar] of
 * theirs, its stretch theirs (spec/shift-patterns.md, What a blank day means: Groups).
 */
data class ShownCalendar(
  val kept: KeptCalendar,
  /** Said by its own name beside its owner, rather than as the member alone. */
  val named: Boolean,
  val days: OwnCalendar,
  /** The viewer may enter it: one of their own, or one its owner lets them edit (spec/calendar.md, From a group's table). */
  val mayEnter: Boolean = false,
)

/**
 * The rows a member has in a group's tables (spec/vectors/calendars.json, memberRows), [shown] the
 * calendars they show it in their order: their shifts first, the first calendar of shifts, said as
 * the member alone, then the others in their order, each by its own name. [days] gives each its days.
 */
fun memberRows(shown: List<KeptCalendar>, days: (KeptCalendar) -> OwnCalendar): List<ShownCalendar> {
  val shifts = shown.firstOrNull { !it.plans }
  return shown.sortedByDescending { it == shifts }.map { ShownCalendar(it, named = it != shifts, days(it)) }
}

/**
 * Everyone in the group [groupId] in the order they joined, those who left not among them, each with
 * what the group holds of the calendars they show it, which of them the user may enter, their own days read from [from] through
 * [through]; again whenever the group's socket changes them. A member with a calendar whose blank
 * days are 休み has every day read, as what they have entered, from their first day that shows a
 * shift to their last, says which of their blank days are off; as iOS's GroupSync.members reads them.
 */
@OptIn(ExperimentalCoroutinesApi::class)
fun Values.groupMembers(groupId: String, from: LocalDate, through: LocalDate): Flow<List<GroupMember>> =
  memberCalendars(groupId).flatMapLatest { calendars ->
    val whole = calendars.filter { it.value.blanks == WireBlanks.BLANKS_OFF }.map { it.userId }.distinct()
    combine(
      members(groupId),
      memberDays(groupId, from.toString(), through.toString(), whole),
      memberPatterns(groupId),
      memberOrders(groupId),
      owner(),
    ) { members, days, patterns, orders, me -> membersOf(groupId, me, members, days, patterns, orders, calendars) }
  }

/** A member's calendar as the group is shown it: its name, what its blank days mean and its シフトの期間 alone. */
private val MemberCalendarRow.value: Calendar
  get() = Calendar.parseFrom(calendar)

/** Those in [members], with the [days], [patterns] and [orders] of those of their [calendars] they show, as [me] may enter them. */
private fun membersOf(
  groupId: String,
  me: String?,
  members: List<GroupMemberRow>,
  days: List<MemberDayRow>,
  patterns: List<MemberPatternRow>,
  orders: List<MemberOrderRow>,
  calendars: List<MemberCalendarRow>,
): List<GroupMember> {
  val keptOf = calendars.associate { (it.userId to it.calendarId) to it.value }
  val daysOf = days.groupBy { it.userId to it.calendarId }
  val patternsOf = patterns.groupBy({ it.userId to it.pattern.calendarId }, { it.pattern })
  val ordersOf = orders.groupBy({ it.userId to it.order.calendarId }, { it.order.order })
  val joinedAtMs = members.find { it.userId == me && !it.left }?.joinedAtMs
  return members
    .filterNot { it.left }
    .map { member ->
      // One but the "" calendar has no row before its value comes, as nothing says yet what it is.
      val shown =
        member.calendarsShown.mapNotNull { id ->
          val value = keptOf[member.userId to id] ?: KeptCalendar.original.value.takeIf { id == ORIGINAL_CALENDAR }
          value?.let { KeptCalendar(if (member.userId == me) CalendarId.Own(id) else CalendarId.Others(groupId, member.userId, id), it) }
        }
      val editors = member.editors
      GroupMember(
        userId = member.userId,
        name = member.displayName,
        photoId = member.photoId,
        markStyle = member.markStyle,
        markFill = member.markFill,
        calendars =
          memberRows(shown) { kept ->
            val of = member.userId to kept.id.id
            OwnCalendar(
              patternsOf[of].orEmpty(),
              daysOf[of].orEmpty().associate { LocalDate.parse(it.date) to OwnDay(it.pattern, it.start, it.end) },
              ordersOf[of].orEmpty(),
              blanks = kept.blanks,
            )
          }.map { row ->
            row.copy(mayEnter = row.kept.id is CalendarId.Own || (me != null && joinedAtMs != null && mayEdit(editors[row.kept.id.id], me, joinedAtMs)))
          },
      )
    }
}
