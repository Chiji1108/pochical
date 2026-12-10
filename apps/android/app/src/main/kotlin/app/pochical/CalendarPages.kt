package app.pochical

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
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
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.calendarName
import app.pochical.calendar.ownerNote
import app.pochical.groups.CalendarGroups
import app.pochical.design.Metrics
import app.pochical.design.SyncLimits
import app.pochical.design.TextLimits
import app.pochical.groups.LocalGroupCalls
import app.pochical.groups.MemberAvatar
import app.pochical.groups.OfferOwnerSheet
import app.pochical.groups.rememberMeId
import app.pochical.groups.rememberNewOwners
import app.pochical.groups.rememberOwnerCall
import app.pochical.kit.Blanks
import app.pochical.kit.CalendarId
import app.pochical.kit.KeptCalendar
import app.pochical.kit.PhotoShelf
import app.pochical.kit.ShiftPeriod
import app.pochical.design.PlanSet
import app.pochical.design.ReadyPatterns
import app.pochical.kit.fitsCalendarName
import app.pochical.kit.own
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
 * every calendar of the person's in their order, then those others let them edit, each opening its
 * カレンダーの設定 ([CalendarOptionsPage]), one kept off home saying 非表示, then カレンダーを追加, not offered
 * at `syncLimits.calendars` of their own. While there are two or more of theirs, 並び替え shows handles
 * to drag them into another order, and the note says which one the shortcuts use.
 */
@Composable
fun CalendarsPage(navigation: PageNavigation) {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  var sorting by rememberSaveable { mutableStateOf(false) }
  val list = rememberLazyListState()
  val own = calendars.own
  val others = calendars - own
  val order = rememberDragOrder(own, { it.id.key }, list) { days.orderCalendars(it.map(CalendarId::of)) }
  LaunchedEffect(own.size) { if (own.size < 2) sorting = false }
  SettingsPage(
    stringResource(R.string.calendars),
    navigation::back,
    actions = {
      if (own.size > 1) {
        SortToggle(sorting) { sorting = !sorting }
      }
    },
  ) { padding ->
    LazyColumn(state = list, contentPadding = padding) {
      // The calendars, then カレンダーを追加, one rounded group of segments.
      val adds = !sorting && own.size < SyncLimits.calendars
      val count = calendars.size + if (adds) 1 else 0
      item { Spacer(Modifier.height(8.dp)) }
      itemsIndexed(order.rows, key = { _, calendar -> calendar.id.key }) { index, calendar ->
        ReorderableItem(order.state, key = calendar.id.key, enabled = sorting) {
          SectionRow(index, count) {
            val name = calendarName(calendar)
            SettingsRow(
              name,
              R.drawable.ic_calendar,
              oneLine = true,
              supporting = homeNote(calendar),
              onClick = if (sorting) null else ({ navigation.open(RootPage.CalendarOptions(calendar.id)) }),
              endContent = if (sorting) ({ order.Handle(this, stringResource(R.string.calendar_move, name)) }) else null,
            )
          }
        }
      }
      itemsIndexed(others, key = { _, calendar -> calendar.id.key }) { index, calendar ->
        SectionRow(own.size + index, count) {
          SettingsRow(
            calendarName(calendar),
            R.drawable.ic_calendar,
            oneLine = true,
            supporting = homeNote(calendar),
            onClick = if (sorting) null else ({ navigation.open(RootPage.CalendarOptions(calendar.id)) }),
          )
        }
      }
      if (adds) {
        item {
          SectionRow(count - 1, count) {
            SettingsRow(stringResource(R.string.calendar_new), R.drawable.ic_add, onClick = { navigation.open(RootPage.NewCalendar) }, end = RowEnd.None)
          }
        }
      }
      if (own.size > 1 && own.any { !it.plans }) item { Footnote(stringResource(R.string.calendars_note)) }
      if (sorting) item { Footnote(stringResource(R.string.calendars_sort_note)) }
    }
  }
}

/** What カレンダー says under a calendar's name: 持ち主 さくら of someone else's, and 非表示 of one kept off home. */
@Composable
private fun homeNote(calendar: KeptCalendar): String? =
  listOfNotNull(ownerNote(calendar), if (calendar.onHome) null else stringResource(R.string.calendar_off_home_note)).joinToString("・").ifEmpty { null }

/**
 * カレンダーの設定, the calendar [id]'s own page over カレンダー, titled with its name (spec/calendar.md,
 * Calendars): its 名前, kept as the field is left; シフトの期間, showing the account's of before while it
 * has none of its own, and 休みの日は入れない for a calendar of shifts (The shift period, Days left blank);
 * グループに見せる, which of the person's groups it is shown to, with 持ち主を変える under it while there is
 * someone to change it to; its リマインド and 端末カレンダーに追加;
 * ホームに表示しない, not for the last one on home; and カレンダーを消す, asked once first, never for the last
 * calendar. Each but ホームに表示しない is the calendar's value, sent whole. Someone else's has its 持ち主
 * first, with 持ち主になりたい to ask for it, then its name, シフトの期間 and 休みの日は入れない dimmed, as they are its owner's to change, and
 * ホームに表示しない. Once this calendar is gone, deleted or no longer the person's to edit, the page goes
 * with it, back to カレンダー (RootNavigator.calendarsKept).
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
  val owner = calendar.owner
  val calls = LocalGroupCalls.current
  val resources = LocalResources.current
  val scope = rememberCoroutineScope()
  val snackbar = remember { SnackbarHostState() }
  val ask = rememberOwnerCall(stringResource(R.string.owner_my_calendars_full))
  val me = rememberMeId()
  val newOwners = if (id is CalendarId.Own && calendars.own.size > 1) rememberNewOwners(id) else emptyList()
  var offering by rememberSaveable { mutableStateOf(false) }
  val say = { words: Int -> scope.launch { snackbar.showSnackbar(resources.getString(words)) } }

  SettingsPage(title, navigation::back, snackbar = snackbar) { padding ->
    LazyColumn(contentPadding = padding) {
      if (id is CalendarId.Others && owner != null) {
        item {
          SettingsSection(footnote = stringResource(R.string.calendar_owner_changes, owner.name)) {
            row {
              SettingsRow(
                stringResource(R.string.calendar_owner),
                icon = null,
                onClick = null,
                leading = { MemberAvatar(owner.name, owner.photoId, PhotoShelf.Group(id.groupId), 28.dp) },
                value = owner.name,
              )
            }
            row {
              SettingsRow(
                stringResource(R.string.owner_ask),
                R.drawable.ic_person,
                onClick = {
                  if (me != null) ask.run(onDone = { say(R.string.owner_asked_waits) }) { calls.proposeOwner(id.groupId, id.ownerId, id.id, me) }
                },
                supporting = stringResource(R.string.owner_ask_note, owner.name),
                end = RowEnd.None,
                endContent = if (ask.busy) ({ CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp) }) else null,
                enabled = me != null && !ask.busy,
              )
            }
          }
        }
      }
      item {
        LimitedTextField(
          name.field.value,
          { name.field.value = it },
          TextLimits.calendarName,
          stringResource(R.string.name),
          Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).onFocusChanged { if (!it.isFocused) name.keep() },
          placeholder = title,
          enabled = owner == null,
        )
      }
      // A calendar of plans has nothing to choose: it pages by the month, its blank days nothing.
      if (!calendar.plans) {
        item { PeriodSection(calendar.period(accountPeriod).start, enabled = owner == null) { days.setPeriod(id, ShiftPeriod(it)) } }
        item {
          SettingsSection(footnote = stringResource(R.string.calendar_blanks_note)) {
            row {
              SettingsSwitchRow(
                stringResource(R.string.calendar_blanks_off),
                R.drawable.ic_event_available,
                calendar.blanks == Blanks.Off,
                { days.setBlanks(id, if (it) Blanks.Off else Blanks.Unentered) },
                enabled = owner == null,
              )
            }
          }
        }
      }
      if (owner == null) {
        item { CalendarGroups(calendar) { navigation.open(RootPage.GroupCalendar(it, id, titledByGroup = true)) } }
        if (newOwners.isNotEmpty()) {
          item { SettingsSection { row { SettingsRow(stringResource(R.string.owner_change), R.drawable.ic_person, onClick = { offering = true }) } } }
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
      }
      // The last one on home stays there.
      if (!calendar.onHome || calendars.count { it.onHome } > 1) {
        item {
          SettingsSection(footnote = stringResource(R.string.calendar_off_home_about)) {
            row {
              SettingsSwitchRow(stringResource(R.string.calendar_off_home), icon = null, !calendar.onHome, { days.setOffHome(id, it) })
            }
          }
        }
      }
      if (owner == null && calendars.own.size > 1) {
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
  ask.Failure()
  if (offering && id is CalendarId.Own) {
    OfferOwnerSheet(id, newOwners, onDismiss = { offering = false }) {
      offering = false
      say(R.string.owner_offered_waits)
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
