package app.pochical

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.calendarName
import app.pochical.design.Metrics
import app.pochical.design.TextLimits
import app.pochical.kit.Blanks
import app.pochical.kit.ShiftPeriod
import app.pochical.design.PlanSet
import app.pochical.design.ReadyPatterns
import app.pochical.kit.fitsCalendarName
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import sh.calvin.reorderable.ReorderableItem

/**
 * カレンダーを追加 (spec/calendar.md, Calendars): a name, and what the calendar holds, シフト or
 * 予定, a calendar of plans starting with the ready-made plans picked here. 作る makes it last in
 * the order and shows it at once; a calendar of shifts first asks for its patterns as はじめの設定
 * does ([NewCalendarJob]), in this page's place, and is made with them.
 */
@Composable
fun NewCalendarPage(navigation: PageNavigation) {
  val days = LocalOwnDays.current
  val scope = rememberCoroutineScope()
  var name by rememberSaveable(stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue()) }
  var plans by rememberSaveable { mutableStateOf(false) }
  var planSet by rememberSaveable { mutableStateOf(ReadyPatterns.planSets.first().id) }
  var making by remember { mutableStateOf(false) }
  var failed by remember { mutableStateOf(false) }
  val trimmed = name.text.trim()
  val canMake = trimmed.isNotEmpty() && fitsCalendarName(trimmed) && !making

  fun make() {
    if (!canMake) return
    making = true
    scope.launch {
      try {
        // A calendar of shifts is made only once its job is answered, so one left partway is never made.
        if (!plans) navigation.replace(RootPage.NewCalendarJob(trimmed))
        else if (days.addCalendar(trimmed, ReadyPatterns.planSets.first { it.id == planSet })) navigation.back()
        else failed = true
      } finally {
        making = false
      }
    }
  }

  SettingsPage(
    stringResource(R.string.calendar_new),
    navigation::back,
    collapsing = false,
    actions = { ConfirmAction(stringResource(R.string.calendar_new_make), onClick = ::make, enabled = canMake, busy = making) },
  ) { padding ->
    LazyColumn(contentPadding = padding) {
      item {
        LimitedTextField(
          name,
          { name = it },
          TextLimits.calendarName,
          stringResource(R.string.name),
          Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
          placeholder = stringResource(R.string.calendar_new_name_example),
        )
      }
      item {
        SectionHeader(stringResource(R.string.calendar_new_holds))
        ChoiceButtons(
          listOf(false, true),
          plans,
          { stringResource(if (it) R.string.calendar_new_plans else R.string.calendar_new_shifts) },
        ) { plans = it }
      }
      if (plans) {
        item {
          SettingsSection(stringResource(R.string.calendar_new_plan_set)) {
            for (set in ReadyPatterns.planSets) {
              row { SettingsRadioRow("${set.emoji} ${set.title}", set.id == planSet, onClick = { planSet = set.id }, supporting = set.note) }
            }
          }
        }
      }
    }
  }
  if (failed) {
    AlertDialog(
      onDismissRequest = { failed = false },
      confirmButton = { TextButton(onClick = { failed = false }) { Text(stringResource(R.string.ok)) } },
      title = { Text(stringResource(R.string.calendar_new_failed)) },
    )
  }
}

/**
 * カレンダーの設定 for the calendar [id], the one shown as it opened (spec/calendar.md, Calendars):
 * its 名前, kept as the field is left; シフトの期間, showing the account's of before while it has none
 * of its own, and 入れていない日 for a calendar of shifts (The shift period, Days left blank); its
 * リマインド and 端末カレンダーに追加; 並べ替え, the calendars' order by their handles, while there are
 * two or more; and カレンダーを消す, asked once first, never for the last calendar. Each is the
 * calendar's value, sent whole, or the account's order. Another shown meanwhile does not change what
 * it edits, and once this one is gone the page goes with it (RootNavigator.calendarsKept).
 */
@Composable
fun CalendarOptionsPage(id: String, navigation: PageNavigation) {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  val calendar = calendars.find { it.id == id } ?: return
  val accountPeriod = LocalDeviceSettings.current.device.accountPeriod
  val title = calendarName(calendar)
  val name =
    rememberKeptField(calendar.name, fits = ::fitsCalendarName) {
      days.renameCalendar(id, it)
      CompletableDeferred(Unit)
    }
  var deleting by rememberSaveable { mutableStateOf(false) }
  val list = rememberLazyListState()
  val order = rememberDragOrder(calendars, { it.id }, list, days::orderCalendars)

  SettingsPage(stringResource(R.string.calendar_options), navigation::back) { padding ->
    LazyColumn(state = list, contentPadding = padding) {
      item {
        LimitedTextField(
          name.field.value,
          { name.field.value = it },
          TextLimits.calendarName,
          stringResource(R.string.name),
          Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).onFocusChanged { if (!it.isFocused) name.keep() },
          placeholder = title,
        )
      }
      // A calendar of plans has nothing to choose: it pages by the month, its blank days nothing.
      if (!calendar.plans) {
        item { PeriodSection(calendar.period(accountPeriod).start) { days.setPeriod(id, ShiftPeriod(it)) } }
        item {
          SectionHeader(stringResource(R.string.calendar_blanks))
          ChoiceButtons(
            listOf(Blanks.Unentered, Blanks.Off),
            calendar.blanks,
            { stringResource(if (it == Blanks.Off) R.string.calendar_blanks_off else R.string.calendar_blanks_unentered) },
            onPick = { days.setBlanks(id, it) },
          )
          Footnote(stringResource(R.string.calendar_blanks_note))
        }
      }
      item {
        SettingsSection {
          row {
            SettingsSwitchRow(stringResource(R.string.calendar_option_reminds), R.drawable.ic_notifications, calendar.reminds, { days.setReminds(id, it) })
          }
          row {
            SettingsSwitchRow(stringResource(R.string.calendar_add), R.drawable.ic_calendar_add, calendar.addsToDeviceCalendar, { days.setAddsToDeviceCalendar(id, it) })
          }
        }
      }
      if (order.rows.size > 1) {
        item { SectionHeader(stringResource(R.string.calendar_order)) }
        itemsIndexed(order.rows, key = { _, it -> it.id }) { index, row ->
          ReorderableItem(order.state, key = row.id) {
            SectionRow(index, order.rows.size) {
              val rowName = calendarName(row)
              SettingsRow(
                rowName,
                R.drawable.ic_calendar,
                onClick = null,
                oneLine = true,
                endContent = { order.Handle(this, stringResource(R.string.calendar_move, rowName)) },
              )
            }
          }
        }
        item {
          Spacer(Modifier.height(16.dp))
          TextButton(
            onClick = { deleting = true },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).heightIn(min = Metrics.control),
            colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
          ) {
            Text(stringResource(R.string.calendar_delete))
          }
        }
      }
    }
  }
  if (deleting) {
    AlertDialog(
      onDismissRequest = { deleting = false },
      title = { Text(stringResource(R.string.calendar_delete_title, title)) },
      text = { Text(stringResource(R.string.calendar_delete_text)) },
      confirmButton = {
        TextButton(
          onClick = {
            deleting = false
            days.deleteCalendar(id)
          },
          colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
        ) {
          Text(stringResource(R.string.calendar_delete_confirm))
        }
      },
      dismissButton = { TextButton(onClick = { deleting = false }) { Text(stringResource(R.string.cancel)) } },
    )
  }
}
