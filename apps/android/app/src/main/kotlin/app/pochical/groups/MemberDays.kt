package app.pochical.groups

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import app.pochical.LocalDeviceSettings
import app.pochical.R
import app.pochical.ShiftMark
import app.pochical.rememberRead
import app.pochical.calendar.Pattern
import app.pochical.calendar.pattern
import app.pochical.kit.Blanks
import app.pochical.kit.GroupMember
import app.pochical.kit.Look
import app.pochical.kit.MarkStyle
import app.pochical.kit.ShownDay
import app.pochical.kit.TimeChange
import app.pochical.kit.Together
import app.pochical.kit.groupMembers
import app.pochical.kit.offOn
import app.pochical.kit.sharesDaysOff
import app.pochical.kit.timeChange
import app.pochical.kit.together
import java.time.LocalDate

// What a group's screens draw of each member's days, as iOS's GroupMember and MemberCalendar are read
// there: a day's pattern and moved hours, in the member's own shape.

/**
 * A member's day as the group's screens draw it: its pattern, its own hours where they differ from the
 * pattern's, and how they moved.
 */
data class MemberShift(val pattern: Pattern, val change: TimeChange?, val start: String? = null, val end: String? = null) {
  constructor(pattern: Pattern, start: String?, end: String?) : this(pattern, timeChange(start, end, pattern.time), start, end)
}

/** Each day from [from] through [through] that shows a shift for the member. */
fun GroupMember.shifts(from: LocalDate, through: LocalDate): Map<LocalDate, MemberShift> = shifts(calendar.shown(from, through))

/** Each of [shown], the member's days that show a shift, as the group's screens draw it. */
private fun GroupMember.shifts(shown: Map<LocalDate, ShownDay>): Map<LocalDate, MemberShift> =
  shown.mapNotNull { (day, shown) ->
    val pattern = calendar.pattern(shown.shift)?.pattern ?: return@mapNotNull null
    day to MemberShift(pattern, shown.start, shown.end)
  }.toMap()

/** The words a member's day is read in by a screen reader. */
class ShiftWords(val unentered: String, val blankOff: String, val early: String, val late: String, val moved: String) {
  /**
   * What a member's blank day says where a day not entered says 未入力 (spec/calendar.md, Days left
   * blank): 休み for a blank day off, nothing for one of a calendar of plans.
   */
  fun blank(blank: Blanks): String? =
    when (blank) {
      Blanks.Unentered -> unentered
      Blanks.Off -> blankOff
      Blanks.None -> null
    }
}

@Composable
fun shiftWords(): ShiftWords =
  ShiftWords(
    unentered = stringResource(R.string.day_unentered),
    blankOff = stringResource(R.string.day_blank_off),
    early = stringResource(R.string.day_early),
    late = stringResource(R.string.day_late),
    moved = stringResource(R.string.day_hours_moved),
  )

/**
 * One member's day as a group's row or column reads it (spec/shift-patterns.md, Days everyone is off):
 * しんご：日勤 早出, しんご：未入力, しんご：休み for a blank day off, and the name alone for a blank day
 * of a calendar of plans, which says nothing.
 */
fun spokenShift(member: String, pattern: String?, change: TimeChange?, words: ShiftWords, blank: Blanks = Blanks.Unentered): String {
  val moved = change?.let { listOfNotNull(words.early.takeIf { _ -> it.early }, words.late.takeIf { _ -> it.late }).joinToString("・").ifEmpty { words.moved } }
  val said = listOfNotNull(pattern ?: words.blank(blank), moved)
  return if (said.isEmpty()) member else "$member：${said.joinToString(" ")}"
}

/**
 * A group's day read whole, as its row or column is one element: the [day] as the calendar says it
 * (spokenText), [together]'s みんな休み when it is one, then every member's [shifts] in the table's
 * order (spec/vectors/spoken-days.json).
 */
fun spokenGroupDay(day: String, together: String?, shifts: List<String>): String = (listOfNotNull(day, together) + shifts).joinToString("、")

/**
 * Everyone's shifts over some days, member by member, what each one's blank days are, and the days
 * among them everyone is off.
 */
class GroupDays(private val members: List<GroupMember>, private val shown: List<Map<LocalDate, ShownDay>>, val together: Together) {
  val shifts: List<Map<LocalDate, MemberShift>> = members.mapIndexed { index, member -> member.shifts(shown[index]) }

  /** What member [index]'s [day] is without a shift, as their calendar means it; none on a day with one. */
  fun blank(index: Int, day: LocalDate): Blanks? = if (day in shifts[index]) null else members[index].calendar.blank(day)

  /** Whether member [index] is off on [day], a blank day off among them; never under a calendar of plans. */
  fun off(index: Int, day: LocalDate): Boolean = members[index].calendar.offOn(day, shown[index]) == true
}

/**
 * Everyone's shifts from [from] through [through], and みんな休み among them (spec/shift-patterns.md,
 * Days everyone is off): those whose calendar is one of plans left out, and none with fewer than two
 * members left in, as one person's days off are not shared ones.
 */
fun groupDays(members: List<GroupMember>, from: LocalDate, through: LocalDate): GroupDays {
  val calendars = members.map { it.calendar }
  val together = if (members.shareDaysOff) together(calendars, from, through) else Together(emptyList(), unsure = false)
  return GroupDays(members, calendars.map { it.shown(from, through) }, together)
}

/** Whether the members share days off: two or more of them, those whose calendar is one of plans left out. */
val List<GroupMember>.shareDaysOff: Boolean
  get() = count { it.calendar.sharesDaysOff } > 1

/** [groupDays], worked out again only as the members or the days change. */
@Composable
fun rememberGroupDays(members: List<GroupMember>, from: LocalDate, through: LocalDate): GroupDays =
  remember(members, from, through) { groupDays(members, from, through) }

/**
 * The look a member's marks are drawn in: their shape and fill, the rest the viewer's own
 * (spec/sync-protocol.md, Profile); the app's own default, filled icons, before theirs is known.
 */
fun Look.drawing(member: GroupMember): Look = drawing(member.markStyle, member.markFill)

/** The look marks are drawn in by someone whose shape is [markStyle] (empty before it is known) and fill [markFill]. */
fun Look.drawing(markStyle: String, markFill: Boolean): Look {
  val style = MarkStyle.entries.firstOrNull { it.id == markStyle }
  return copy(style = style ?: MarkStyle.Icon, fill = if (style == null) true else markFill)
}

/** A member's pattern's mark, in their own shape and the viewer's colors. */
@Composable
fun MemberMark(member: GroupMember, shift: MemberShift, size: Dp, modifier: Modifier = Modifier) =
  MemberMark(shift, LocalDeviceSettings.current.device.look.drawing(member), size, modifier)

/** A day's pattern's mark in [look], with how its hours moved. */
@Composable
fun MemberMark(shift: MemberShift, look: Look, size: Dp, modifier: Modifier = Modifier) {
  val pattern = shift.pattern
  ShiftMark(
    pattern.icon,
    pattern.emoji,
    pattern.symbol,
    pattern.color,
    size,
    modifier,
    change = shift.change,
    look = look,
  )
}

/**
 * Everyone in the group with their days from [from] through [through], as the group's socket last
 * said; null until first read.
 */
@Composable
fun rememberGroupMembers(groupId: String, from: LocalDate, through: LocalDate): List<GroupMember>? {
  val values = LocalValues.current
  return rememberRead(values, groupId, from, through) { values.groupMembers(groupId, from, through) }
}
