package app.pochical.calendar

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.RootPage
import app.pochical.Tip
import app.pochical.chat.GroupedMenu
import app.pochical.chat.LineMenuItem
import app.pochical.design.SyncLimits
import app.pochical.kit.KeptCalendar

/** The name a calendar is shown by: its own, else シフト or 予定 by what it holds, as iOS names it. */
@Composable
fun calendarName(calendar: KeptCalendar): String =
  calendar.name.ifEmpty { stringResource(if (calendar.plans) R.string.calendar_unnamed_plans else R.string.calendar_unnamed_shifts) }

/**
 * The heading's calendar button (spec/calendar.md, Calendars): the calendar shown's name, cut short
 * past its room and whole in the menu, the icon alone while the person keeps one calendar; it opens
 * the calendar menu: 表示するカレンダー, while there are two or more, each calendar in their order with
 * a check on the one shown; then, under `syncLimits.calendars`, カレンダーを追加, and カレンダーを編集…,
 * the calendars' page (CalendarsPage).
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CalendarButton(open: (RootPage) -> Unit) {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  val shownId by days.calendar.collectAsStateWithLifecycle()
  val shown = calendars.find { it.id == shownId.id } ?: return
  val colors = LocalThemeColors.current
  val name = calendarName(shown)
  val label = stringResource(R.string.calendar_button, name)
  var picking by remember { mutableStateOf(false) }
  Box {
    if (calendars.size < 2) {
      Tip(label) {
        IconButton(onClick = { picking = true }) { Icon(painterResource(R.drawable.ic_calendar), label, tint = colors.textPrimary) }
      }
    } else {
      TextButton(
        onClick = { picking = true },
        shapes = ButtonDefaults.shapes(),
        colors = ButtonDefaults.textButtonColors(contentColor = colors.textPrimary),
        contentPadding = ButtonDefaults.TextButtonWithIconContentPadding,
        modifier = Modifier.semantics { contentDescription = label },
      ) {
        Icon(painterResource(R.drawable.ic_calendar), null, Modifier.size(ButtonDefaults.IconSize))
        Spacer(Modifier.size(ButtonDefaults.IconSpacing))
        Text(name, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = NAME_WIDTH))
        Icon(painterResource(R.drawable.ic_keyboard_arrow_down), null, Modifier.size(ButtonDefaults.IconSize))
      }
    }
    val choices =
      if (calendars.size < 2) emptyList()
      else calendars.map { LineMenuItem(calendarName(it), icon = null, selected = it.id == shown.id) { days.show(it.id) } }
    val canAdd = calendars.size < SyncLimits.calendars
    GroupedMenu(
      picking,
      onDismiss = { picking = false },
      title = if (choices.isEmpty()) null else stringResource(R.string.calendars_shown),
      items =
        choices +
          listOfNotNull(
            LineMenuItem(stringResource(R.string.calendar_new), R.drawable.ic_add, startsGroup = true) { open(RootPage.NewCalendar) }.takeIf { canAdd },
            LineMenuItem(stringResource(R.string.calendars_edit), R.drawable.ic_edit, startsGroup = !canAdd) { open(RootPage.Calendars) },
          ),
    )
  }
}

/** How wide the calendar's name may grow in the heading before it is cut short. */
private val NAME_WIDTH = 120.dp
