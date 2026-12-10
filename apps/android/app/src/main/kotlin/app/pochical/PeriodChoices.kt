package app.pochical

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import app.pochical.kit.ShiftPeriod

// シフトの期間 (spec/calendar.md, The shift period), as カレンダーの設定 and the questions of
// はじめの設定, カレンダーを追加 and 新しい仕事にする name and pick it.

/** The days a period starting mid-month may start on, 2日 to 28日. */
val MID_MONTH_STARTS: IntRange = 2..ShiftPeriod.STARTS.last

/** 1日〜末日, or 15日〜翌月14日, as カレンダーの設定 names it. */
@Composable
fun periodName(start: Int): String =
  if (start == 1) stringResource(R.string.period_month) else stringResource(R.string.period_from, start, start - 1)

/**
 * The days a period may start on, [starts], each a radio row named by the period it makes, as
 * Material picks one of a list: 15日〜翌月14日. The one picked as the list shows is brought into
 * view, as a list this long runs past the screen.
 */
@Composable
fun PeriodChoices(picked: Int, onPick: (Int) -> Unit, modifier: Modifier = Modifier, starts: IntRange = ShiftPeriod.STARTS) {
  val shown = remember { BringIntoViewRequester() }
  LaunchedEffect(shown) { shown.bringIntoView() }
  // The row picked as the list first shows.
  val first = rememberSaveable { picked }
  Column(modifier.selectableGroup()) {
    for (start in starts) {
      ListItem(
        headlineContent = { Text(periodName(start)) },
        leadingContent = { RadioButton(selected = start == picked, onClick = null) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier =
          Modifier.then(if (start == first) Modifier.bringIntoViewRequester(shown) else Modifier).selectable(
            selected = start == picked,
            role = Role.RadioButton,
          ) {
            onPick(start)
          },
      )
    }
  }
}

/**
 * カレンダーの設定's シフトの期間 (/design's PeriodSection): the calendar's period, [picked] the day
 * it starts on, as a row that opens the periods in a dialog's list, one of many as Material picks
 * it, with what it changes under it. Most people's shifts come by the month, so it starts as the
 * month; a workplace closing on its own day picks the day its shifts start.
 */
@Composable
fun PeriodSection(picked: Int, enabled: Boolean = true, onPick: (Int) -> Unit) {
  var picking by rememberSaveable { mutableStateOf(false) }
  SettingsSection(stringResource(R.string.period), footnote = stringResource(R.string.period_note)) {
    row {
      SettingsRow(stringResource(R.string.period_page), R.drawable.ic_event, onClick = { picking = true }, value = periodName(picked), end = RowEnd.None, enabled = enabled)
    }
  }
  if (picking) {
    AlertDialog(
      onDismissRequest = { picking = false },
      title = { Text(stringResource(R.string.period_page)) },
      text = {
        PeriodChoices(
          picked,
          onPick = { start ->
            onPick(start)
            picking = false
          },
          modifier = Modifier.verticalScroll(rememberScrollState()),
        )
      },
      confirmButton = {},
      dismissButton = { TextButton(onClick = { picking = false }) { Text(stringResource(R.string.cancel)) } },
    )
  }
}
