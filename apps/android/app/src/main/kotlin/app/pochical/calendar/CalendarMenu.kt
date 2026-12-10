package app.pochical.calendar

import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.RootPage
import app.pochical.Tip
import app.pochical.chat.GroupedMenu
import app.pochical.chat.LineMenuItem
import app.pochical.design.SyncLimits
import app.pochical.kit.KeptCalendar
import app.pochical.kit.own

/** The name a calendar is shown by: its own, else its owner's for someone else's, else シフト or 予定 by what it holds, as iOS names it. */
@Composable
fun calendarName(calendar: KeptCalendar): String =
  calendar.name.ifEmpty { calendar.owner?.name ?: stringResource(if (calendar.plans) R.string.calendar_unnamed_plans else R.string.calendar_unnamed_shifts) }

/** Whose someone else's calendar is, 持ち主 さくら, said under its name; none for the person's own. */
@Composable
fun ownerNote(calendar: KeptCalendar): String? = calendar.owner?.let { stringResource(R.string.calendar_owner_note, it.name) }

/**
 * Which calendar the month is of, beside its year (spec/calendar.md, Calendars: The heading): its
 * name, or how many are side by side; none while one is on home.
 */
@Composable
internal fun calendarLabel(): String? {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  val shown by days.shown.collectAsStateWithLifecycle()
  return when {
    calendars.count { it.onHome } < 2 -> null
    shown.size > 1 -> stringResource(R.string.calendars_side_by_side, shown.size)
    else -> calendars.find { it.id == shown.single().id }?.let { calendarName(it) }
  }
}

/**
 * The heading's calendar button (spec/calendar.md, Calendars): its icon alone, which a screen reader
 * names with the calendars shown; it opens the calendar menu: 表示するカレンダー, while two or more are
 * on home, each of them in their order turned on and off, someone else's with its owner under it, the
 * menu staying open and the last one on staying on; then, under `syncLimits.calendars` of their own, カレンダーを追加, and カレンダーを編集…, the
 * calendars' page (CalendarsPage).
 */
@Composable
internal fun CalendarButton(open: (RootPage) -> Unit) {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  val shown by days.shown.collectAsStateWithLifecycle()
  if (calendars.isEmpty()) return
  val ids = shown.map { it.id }
  val label = stringResource(R.string.calendar_button, calendars.filter { it.id in ids }.map { calendarName(it) }.joinToString("、"))
  var picking by remember { mutableStateOf(false) }
  Box {
    Tip(label) {
      IconButton(onClick = { picking = true }) { Icon(painterResource(R.drawable.ic_calendar), label, tint = LocalThemeColors.current.textPrimary) }
    }
    val home = calendars.filter { it.onHome }
    val checks =
      if (home.size < 2) emptyList()
      else home.map { LineMenuItem(calendarName(it), icon = null, note = ownerNote(it), checked = it.id in ids) { days.check(it.id) } }
    val canAdd = calendars.own.size < SyncLimits.calendars
    GroupedMenu(
      picking,
      onDismiss = { picking = false },
      title = if (checks.isEmpty()) null else stringResource(R.string.calendars_shown),
      items =
        checks +
          listOfNotNull(
            LineMenuItem(stringResource(R.string.calendar_new), R.drawable.ic_add, startsGroup = true) { open(RootPage.NewCalendar) }.takeIf { canAdd },
            LineMenuItem(stringResource(R.string.calendars_edit), R.drawable.ic_edit, startsGroup = !canAdd) { open(RootPage.Calendars) },
          ),
    )
  }
}
