package app.pochical.groups

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.ListSheet
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.Tip
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.Pattern
import app.pochical.calendar.fullText
import app.pochical.calendar.holidayName
import app.pochical.calendar.pattern
import app.pochical.chat.GroupedMenu
import app.pochical.chat.LineMenuItem
import app.pochical.design.PochicalTextStyles
import app.pochical.design.Radius
import app.pochical.chat.clock
import app.pochical.chat.dayOf
import app.pochical.chat.dayWords
import app.pochical.kit.CalendarId
import app.pochical.kit.ChatLine
import app.pochical.kit.DayChanged
import app.pochical.kit.Blanks
import app.pochical.kit.OwnCalendar
import app.pochical.kit.dayChanged
import java.time.ZoneId
import app.pochical.kit.PhotoShelf
import app.pochical.kit.Together
import app.pochical.kit.hoursText
import java.time.LocalDate

/**
 * Everyone's shifts on a day (/design's PickedDaySheet): a row for each calendar they show, its owner's
 * face and its name, another calendar's over its owner's, its mark, the pattern's name and hours, 早出 and 残業 said in words with the day's own hours; みんな休み
 * under the date when it is one. A row of a calendar the person enters, their own or one they may edit,
 * has its shift as a button ([ShiftButton]). 全体チャットで共有 at its head opens 全体チャット with the day over its
 * composer ([onShare]; spec/chat.md, Polls).
 */
@Composable
fun DaySheetContent(
  day: LocalDate,
  rows: List<MemberRow>,
  days: GroupDays,
  groupId: String,
  meId: String?,
  /** The members' shifts changed in 全体チャット, the latest first, for when each one's day last changed. */
  shiftChanges: List<ChatLine>,
  onShare: (LocalDate) -> Unit,
) {
  val colors = LocalThemeColors.current
  val words = shiftWords()
  Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(bottom = 16.dp)) {
    Box(Modifier.fillMaxWidth()) {
      Column(Modifier.fillMaxWidth().padding(horizontal = 56.dp, vertical = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(day.fullText, Modifier.semantics { heading() }, style = PochicalTextStyles.headline, color = colors.textPrimary)
        if (day in days.together.days) {
          Text(stringResource(R.string.together_day), style = PochicalTextStyles.caption2, fontWeight = FontWeight.SemiBold, color = colors.accentDefault)
        }
      }
      val share = stringResource(R.string.chat_share_in_chat)
      Tip(share, Modifier.align(Alignment.CenterEnd).padding(end = 4.dp)) { IconButton(onClick = { onShare(day) }) { Icon(painterResource(R.drawable.ic_share), share) } }
    }
    for (row in rows) {
      val member = row.member
      val shift = days.shift(row, day)
      val changed = remember(shiftChanges, row.key, day) { dayChanged(shiftChanges, member.userId, row.shown.kept.id.id, day.toString()) }
      val under = listOfNotNull(member.name.takeIf { row.shown.named }, changed?.let { dayChangedText(it) })
      ListItem(
        headlineContent = { Text(row.title(), maxLines = 1, overflow = TextOverflow.Ellipsis) },
        supportingContent =
          if (under.isEmpty()) null
          else ({ Column { for (line in under) Text(line, style = PochicalTextStyles.caption, color = colors.textTertiary) } }),
        leadingContent = { MemberAvatar(member.name, member.photoId, PhotoShelf.Group(groupId), 28.dp, me = member.userId == meId) },
        trailingContent = {
          val shown: @Composable () -> Unit = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
              if (shift != null) MemberMark(member, shift, 18.dp)
              // A blank day as their calendar means it: 未入力, 休み for a blank day off, nothing for one of plans.
              (shift?.pattern?.name ?: words.blank(days.blank(row, day) ?: Blanks.Unentered))?.let {
                Text(it, color = if (shift == null) colors.textTertiary else colors.textSecondary)
              }
              shift?.let { hours(it) }?.let { Text(it, style = PochicalTextStyles.caption, color = colors.textTertiary) }
            }
          }
          if (row.shown.mayEnter) ShiftButton(row.shown.kept.id, day, shift?.pattern?.id, shown) else shown()
        },
        colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent),
        modifier = Modifier.heightIn(min = 48.dp),
      )
    }
  }
}

/**
 * The shift of a day the person may enter, [picked] the pattern it shows, over [shown], what its row
 * says of it: a button opening the calendar's patterns and なし, the one picked entered as ポチポチ入力
 * enters one, and entering finished with it (spec/calendar.md, From a group's table).
 */
@Composable
private fun ShiftButton(calendar: CalendarId, day: LocalDate, picked: String?, shown: @Composable () -> Unit) {
  val days = LocalOwnDays.current
  // The row's own calendar as its group holds it: one editable in several groups is listed as the first's alone.
  val entered by remember(days, calendar) { days.calendar(calendar) }.collectAsStateWithLifecycle(null)
  val patterns = entered?.patterns.orEmpty().filterNot { it.archived }
  var picking by remember { mutableStateOf(false) }
  fun enter(shift: String?) {
    days.enter(calendar, day, shift)
    days.finishEntering()
  }
  Box {
    TextButton(onClick = { picking = true }, shapes = ButtonDefaults.shapes(), contentPadding = PaddingValues(horizontal = 8.dp)) {
      shown()
      Icon(painterResource(R.drawable.ic_expand_more), stringResource(R.string.day_shift_change), Modifier.padding(start = 4.dp).size(20.dp))
    }
    GroupedMenu(
      picking,
      onDismiss = { picking = false },
      items =
        patterns.map { LineMenuItem("${it.emoji} ${it.name}".trim(), icon = null, selected = it.id == picked) { enter(it.id) } } +
          LineMenuItem(stringResource(R.string.none), icon = null, startsGroup = true, selected = picked == null) { enter(null) },
    )
  }
}

/** When a member's shift on a day last changed: 今日 22:00に変更（出勤から）, or 今日 22:00に入力 for a day filled. */
@Composable
private fun dayChangedText(changed: DayChanged): String {
  val time = "${dayWords(dayOf(changed.atMs, ZoneId.systemDefault()))} ${clock(changed.atMs)}"
  return changed.before?.let { stringResource(R.string.shifts_day_changed, time, it) } ?: stringResource(R.string.shifts_day_filled, time)
}

/** The pattern's hours, or the day's own with 早出 and 残業 in words. */
@Composable
private fun hours(shift: MemberShift): String? {
  val time = shift.pattern.time ?: return null
  val hours = hoursText(shift.start ?: time.start, shift.end ?: time.end)
  val change = shift.change ?: return hours
  val moves = listOfNotNull(stringResource(R.string.day_early).takeIf { change.early }, stringResource(R.string.day_late).takeIf { change.late })
  return listOf(moves.joinToString("・"), hours).filter { it.isNotEmpty() }.joinToString(" ")
}

/**
 * A month's days everyone is off (/design's TogetherSummary): how many, opening the dates; none, it
 * says so, or that days not entered yet leave it open, in a row that cannot be pressed.
 */
@Composable
fun TogetherSummary(label: String, together: Together, onOpen: () -> Unit, modifier: Modifier = Modifier) {
  val colors = LocalThemeColors.current
  val open = together.days.isNotEmpty()
  Surface(
    modifier.fillMaxWidth().then(if (open) Modifier.clickable(role = Role.Button, onClick = onOpen) else Modifier),
    shape = RoundedCornerShape(Radius.xxl),
    color = colors.fillQuaternary,
  ) {
    Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp).heightIn(min = 30.dp), verticalAlignment = Alignment.CenterVertically) {
      Text(label, Modifier.weight(1f), style = PochicalTextStyles.footnote, color = colors.textSecondary)
      Text(
        when {
          open -> stringResource(R.string.days_count, together.days.size)
          together.unsure -> stringResource(R.string.together_unsure_short)
          else -> stringResource(R.string.none)
        },
        style = PochicalTextStyles.headline,
        color = if (open) colors.textPrimary else colors.textTertiary,
      )
      // The days open in a sheet, as iOS's chevron says.
      if (open) Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, Modifier.padding(start = 4.dp), tint = colors.textTertiary)
    }
  }
}

/** The days everyone is off in a month, a date to a row; picking one shows everyone that day. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TogetherSheet(title: String, days: List<LocalDate>, country: String, onPick: (LocalDate) -> Unit, onDismiss: () -> Unit) {
  ListSheet(onDismiss, title, titleStyle = PochicalTextStyles.headline, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
    items(days, key = { it.toString() }) { day ->
      ListItem(
        headlineContent = { Text(day.fullText) },
        trailingContent = day.holidayName(country)?.let { { Text(it) } },
        colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent),
        modifier = Modifier.clickable { onPick(day) },
      )
    }
  }
}

/**
 * What each mark means, one of the group's [rows] at a time in its owner's shape, picked by the chips
 * over the list as 1人ずつ picks whom to show (/design's LegendSheet). It opens on the row [first] is
 * the key of: the face pressed, or from the menu the first of the others'.
 *
 * It is a [ListSheet] with the chips as its header, so it fills the screen whoever is picked: its
 * height never follows one person's patterns, and the chips stay under the finger from one person
 * to the next. Only the list under them scrolls.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LegendSheet(rows: List<MemberRow>, groupId: String, first: String, onDismiss: () -> Unit) {
  var picked by rememberSaveable { mutableStateOf(first) }
  val row = rows.firstOrNull { it.key == picked } ?: rows.firstOrNull() ?: return
  val chips = rememberLazyListState()
  LaunchedEffect(Unit) { chips.scrollToItem(rows.indexOf(row).coerceAtLeast(0)) }
  val patterns = legendPatterns(row.shown.days)
  ListSheet(
    onDismiss,
    stringResource(R.string.patterns),
    titleStyle = PochicalTextStyles.headline,
    header = {
      LazyRow(state = chips, contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(rows, key = { it.key }) { candidate -> RowChip(candidate, groupId, selected = candidate.key == row.key, onClick = { picked = candidate.key }) }
      }
    },
  ) {
    if (patterns.isEmpty()) {
      item(key = NO_PATTERNS) {
        Text(
          stringResource(R.string.legend_none),
          Modifier.fillMaxWidth().padding(24.dp),
          style = PochicalTextStyles.subheadline,
          color = LocalThemeColors.current.textTertiary,
        )
      }
    }
    items(patterns, key = { it.id }) { pattern ->
      ListItem(
        headlineContent = { Text(pattern.name) },
        leadingContent = { MemberMark(row.member, MemberShift(pattern, change = null), 20.dp) },
        trailingContent = pattern.time?.let { time -> { Text(hoursText(time.start, time.end)) } },
        colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent),
      )
    }
  }
}

private const val NO_PATTERNS = "none"

/** A calendar's patterns in a steady order: shifts by when they start, then those without hours, then days off, each by name. */
fun legendPatterns(calendar: OwnCalendar): List<Pattern> =
  calendar.patterns
    .map { it.pattern }
    .sortedWith(
      compareBy<Pattern>({ if (it.countsAsOff) 2 else if (it.time == null) 1 else 0 }, { it.time?.start.orEmpty() }, { it.name })
    )
