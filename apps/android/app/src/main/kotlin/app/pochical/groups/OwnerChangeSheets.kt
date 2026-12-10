package app.pochical.groups

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SheetState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.Footnote
import app.pochical.ListSheet
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.ReviewPrompt
import app.pochical.RowEnd
import app.pochical.SettingsRadioRow
import app.pochical.SettingsRow
import app.pochical.SettingsSection
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.calendarName
import app.pochical.chat.shownName
import app.pochical.design.Metrics
import app.pochical.kit.CalendarId
import app.pochical.kit.CalendarLeft
import app.pochical.kit.CalendarPassed
import app.pochical.kit.CalendarsFull
import app.pochical.kit.EditorsAfter
import app.pochical.kit.NewOwner
import app.pochical.kit.PhotoShelf
import app.pochical.kit.editorsAfter
import app.pochical.kit.leavingAsks
import app.pochical.kit.newOwners
import app.pochical.kit.own
import app.pochical.rememberRead
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch

// The sheets a calendar's owner changes on (spec/calendar.md, Changing its owner): each says what
// will change before it does.

/** Whom the person's calendar may change its owner to, its groups' sockets held for who is in them. */
@Composable
fun rememberNewOwners(calendar: CalendarId.Own): List<NewOwner> {
  HoldSockets()
  val database = LocalDatabase.current
  return rememberRead(database, calendar) { database.newOwners(calendar) }.orEmpty()
}

/** The person's calendars leaving the group, or every group for null, asks about; null until read. */
@Composable
fun rememberLeavingAsks(groupId: String?): List<CalendarLeft>? {
  val database = LocalDatabase.current
  return rememberRead(database, groupId) { database.leavingAsks(groupId) }
}

/** Holds the sockets of every group of the person's, for who is in them. */
@Composable
fun HoldSockets() {
  val values = LocalValues.current
  val groups = rememberRead(values) { values.groups() }.orEmpty()
  for (group in groups) key(group.id) { HoldSocket(group.id) }
}

/**
 * 持ち主を変える from the calendar's settings: 新しい持ち主, one of [people], then what will change, in
 * the same sheet. Asked for, the card is in the chat of the group they were picked from ([onAsked]).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OfferOwnerSheet(calendar: CalendarId.Own, people: List<NewOwner>, onDismiss: () -> Unit, onAsked: () -> Unit) {
  val calls = LocalGroupCalls.current
  val me = rememberMeId() ?: return
  val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
  var picked by remember { mutableStateOf<NewOwner?>(null) }
  val to = picked
  if (to == null) {
    ListSheet(onDismiss, stringResource(R.string.owner_new), sheetState = sheet) {
      item {
        SettingsSection {
          for (person in people) {
            row {
              SettingsRow(
                person.shownName(),
                icon = null,
                onClick = { picked = person },
                leading = { MemberAvatar(person.shownName(), person.photoId, PhotoShelf.Group(person.groupId), 32.dp) },
              )
            }
          }
        }
      }
    }
  } else {
    val myName = members(to.groupId).find { it.userId == me }?.shownName().orEmpty()
    GivenSheet(
      calendar.id,
      to.userId,
      to.shownName(),
      stringResource(R.string.owner_stays_editor, myName) + stringResource(R.string.owner_offer_note),
      sheet,
      onDismiss,
      onAsked,
    ) {
      calls.proposeOwner(to.groupId, me, calendar.id, to.userId)
    }
  }
}

/** 持ち主を変える from the card of someone who asked for the person's calendar. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GiveSheet(calendarId: String, to: String, nameOf: (String) -> String, onDismiss: () -> Unit, give: suspend () -> Unit) {
  val me = rememberMeId() ?: return
  HoldSockets()
  GivenSheet(
    calendarId,
    to,
    nameOf(to),
    stringResource(R.string.owner_stays_editor, nameOf(me)),
    rememberModalBottomSheetState(skipPartiallyExpanded = true),
    onDismiss,
    onDone = onDismiss,
    give,
  )
}

/** What the person's calendar going to someone else changes. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GivenSheet(
  calendarId: String,
  to: String,
  toName: String,
  note: String,
  sheet: SheetState,
  onDismiss: () -> Unit,
  onDone: () -> Unit,
  act: suspend () -> Unit,
) {
  val me = rememberMeId() ?: return
  OwnerSheet(
    stringResource(R.string.owner_change),
    stringResource(R.string.owner_given, toName),
    rememberEditorsAfter(me, calendarId, to),
    note,
    stringResource(R.string.owner_change),
    stringResource(R.string.owner_their_calendars_full, toName),
    sheet,
    onDismiss,
    onDone,
    act,
  )
}

/** 受け取る: what becoming the owner of [ownerId]'s calendar changes, [name] as its card names it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReceiveSheet(ownerId: String, calendarId: String, name: String, onDismiss: () -> Unit, receive: suspend () -> Unit) {
  val me = rememberMeId() ?: return
  HoldSockets()
  OwnerSheet(
    stringResource(R.string.owner_receive),
    stringResource(R.string.owner_received, name),
    rememberEditorsAfter(ownerId, calendarId, me),
    stringResource(R.string.owner_receive_note),
    stringResource(R.string.owner_receive),
    stringResource(R.string.owner_my_calendars_full),
    rememberModalBottomSheetState(skipPartiallyExpanded = true),
    onDismiss,
    onDone = {},
    receive,
  )
}

@Composable
private fun rememberEditorsAfter(ownerId: String, calendarId: String, to: String): List<EditorsAfter> {
  val database = LocalDatabase.current
  return rememberRead(database, ownerId, calendarId, to) { database.editorsAfter(ownerId, calendarId, to) }.orEmpty()
}

/**
 * What a change of owner does, [lead] and 編集できる人 as it will be ([editors]), over the button that
 * does it ([act]). It needs a connection, and one that fails says so and changes nothing, [full] when
 * the new owner keeps as many calendars as an account may.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OwnerSheet(
  title: String,
  lead: String,
  editors: List<EditorsAfter>,
  note: String,
  action: String,
  full: String,
  sheet: SheetState,
  onDismiss: () -> Unit,
  onDone: () -> Unit,
  act: suspend () -> Unit,
) {
  val ask = rememberOwnerCall(full)
  ListSheet(
    onDismiss,
    title,
    sheetState = sheet,
    footer = { SheetAction(action, ask.busy) { ask.run(onDone, act) } },
  ) {
    lead(lead)
    if (editors.isNotEmpty()) {
      item {
        SettingsSection(stringResource(R.string.calendar_editors)) {
          for (after in editors) {
            row {
              SettingsRow(
                after.group.name,
                icon = null,
                onClick = null,
                leading = { GroupMarkBadge(after.group.mark, shelf = PhotoShelf.Group(after.group.id)) },
                supporting =
                  if (after.everyone) stringResource(R.string.calendar_editors_all) else after.people.map { it.shownName() }.joinToString("、"),
              )
            }
          }
        }
      }
    }
    item { Footnote(note) }
  }
  ask.Failure()
}

/**
 * Leaving the group [groupId], or every group with the account for null, with calendars others edit
 * there: who is to own each of [asks], starting at no one. One calendar at least stays the person's,
 * so once all their others are picked for, the last has no one to pick.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeavingSheet(asks: List<CalendarLeft>, groupId: String?, onDismiss: () -> Unit, onLeave: (List<CalendarPassed>) -> Unit) {
  val picks = remember { mutableStateMapOf<CalendarId, NewOwner>() }
  val calendars by LocalOwnDays.current.calendars.collectAsStateWithLifecycle()
  val full = picks.size >= calendars.own.size - 1
  ListSheet(
    onDismiss,
    stringResource(R.string.owner_leaving_title),
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    footer = {
      SheetAction(stringResource(if (groupId == null) R.string.account_delete else R.string.owner_leaving_leave), danger = true) {
        // One who may be its owner no more meanwhile is picked no more.
        onLeave(asks.mapNotNull { ask -> picks[ask.calendar.id]?.takeIf { it in ask.people }?.let { CalendarPassed(it.groupId, ask.calendar.id.id, it.userId) } })
      }
    },
  ) {
    items(asks, key = { it.calendar.id.key }) { ask ->
      val id = ask.calendar.id
      val picked = picks[id]?.takeIf { it in ask.people }
      SettingsSection(stringResource(R.string.owner_leaving_new, calendarName(ask.calendar)), modifier = Modifier.selectableGroup()) {
        row { SettingsRadioRow(stringResource(R.string.owner_leaving_keep), picked == null, onClick = { picks.remove(id) }) }
        for (person in ask.people) {
          row { SettingsRadioRow(person.shownName(), picked == person, onClick = { picks[id] = person }, enabled = !full || id in picks) }
        }
      }
    }
    if (full && asks.size > picks.size) item { Footnote(stringResource(R.string.owner_leaving_last)) }
    item { Footnote(stringResource(if (groupId == null) R.string.owner_leaving_account_note else R.string.owner_leaving_note)) }
  }
}

private fun LazyListScope.lead(words: String) = item {
  Text(
    words,
    Modifier.padding(horizontal = 24.dp, vertical = 4.dp),
    style = MaterialTheme.typography.bodyLarge,
    color = LocalThemeColors.current.textPrimary,
  )
}

/** A sheet's one action at its foot, a spinner in its place while it is [busy]. */
@Composable
private fun SheetAction(label: String, busy: Boolean = false, danger: Boolean = false, onClick: () -> Unit) {
  val colors =
    if (danger) ButtonDefaults.buttonColors(MaterialTheme.colorScheme.error, MaterialTheme.colorScheme.onError) else ButtonDefaults.buttonColors()
  Button(onClick, ButtonDefaults.shapes(), Modifier.fillMaxWidth().heightIn(min = Metrics.control), enabled = !busy, colors = colors) {
    if (busy) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp) else Text(label)
  }
}

/** A call changing a calendar's owner, one at a time, and what is said of one that failed. */
class OwnerCall internal constructor(private val start: (suspend () -> Unit) -> Unit, private val failedWords: (Exception) -> Pair<String, Boolean>) {
  var busy by mutableStateOf(false)
    private set

  private var failed by mutableStateOf<Pair<String, Boolean>?>(null)

  fun run(onDone: () -> Unit = {}, act: suspend () -> Unit) {
    if (busy) return
    busy = true
    start {
      try {
        act()
        onDone()
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        ReviewPrompt.troubled = true
        failed = failedWords(e)
      } finally {
        busy = false
      }
    }
  }

  @Composable
  fun Failure() {
    failed?.let { (words, again) -> FailedDialog(words, again) { failed = null } }
  }
}

/** A change of owner's call from here, [full] said when the new owner keeps as many calendars as an account may, else [failed]. */
@Composable
fun rememberOwnerCall(full: String = "", failed: String = stringResource(R.string.owner_not_changed)): OwnerCall {
  val scope = rememberCoroutineScope()
  return remember(full, failed) {
    OwnerCall({ scope.launch { it() } }) { e -> if (e is CalendarsFull) full to false else failed to true }
  }
}
