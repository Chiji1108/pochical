package app.pochical.notifications

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.Footnote
import app.pochical.LocalDeviceSettings
import app.pochical.R
import app.pochical.rememberRead
import app.pochical.RootPage
import app.pochical.RowEnd
import app.pochical.SectionHeader
import app.pochical.SettingsPage
import app.pochical.SettingsRow
import app.pochical.SettingsSection
import app.pochical.SettingsSwitchRow
import app.pochical.chat.BlockedMembers
import app.pochical.chat.rememberBlockedPeople
import app.pochical.chat.rememberUnblocking
import app.pochical.chat.shownName
import app.pochical.groups.GroupMarkBadge
import app.pochical.groups.LocalValues
import app.pochical.groups.MemberAvatar
import app.pochical.groups.rememberMeId
import app.pochical.kit.ChatKey
import app.pochical.kit.ChatNotificationState
import app.pochical.kit.ChatNotificationsSummary
import app.pochical.kit.GROUP_THREAD
import app.pochical.kit.PhotoShelf
import app.pochical.kit.chatNotificationsSummary
import app.pochical.kit.otherIn
import kotlinx.coroutines.launch

/** 設定 › 通知 › チャット's row, its value as iOS's (spec/vectors/unread.json, notificationsSummary). */
@Composable
fun ChatNotificationsRow(open: (RootPage) -> Unit) {
  val allowed by LocalNotificationPermission.current.allowed.collectAsStateWithLifecycle()
  val values = LocalValues.current
  val groups = rememberRead(values) { values.groups() }
  // Its value once the device has read the switches and the groups, never a guess before.
  val summary = rememberChatNotifications()?.let { switches -> groups?.let { chatNotificationsSummary(it.map { it.id }, switches, allowed) } }
  SettingsRow(
    stringResource(R.string.notifications_chat),
    R.drawable.ic_notifications,
    onClick = { open(RootPage.ChatNotifications) },
    value =
      when (summary) {
        null -> null
        ChatNotificationsSummary.On -> stringResource(R.string.notifications_on)
        ChatNotificationsSummary.Off -> stringResource(R.string.notifications_off)
        is ChatNotificationsSummary.Groups -> stringResource(R.string.notifications_groups, summary.count)
      },
  )
}

/**
 * 設定 › 通知 › チャット (spec/chat.md, Notifications; /design's and iOS's ChatNotificationsPage): the
 * card that asks for notifications while the app may not show them; each group's chat's switch;
 * the one-to-one chats turned off as the page opened, to turn back on; what a chat turned off still
 * notifies (メンションはいつも通知, シフトの変更はいつも通知); whom the
 * user has blocked, to unblock; and the system's settings, where Android keeps each channel's sound
 * and look.
 */
@Composable
fun ChatNotificationsPage(onBack: () -> Unit) {
  val context = LocalContext.current
  val values = LocalValues.current
  val groups by remember(values) { values.groups() }.collectAsStateWithLifecycle(emptyList())
  val members by remember(values) { values.allMembers() }.collectAsStateWithLifecycle(emptyList())
  val read = rememberChatNotifications()
  val me = rememberMeId()
  val snackbar = remember { SnackbarHostState() }
  val switches = rememberChatSwitches(snackbar)
  // The one-to-one chats turned off as the page opened, as the switches show them: one turned on
  // again stays, to turn off again here. Read once they are, and kept while the page is.
  var directOff by rememberSaveable(stateSaver = chatKeysSaver) { mutableStateOf<List<ChatKey>?>(null) }
  LaunchedEffect(read) {
    if (directOff == null && read != null) directOff = read.muted.filter { it.threadId != GROUP_THREAD }.sortedBy { it.threadId }
  }
  // Nothing of the switches is shown until they are read, so none shows what it is not.
  val notifications = read ?: ChatNotificationState()
  val blocked = rememberBlockedPeople()
  val unblock = rememberUnblocking(snackbar)
  SettingsPage(title = stringResource(R.string.notifications_chat), onBack = onBack, snackbar = snackbar) { padding ->
    LazyColumn(contentPadding = padding) {
      item { PermissionCard() }
      item {
        SettingsSection(
          stringResource(R.string.notifications_group_chats),
          footnote = read?.let { mutedNote(it) },
        ) {
          for (group in if (read == null) emptyList() else groups) {
            row {
              SwitchRow(switches.chat(notifications, group.id, GROUP_THREAD), headline = group.name) {
                GroupMarkBadge(group.mark, shelf = PhotoShelf.Group(group.id))
              }
            }
          }
        }
      }
      item {
        SettingsSection(stringResource(R.string.notifications_direct_chats), footnote = stringResource(R.string.notifications_direct_chats_note)) {
          for (chat in directOff.orEmpty()) {
            row {
              val group = groups.firstOrNull { it.id == chat.groupId }
              val other = me?.let { otherIn(chat.threadId, it) }
              val person = members.firstOrNull { it.groupId == chat.groupId && it.userId == other }
              val name = person?.shownName() ?: stringResource(R.string.blocked_someone)
              SwitchRow(switches.chat(notifications, chat.groupId, chat.threadId), headline = name, supporting = group?.name) {
                MemberAvatar(name, person?.photoId.orEmpty(), PhotoShelf.Group(chat.groupId), 40.dp)
              }
            }
          }
        }
      }
      item {
        // One switch each for every chat: wanting a group quiet even when it calls you, or its
        // shifts unheard while its talk is heard, is rare (spec/chat.md, Notifications).
        SettingsSection(stringResource(R.string.notifications_when_muted)) {
          if (read != null) {
            row {
              SwitchRow(
                switches.mentions(notifications),
                headline = stringResource(R.string.notifications_mentions_always),
                supporting = stringResource(R.string.notifications_mentions_always_about),
                icon = R.drawable.ic_mark_chat_unread,
              )
            }
            row {
              SwitchRow(
                switches.shifts(notifications),
                headline = stringResource(R.string.notifications_shifts_always),
                supporting = stringResource(R.string.notifications_shifts_always_about),
                icon = R.drawable.ic_event,
              )
            }
          }
        }
      }
      item { BlockedMembers(blocked, unblock) }
      item {
        SettingsSection(modifier = Modifier.padding(top = 24.dp)) {
          row {
            SettingsRow(
              stringResource(R.string.notifications_system),
              R.drawable.ic_settings,
              onClick = { context.startActivity(systemSettings(context.packageName)) },
              supporting = stringResource(R.string.notifications_system_about),
              end = RowEnd.Outside,
            )
          }
        }
      }
    }
  }
}

/**
 * A group's own 通知 (spec/chat.md, Notifications; iOS's GroupSettingsPage): the same switch as the
 * group's on 設定 › 通知 › チャット, and the note saying what still notifies while it is off. A change
 * the server does not keep is said in [snackbar].
 */
@Composable
fun GroupChatNotifications(groupId: String, snackbar: SnackbarHostState) {
  // Nothing of it, its heading too, until the switches are read, so none shows what it is not.
  val read = rememberChatNotifications() ?: return
  val switches = rememberChatSwitches(snackbar)
  SettingsSection(
    stringResource(R.string.settings_notifications),
    footnote = mutedNote(read),
  ) {
    row { SwitchRow(switches.chat(read, groupId, GROUP_THREAD), headline = stringResource(R.string.group_chat_notifications), icon = R.drawable.ic_notifications) }
  }
}

/**
 * What a group chat turned off still notifies, said under its switch: a line that mentions the
 * reader and a member's shifts changed, each while its いつも通知 is on; null when neither is.
 */
@Composable
private fun mutedNote(state: ChatNotificationState): String? =
  when {
    state.mentionsWhenMuted && state.shiftsWhenMuted -> stringResource(R.string.notifications_group_chats_note)
    state.mentionsWhenMuted -> stringResource(R.string.notifications_group_chats_note_mentions)
    state.shiftsWhenMuted -> stringResource(R.string.notifications_group_chats_note_shifts)
    else -> null
  }

/** A switch as shown, and what turning it does. */
private class ChatSwitch(val on: Boolean, val turn: (Boolean) -> Unit)

/**
 * The chats' switches as the pages holding them show them: each shown as turned at once
 * (ChatNotificationSwitches), and said in the page's [SnackbarHostState] should the server not keep it.
 */
private class ChatSwitches(private val switching: ChatSwitching, private val done: (Boolean) -> Unit) {
  /** The switch of the chat [threadId] of [groupId], on while it notifies. */
  fun chat(state: ChatNotificationState, groupId: String, threadId: String) =
    ChatSwitch(!state.isMuted(groupId, threadId)) { on -> switching.setMuted(groupId, threadId, !on, done) }

  /** メンションはいつも通知's switch. */
  fun mentions(state: ChatNotificationState) = ChatSwitch(state.mentionsWhenMuted) { on -> switching.setMentionsWhenMuted(on, done) }

  /** シフトの変更はいつも通知's switch. */
  fun shifts(state: ChatNotificationState) = ChatSwitch(state.shiftsWhenMuted) { on -> switching.setShiftsWhenMuted(on, done) }
}

@Composable
private fun rememberChatSwitches(snackbar: SnackbarHostState): ChatSwitches {
  val switching = rememberChatSwitching()
  val scope = rememberCoroutineScope()
  val failed = stringResource(R.string.notifications_change_failed)
  return remember(switching, snackbar, failed, scope) {
    ChatSwitches(switching) { kept -> if (!kept) scope.launch { snackbar.showSnackbar(failed) } }
  }
}

/** A row its switch turns on and off, the whole row toggling it as Material's lists do. */
@Composable
private fun SwitchRow(switch: ChatSwitch, headline: String, supporting: String? = null, icon: Int? = null, leading: (@Composable () -> Unit)? = null) {
  SettingsSwitchRow(headline, icon, switch.on, switch.turn, supporting = supporting?.takeIf { it.isNotEmpty() }, leading = leading, oneLine = leading != null)
}

/** The one-to-one chats turned off as the page opened, kept across the process's death; none kept before they are read. */
private val chatKeysSaver =
  Saver<List<ChatKey>?, ArrayList<String>>(
    save = { keys -> keys?.flatMapTo(ArrayList()) { listOf(it.groupId, it.threadId) } },
    restore = { saved -> saved.chunked(2).map { (groupId, threadId) -> ChatKey(groupId, threadId) } },
  )

/**
 * Over the notification settings while Pochical may not notify (/design's PermissionCard): a way
 * to be asked, Android 13's question put while it can be, or to the system's settings once it was
 * turned down for good or notifications were turned off there.
 */
@Composable
fun PermissionCard() {
  val allowed by LocalNotificationPermission.current.allowed.collectAsStateWithLifecycle()
  if (allowed) return
  val context = LocalContext.current
  val asking = LocalNotificationAsking.current
  val mayAsk = asking.mayAsk
  AskingCard(
    icon = if (mayAsk) R.drawable.ic_notifications else R.drawable.ic_notifications_off,
    title = stringResource(if (mayAsk) R.string.permission_not_asked else R.string.permission_denied),
    about = stringResource(if (mayAsk) R.string.permission_not_asked_about else R.string.permission_denied_about),
    action = stringResource(if (mayAsk) R.string.permission_ask else R.string.permission_open_settings),
    onAction = { if (mayAsk) asking.ask() else context.startActivity(systemSettings(context.packageName)) },
  )
}

/** A card over a settings page asking for what the system has not allowed yet: what, why, and the way to it. */
@Composable
fun AskingCard(icon: Int, title: String, about: String, action: String, onAction: () -> Unit) {
  Card(
    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHighest),
    shape = MaterialTheme.shapes.extraLarge,
    modifier = Modifier.fillMaxWidth().padding(16.dp),
  ) {
    Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      Box(
        Modifier.size(40.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
        contentAlignment = Alignment.Center,
      ) {
        Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onPrimaryContainer)
      }
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, style = MaterialTheme.typography.titleSmall)
        Text(about, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Button(onClick = onAction, shapes = ButtonDefaults.shapes(), modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) { Text(action) }
      }
    }
  }
}

/**
 * Android 13's question whether the app may notify: whether it may be put now, whether it was ever
 * put, and putting it.
 */
@Stable
class NotificationAsking(private val state: State<Asked>, private val put: () -> Unit) {
  /** Where the question stands: whether it may be put now, and whether it ever was. */
  data class Asked(val mayAsk: Boolean, val asked: Boolean)

  val mayAsk: Boolean
    get() = state.value.mayAsk

  /** It may be put and never was: what iOS calls not asked, when the reminders are offered. */
  val notAsked: Boolean
    get() = state.value.mayAsk && !state.value.asked

  /** Puts the question, while it may be put; otherwise nothing. */
  fun ask() {
    if (mayAsk) put()
  }

  /**
   * Puts the question the first time a notification is wanted, until it is answered (spec/chat.md,
   * Notifications): as a line is sent, a chat's notifications are turned on, or a reminder is
   * taken. Until it is answered yes the device does not hear the server's notifications at all.
   */
  fun askOnce() {
    if (notAsked) put()
  }
}

/** The question whether the app may notify, for the screens: [rememberNotificationAsking]'s, at the root. */
val LocalNotificationAsking = staticCompositionLocalOf<NotificationAsking> { error("No notification question above this screen") }

/**
 * The question whether the app may notify, put while Android 13 can put it: not before Android 13,
 * where notifications need no asking, while the app may notify, or once turned down for good. Held
 * at the root of the screens and handed down ([LocalNotificationAsking]), so its answer is heard
 * whatever page put it, one that closed as it was put too (saving a reminder).
 */
@Composable
fun rememberNotificationAsking(): NotificationAsking {
  val permission = LocalNotificationPermission.current
  val allowed by permission.allowed.collectAsStateWithLifecycle()
  val settings by rememberUpdatedState(LocalDeviceSettings.current)
  val activity = LocalActivity.current
  // Whether the question was refused before it was put this time: refused again, it is refused for
  // good, as Android then puts it no more. Refused once, or dismissed unanswered, it is put again.
  var refusedBefore by rememberSaveable { mutableStateOf(false) }
  // Put and not yet answered: a second call meanwhile (two taps in one frame) puts nothing.
  var putting by remember { mutableStateOf(false) }
  val launcher =
    rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      putting = false
      if (!granted && refusedBefore) settings.change { it.copy(notificationsRefused = true) }
      // Asked once answered: allowed, or turned down (Android then gives its rationale). A dialog
      // dismissed unanswered leaves it not asked, as iOS's not determined, to be put again.
      val answered = granted || refusedBefore || activity?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) == true
      if (answered && !settings.device.notificationsAsked) settings.change { it.copy(notificationsAsked = true) }
      permission.read()
    }
  val state = rememberUpdatedState(
    NotificationAsking.Asked(
      mayAsk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !allowed && !settings.device.notificationsRefused,
      asked = settings.device.notificationsAsked,
    )
  )
  return remember(launcher, activity) {
    NotificationAsking(state) put@{
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || putting) return@put
      putting = true
      refusedBefore = activity?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) == true
      launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
  }
}

/** The system's settings of the app's notifications. */
private fun systemSettings(packageName: String) =
  Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
