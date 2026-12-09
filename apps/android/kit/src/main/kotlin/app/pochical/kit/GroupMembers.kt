package app.pochical.kit

import java.time.LocalDate
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest

/**
 * Someone in a group with their calendar as the group sees it (spec/sync-protocol.md, Group
 * projection): their own days over their repeating orders, and what its blank days mean, worked out
 * as their own devices work them out, so [calendar] is an [OwnCalendar] of theirs, its stretch
 * theirs (spec/shift-patterns.md, What a blank day means: Groups).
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
  val calendar: OwnCalendar,
)

/**
 * Everyone in the group [groupId] in the order they joined, those who left not among them, each with
 * what the group holds of their shifts, their own days read from [from] through [through]; again
 * whenever the group's socket changes them. A member whose blank days are 休み has every day read, as
 * what they have entered, from their first day that shows a shift to their last, says which of their
 * blank days are off; as iOS's GroupSync.members reads them.
 */
@OptIn(ExperimentalCoroutinesApi::class)
fun Values.groupMembers(groupId: String, from: LocalDate, through: LocalDate): Flow<List<GroupMember>> =
  memberCalendars(groupId).flatMapLatest { calendars ->
    val blanksOf = calendars.associate { it.userId to it.blanks }
    val whole = blanksOf.filterValues { it == Blanks.Off }.keys.toList()
    combine(
      members(groupId),
      memberDays(groupId, from.toString(), through.toString(), whole),
      memberPatterns(groupId),
      memberOrders(groupId),
    ) { members, days, patterns, orders -> membersOf(members, days, patterns, orders, blanksOf) }
  }

/** Those in [members], with their [days], [patterns], [orders] and what their blank days mean. */
private fun membersOf(
  members: List<GroupMemberRow>,
  days: List<MemberDayRow>,
  patterns: List<MemberPatternRow>,
  orders: List<MemberOrderRow>,
  blanksOf: Map<String, Blanks>,
): List<GroupMember> {
  val daysOf = days.groupBy { it.userId }
  val patternsOf = patterns.groupBy({ it.userId }, { it.pattern })
  val ordersOf = orders.groupBy({ it.userId }, { it.order })
  return members
    .filterNot { it.left }
    .map { member ->
      GroupMember(
        userId = member.userId,
        name = member.displayName,
        photoId = member.photoId,
        markStyle = member.markStyle,
        markFill = member.markFill,
        calendar =
          OwnCalendar(
            patternsOf[member.userId].orEmpty(),
            daysOf[member.userId].orEmpty().associate { LocalDate.parse(it.date) to OwnDay(it.pattern, it.start, it.end) },
            ordersOf[member.userId].orEmpty().map { it.order },
            blanks = blanksOf[member.userId] ?: Blanks.Unentered,
          ),
      )
    }
}
