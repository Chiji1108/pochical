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
import androidx.compose.runtime.LaunchedEffect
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
import app.pochical.groups.CalendarGroups
import app.pochical.design.Metrics
import app.pochical.design.SyncLimits
import app.pochical.design.TextLimits
import app.pochical.kit.Blanks
import app.pochical.kit.CalendarId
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
 * カレンダー (spec/calendar.md, Calendars), the calendars' page, from the calendar menu and 設定 alike:
 * every calendar in the person's order, each opening its カレンダーの設定 ([CalendarOptionsPage]), then
 * カレンダーを追加, not offered at `syncLimits.calendars`. While there are two or more, 並び替え shows
 * handles to drag them into another order, and the note says which one the shortcuts use.
 */
@Composable
fun CalendarsPage(navigation: PageNavigation) {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  var sorting by rememberSaveable { mutableStateOf(false) }
  val list = rememberLazyListState()
  val order = rememberDragOrder(calendars, { it.id.key }, list) { days.orderCalendars(it.map(CalendarId::of)) }
  LaunchedEffect(calendars.size) { if (calendars.size < 2) sorting = false }
  SettingsPage(
    stringResource(R.string.calendars),
    navigation::back,
    actions = {
      if (calendars.size > 1) {
        SortToggle(sorting) { sorting = !sorting }
      }
    },
  ) { padding ->
    LazyColumn(state = list, contentPadding = padding) {
      // The calendars, then カレンダーを追加, one rounded group of segments.
      val adds = !sorting && calendars.size < SyncLimits.calendars
      val count = order.rows.size + if (adds) 1 else 0
      item { Spacer(Modifier.height(8.dp)) }
      itemsIndexed(order.rows, key = { _, calendar -> calendar.id.key }) { index, calendar ->
        ReorderableItem(order.state, key = calendar.id.key, enabled = sorting) {
          SectionRow(index, count) {
            val name = calendarName(calendar)
            SettingsRow(
              name,
              R.drawable.ic_calendar,
              oneLine = true,
              onClick = if (sorting) null else ({ navigation.open(RootPage.CalendarOptions(calendar.id)) }),
              endContent = if (sorting) ({ order.Handle(this, stringResource(R.string.calendar_move, name)) }) else null,
            )
          }
        }
      }
      if (adds) {
        item {
          SectionRow(count - 1, count) {
            SettingsRow(stringResource(R.string.calendar_new), R.drawable.ic_add, onClick = { navigation.open(RootPage.NewCalendar) }, end = RowEnd.None)
          }
        }
      }
      if (calendars.size > 1 && calendars.any { !it.plans }) item { Footnote(stringResource(R.string.calendars_note)) }
      if (sorting) item { Footnote(stringResource(R.string.calendars_sort_note)) }
    }
  }
}

/**
 * カレンダーの設定, the calendar [id]'s own page over カレンダー, titled with its name (spec/calendar.md,
 * Calendars): its 名前, kept as the field is left; シフトの期間, showing the account's of before while it
 * has none of its own, and 休みの日は入れない for a calendar of shifts (The shift period, Days left blank);
 * グループに見せる, which of the person's groups it is shown to; its リマインド and 端末カレンダーに追加; and カレンダーを消す, asked once first, never for the last
 * calendar. Each is the calendar's value, sent whole. Once this calendar is gone the page goes with
 * it, back to カレンダー (RootNavigator.calendarsKept).
 */
@Composable
fun CalendarOptionsPage(id: CalendarId, navigation: PageNavigation) {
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

  SettingsPage(title, navigation::back) { padding ->
    LazyColumn(contentPadding = padding) {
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
          SettingsSection(footnote = stringResource(R.string.calendar_blanks_note)) {
            row {
              SettingsSwitchRow(
                stringResource(R.string.calendar_blanks_off),
                R.drawable.ic_event_available,
                calendar.blanks == Blanks.Off,
                { days.setBlanks(id, if (it) Blanks.Off else Blanks.Unentered) },
              )
            }
          }
        }
      }
      item { CalendarGroups(calendar) { navigation.open(RootPage.GroupCalendar(it, id, titledByGroup = true)) } }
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
      if (calendars.size > 1) {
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
