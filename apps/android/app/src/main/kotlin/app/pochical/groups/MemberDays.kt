package app.pochical.groups

import androidx.compose.foundation.layout.Box
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.ShiftMark
import app.pochical.rememberRead
import app.pochical.calendar.Pattern
import app.pochical.calendar.calendarName
import app.pochical.calendar.pattern
import app.pochical.design.PochicalTextStyles
import app.pochical.kit.Blanks
import app.pochical.kit.GroupMember
import app.pochical.kit.Look
import app.pochical.kit.OwnCalendar
import app.pochical.kit.PhotoShelf
import app.pochical.kit.ShownCalendar
import app.pochical.kit.MarkStyle
import app.pochical.kit.ShownDay
import app.pochical.kit.TimeChange
import app.pochical.kit.Together
import app.pochical.kit.groupMembers
import app.pochical.kit.timeChange
import app.pochical.kit.together
import java.time.LocalDate
import java.time.YearMonth

// What a group's screens draw of each member's days, a row for each calendar they show it
// (spec/shift-patterns.md, Calendars in a group): whose it is and what it is called, and a day's
// pattern and moved hours, in the member's own shape.

/** A row of a group's tables, or a column: [shown], one of the calendars [member] shows it. */
data class MemberRow(val member: GroupMember, val shown: ShownCalendar) {
  /** Which row it is among the group's, kept as the members are read again. */
  val key: String = key(member.userId, shown.kept.id.id)

  companion object {
    /** The [key] of the row of the calendar [calendarId] of the member [userId]. */
    fun key(userId: String, calendarId: String) = "$userId/$calendarId"
  }
}

/**
 * What a line of shifts changed opens the tables on (シフト表で見る; spec/chat.md, Shifts changed): the
 * row of its writer [person]'s calendar [calendarId], and the [days] it names, dotted on that row alone.
 */
data class RowChanged(val person: String, val calendarId: String, private val days: Set<LocalDate>) {
  val key: String = MemberRow.key(person, calendarId)

  /** The month of the first of the days. */
  val month: YearMonth? = days.minOrNull()?.let(YearMonth::from)

  /** The days dotted on [row]. */
  fun on(row: MemberRow): Set<LocalDate> = if (row.key == key) days else emptySet()
}

/** The group's rows: each member's together in the members' order, none for someone who shows it nothing. */
val List<GroupMember>.rows: List<MemberRow>
  get() = flatMap { member -> member.calendars.map { MemberRow(member, it) } }

/** What the row is called beside its owner's face: their shifts by their name, another calendar of theirs by its own. */
@Composable
fun MemberRow.title(): String = if (shown.named) calendarName(shown.kept) else member.name

/** What the row is read under, where no face is seen: its title, another calendar's with its owner's name (推し活、さくら). */
@Composable
fun MemberRow.spokenName(): String = if (shown.named) stringResource(R.string.member_calendar, title(), member.name) else member.name

/**
 * A row to pick, one of the chips 1人ずつ and the legend pick whom to show by: its owner's face, the
 * viewer's own ([me]) in the accent, and its title.
 */
@Composable
fun RowChip(row: MemberRow, groupId: String, selected: Boolean, onClick: () -> Unit, me: Boolean = false) {
  val spoken = row.spokenName()
  FilterChip(
    selected = selected,
    onClick = onClick,
    label = { Text(row.title(), Modifier.semantics { contentDescription = spoken }, maxLines = 1) },
    leadingIcon = { MemberAvatar(row.member.name, row.member.photoId, PhotoShelf.Group(groupId), 24.dp, me = me) },
  )
}

/**
 * A member's day as the group's screens draw it: its pattern, its own hours where they differ from the
 * pattern's, and how they moved.
 */
data class MemberShift(val pattern: Pattern, val change: TimeChange?, val start: String? = null, val end: String? = null) {
  constructor(pattern: Pattern, start: String?, end: String?) : this(pattern, timeChange(start, end, pattern.time), start, end)
}

/** Each of [shown], the calendar's days that show a shift, as the group's screens draw it. */
private fun OwnCalendar.shifts(shown: Map<LocalDate, ShownDay>): Map<LocalDate, MemberShift> =
  shown.mapNotNull { (day, shown) ->
    val pattern = pattern(shown.shift)?.pattern ?: return@mapNotNull null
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
 * One row's day as a group's table reads it under its name (spec/shift-patterns.md, Days everyone is
 * off): しんご：日勤 早出, しんご：未入力, しんご：休み for a blank day off, and none for a blank day of a
 * calendar of plans, which has nothing to say.
 */
fun spokenShift(member: String, pattern: String?, change: TimeChange?, words: ShiftWords, blank: Blanks = Blanks.Unentered): String? {
  val moved = change?.let { listOfNotNull(words.early.takeIf { _ -> it.early }, words.late.takeIf { _ -> it.late }).joinToString("・").ifEmpty { words.moved } }
  val said = listOfNotNull(pattern ?: words.blank(blank), moved)
  return if (said.isEmpty()) null else "$member：${said.joinToString(" ")}"
}

/**
 * A group's day read whole, as its row or column is one element: the [day] as the calendar says it
 * (spokenText), [together]'s みんな休み when it is one, then the [shifts] of every row with something
 * to say, in the table's order (spec/vectors/spoken-days.json).
 */
fun spokenGroupDay(day: String, together: String?, shifts: List<String?>): String = (listOf(day, together) + shifts).filterNotNull().joinToString("、")

/** What stands where the rows would in a group no one shows anything, whatever the layout (spec/shift-patterns.md, Calendars in a group). */
@Composable
fun NoCalendarShown(modifier: Modifier = Modifier) {
  Box(modifier, contentAlignment = Alignment.Center) {
    Text(
      stringResource(R.string.group_shows_none),
      style = PochicalTextStyles.subheadline,
      color = LocalThemeColors.current.textSecondary,
      textAlign = TextAlign.Center,
    )
  }
}

/**
 * Everyone's shifts over some days, [shown] those of each calendar the group is shown, what each
 * one's blank days are, and the days among them everyone is off.
 */
class GroupDays(shown: Map<OwnCalendar, Map<LocalDate, ShownDay>>, val together: Together) {
  private val shifts = shown.mapValues { (calendar, days) -> calendar.shifts(days) }

  /** The [row]'s shift on [day], none on a blank one. */
  fun shift(row: MemberRow, day: LocalDate): MemberShift? = shifts.getValue(row.shown.days)[day]

  /** What the [row]'s [day] is without a shift, as its calendar means it; none on a day with one. */
  fun blank(row: MemberRow, day: LocalDate): Blanks? = if (shift(row, day) != null) null else row.shown.days.blank(day)
}

/**
 * Everyone's shifts from [from] through [through], and みんな休み among them (spec/shift-patterns.md,
 * Days everyone is off): of every calendar of shifts shown, and none where fewer than two members
 * show one, as one person's days off are not shared ones.
 */
fun groupDays(members: List<GroupMember>, from: LocalDate, through: LocalDate): GroupDays {
  val calendars = members.flatMap { member -> member.calendars.map { it.days } }
  val together = if (members.shareDaysOff) together(calendars, from, through) else Together(emptyList(), unsure = false)
  return GroupDays(calendars.associateWith { it.shown(from, through) }, together)
}

/** Whether the members share days off: two or more of them show a calendar of shifts. */
val List<GroupMember>.shareDaysOff: Boolean
  get() = count { it.shifts.isNotEmpty() } > 1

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
