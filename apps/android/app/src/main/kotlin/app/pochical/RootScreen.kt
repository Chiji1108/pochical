package app.pochical

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.foundation.background
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteItem
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffold
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffoldValue
import androidx.compose.material3.adaptive.navigationsuite.rememberNavigationSuiteScaffoldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.retain.retainRetainedValuesStoreRegistry
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.groups.CalendarEditorsPage
import app.pochical.groups.HoldSocket
import app.pochical.kit.CalendarId
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.onSubscription
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.ui.NavDisplay
import app.pochical.calendar.CalendarScreen
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.ShiftChoicePage
import app.pochical.chat.ChatPage
import app.pochical.chat.ChatPhotosPage
import app.pochical.chat.ShiftChangesPage
import app.pochical.design.Chat
import app.pochical.groups.GroupButtons
import app.pochical.groups.GroupEditPage
import app.pochical.groups.GroupEndPage
import app.pochical.groups.GroupProfilePage
import app.pochical.groups.GroupCalendarPage
import app.pochical.groups.GroupSettingsPage
import app.pochical.groups.GroupShiftsPage
import app.pochical.groups.GroupsActions
import app.pochical.groups.GroupsScreen
import app.pochical.groups.InvitePage
import app.pochical.groups.JoinScreen
import app.pochical.groups.LocalValues
import app.pochical.groups.NewGroupPage
import app.pochical.groups.RowChanged
import app.pochical.groups.ScanScreen
import app.pochical.kit.AppLink
import app.pochical.kit.GROUP_THREAD
import app.pochical.notifications.ChatNotificationsPage
import app.pochical.patterns.AddPatternPage
import app.pochical.patterns.PatternEditor
import app.pochical.patterns.PatternsPage
import app.pochical.people.CoworkerEditorPage
import app.pochical.people.CoworkersPage
import app.pochical.people.ProfilePage
import app.pochical.reminders.ReminderEditorPage
import app.pochical.reminders.RemindersPage
import app.pochical.repeat.JobChangePage
import app.pochical.repeat.RepeatEditor
import app.pochical.repeat.RepeatPage
import app.pochical.repeat.RepeatPeriodPage
import app.pochical.repeat.StopRepeatPage
import java.time.LocalDate

/**
 * The tabs, under the pages `navigator` has over them: a page slides in from
 * the end over the screen under it, and a predictive back is Android's own.
 * On a wide window グループ's and 設定's pages open beside the tabs instead (TabPanes).
 */
@Composable
fun RootScreen(navigator: RootNavigator) {
  val links = LocalOpenedLinks.current
  val values = LocalValues.current
  val ownDays = LocalOwnDays.current
  val groups by remember(values) { values.groups() }.collectAsStateWithLifecycle(null)
  // What a link opens: an invitation over whatever shows; a day in the calendar, in the one the
  // link names while it is kept; today or the next day off as the days are now, in the calendar
  // the launcher's shortcuts read (spec/shortcuts.md); a group, at a day in its table, or once the person has left it,
  // グループ on the first of their groups; a chat's notification, the chat over its group in
  // グループ once the device holds the group, or Pochical's people's over 設定.
  LaunchedEffect(links.pending, groups) {
    when (val link = links.pending) {
      is AppLink.Invite -> navigator.openOnce(RootPage.Join(link.code))
      is AppLink.Day -> navigator.showDay(link.day, ownDays.showKept(link.calendar?.let(CalendarId::Own)).id)
      AppLink.Today -> navigator.showDay(LocalDate.now(), ownDays.showKept(ownDays.fixed().id).id)
      AppLink.NextOff -> ownDays.fixed().let { navigator.showDay(it.nextDayOff(LocalDate.now()), ownDays.showKept(it.id).id) }
      is AppLink.Group -> {
        val known = groups ?: return@LaunchedEffect
        if (link.day != null && known.any { it.id == link.groupId }) {
          navigator.showGroup(link.groupId, RootPage.GroupShifts(link.groupId, link.day.toString()))
        } else {
          navigator.showGroup(link.groupId)
        }
      }
      is AppLink.Chat ->
        if (link.groupId == Chat.supportPlace) {
          navigator.showOver(RootTab.Settings, RootPage.Chat(link.groupId, link.threadId))
        } else {
          // Once the device holds the group, which may come after the notification, as iOS waits.
          if (groups.orEmpty().none { it.id == link.groupId }) return@LaunchedEffect
          navigator.showGroup(link.groupId, RootPage.Chat(link.groupId, link.threadId))
        }
      null -> return@LaunchedEffect
    }
    links.consume()
  }
  // A group the user is out of takes its pages with it, as the sync says so, and the pages kept
  // from before this screen was made go by the groups held now, read once the leavings are heard,
  // so none between the two is missed.
  val account = LocalAccount.current
  LaunchedEffect(account, navigator) { account.left.onSubscription { navigator.restored(account.groupsHeld()) }.collect(navigator::left) }
  // A calendar gone, deleted here or on another device, takes its pages with it, the ones kept from
  // before this screen was made too, once the calendars are read.
  LaunchedEffect(ownDays, navigator) {
    ownDays.calendars.filter { it.isNotEmpty() }.collect { kept -> navigator.calendarsKept(kept.map { it.id }) }
  }
  // The groups whose members' calendars are on home keep their sockets open, as their changes come by
  // them (spec/sync-protocol.md, Editors).
  val calendars by ownDays.calendars.collectAsStateWithLifecycle()
  for (groupId in calendars.filter { it.onHome }.mapNotNull { (it.id as? CalendarId.Others)?.groupId }.distinct()) key(groupId) { HoldSocket(groupId) }
  // Edits of someone else's calendar taken back, as the person may edit it no more (spec/calendar.md, Calendars).
  val context = LocalContext.current
  val resources = LocalResources.current
  LaunchedEffect(account) {
    account.editingEnded.collect { Toast.makeText(context, resources.getString(R.string.calendar_editing_ended), Toast.LENGTH_LONG).show() }
  }
  val motion = rememberPageMotion()
  val push = remember(motion) { motion.push<RootRoute>() }
  val pop = remember(motion) { motion.pop<RootRoute>() }
  val predictivePop = remember(motion) { motion.predictivePop<RootRoute>() }
  // A screen laid out anew (the tabs alone, then beside their pages, or the other way) moves to its
  // new place as one, as Navigation 3 shares an entry between its scenes.
  SharedTransitionLayout(Modifier.background(MaterialTheme.colorScheme.background)) {
    NavDisplay(
      backStack = navigator.routes,
      onBack = navigator::back,
      sceneStrategies = listOf(rememberTabPanes(navigator.tab, navigator.routes.last())),
      entryDecorators = rememberPageDecorators(navigator.routes.mapTo(HashSet(), ::contentKey)),
      sharedTransitionScope = this,
      transitionSpec = push,
      popTransitionSpec = pop,
      predictivePopTransitionSpec = predictivePop,
    ) { route ->
      NavEntry(route, contentKey(route), paneOf(route) { navigator.tab }) {
        InPane(route) { Page(route, navigator) }
      }
    }
  }
}

/** What a route's entry is known by, to what is kept for it while it is on the stack: its saved state, what it read. */
private fun contentKey(route: RootRoute): String = route.toString()

/** What [route] shows. */
@Composable
private fun Page(route: RootRoute, navigator: RootNavigator) {
  when (route) {
    Tabs -> TabsScreen(navigator, rememberPageNavigation(navigator))
    RootPage.Account -> AccountPage(onBack = rememberPageNavigation(navigator)::back)
    RootPage.Appearance -> AppearancePage(onBack = rememberPageNavigation(navigator)::back)
    RootPage.Style -> StylePage(onBack = rememberPageNavigation(navigator)::back)
    RootPage.ChatNotifications -> ChatNotificationsPage(onBack = rememberPageNavigation(navigator)::back)
    RootPage.Reminders -> RemindersPage(rememberPageNavigation(navigator))
    is RootPage.ReminderEditor -> ReminderEditorPage(route.id, rememberPageNavigation(navigator))
    RootPage.Calendars -> CalendarsPage(rememberPageNavigation(navigator))
    RootPage.NewCalendar -> NewCalendarPage(rememberPageNavigation(navigator))
    is RootPage.NewCalendarJob -> NewCalendarJob(route.name, onClose = rememberPageNavigation(navigator)::back)
    is RootPage.CalendarOptions -> CalendarOptionsPage(route.calendarId, rememberPageNavigation(navigator))
    is RootPage.MonthPicture -> MonthPicturePage(route.calendarId, java.time.YearMonth.parse(route.month), onBack = rememberPageNavigation(navigator)::back)
    is RootPage.DeviceCalendar -> DeviceCalendarPage(route.calendarId, java.time.YearMonth.parse(route.month), rememberPageNavigation(navigator))
    is RootPage.DeviceCalendarPatterns -> DeviceCalendarPatternsPage(route.calendarId, java.time.YearMonth.parse(route.month), onBack = rememberPageNavigation(navigator)::back)
    RootPage.NewGroup -> NewGroupPage(onBack = rememberPageNavigation(navigator)::back, onMade = { navigator.showGroup(it, RootPage.GroupInvite(it)) })
    RootPage.Scan -> {
      val navigation = rememberPageNavigation(navigator)
      ScanScreen(onClose = navigation::back, onInvite = { navigation.replace(RootPage.Join(it)) })
    }
    is RootPage.Join -> JoinScreen(route.code, onClose = rememberPageNavigation(navigator)::back, onGroup = { navigator.showGroup(it) })
    is RootPage.GroupInvite -> InvitePage(route.groupId, onBack = rememberPageNavigation(navigator)::back)
    is RootPage.GroupSettings -> {
      val navigation = rememberPageNavigation(navigator)
      GroupSettingsPage(
        route.groupId,
        onBack = navigation::back,
        onEdit = { navigation.open(RootPage.GroupEdit(route.groupId)) },
        onEnd = { navigation.open(RootPage.GroupEnd(route.groupId)) },
        onProfile = { navigation.open(RootPage.GroupProfile(route.groupId)) },
        onCalendar = { navigation.open(RootPage.GroupCalendar(route.groupId, it, titledByGroup = false)) },
        onInvite = { navigation.open(RootPage.GroupInvite(route.groupId)) },
        onLeft = navigator::closePages,
        onMessage = { thread -> navigation.open(RootPage.Chat(route.groupId, thread)) },
      )
    }
    is RootPage.GroupShifts -> {
      val navigation = rememberPageNavigation(navigator)
      GroupShiftsPage(
        route.groupId,
        route.date?.let(LocalDate::parse),
        changed = route.person?.let { RowChanged(it, route.calendar, route.changed.map(LocalDate::parse).toSet()) },
        onBack = navigation::back,
        onShare = { day -> navigation.openChat(RootPage.Chat(route.groupId, GROUP_THREAD, sharing = day.toString())) },
      )
    }
    is RootPage.Chat -> {
      val navigation = rememberPageNavigation(navigator)
      ChatPage(route.groupId, route.threadId, onBack = navigation::back, open = navigation::open, sharing = route.sharing?.let(LocalDate::parse), line = route.line)
    }
    is RootPage.ChatPhotos -> ChatPhotosPage(route.groupId, route.threadId, onBack = rememberPageNavigation(navigator)::back)
    is RootPage.ShiftChanges -> {
      val navigation = rememberPageNavigation(navigator)
      // A row goes back to the chat under it, opened on its line.
      ShiftChangesPage(route.groupId, onBack = navigation::back) { seq ->
        navigation.back()
        navigation.openChat(RootPage.Chat(route.groupId, GROUP_THREAD, line = seq))
      }
    }
    is RootPage.GroupEdit -> GroupEditPage(route.groupId, onBack = rememberPageNavigation(navigator)::back)
    is RootPage.GroupEnd -> GroupEndPage(route.groupId, onBack = rememberPageNavigation(navigator)::back)
    is RootPage.GroupCalendar -> {
      val navigation = rememberPageNavigation(navigator)
      GroupCalendarPage(route.groupId, route.calendarId, route.titledByGroup, navigation::back) {
        navigation.open(RootPage.CalendarEditors(route.groupId, route.calendarId))
      }
    }
    is RootPage.CalendarEditors -> CalendarEditorsPage(route.groupId, route.calendarId, onBack = rememberPageNavigation(navigator)::back)
    is RootPage.GroupProfile -> GroupProfilePage(route.groupId, onBack = rememberPageNavigation(navigator)::back)
    is RootPage.ShiftChoice -> ShiftChoicePage(route.calendarId, LocalDate.parse(route.date), onBack = rememberPageNavigation(navigator)::back)
    is RootPage.Patterns -> PatternsPage(route.calendarId, rememberPageNavigation(navigator))
    is RootPage.AddPattern -> AddPatternPage(route.calendarId, rememberPageNavigation(navigator))
    is RootPage.PatternEditor -> PatternEditor(route.calendarId, route.id, route.isNew, rememberPageNavigation(navigator))
    is RootPage.Repeat -> RepeatPage(route.calendarId, rememberPageNavigation(navigator))
    is RootPage.RepeatPeriod -> RepeatPeriodPage(route.calendarId, route.start, rememberPageNavigation(navigator))
    is RootPage.RepeatEditor -> RepeatEditor(route.calendarId, route.mode, rememberPageNavigation(navigator))
    is RootPage.StopRepeat -> StopRepeatPage(route.calendarId, rememberPageNavigation(navigator))
    is RootPage.JobChange -> JobChangePage(route.calendarId, rememberPageNavigation(navigator))
    RootPage.Coworkers -> CoworkersPage(rememberPageNavigation(navigator))
    RootPage.Profile -> ProfilePage(rememberPageNavigation(navigator))
    is RootPage.CoworkerEditor -> CoworkerEditorPage(route.id, rememberPageNavigation(navigator))
    RootPage.Licenses -> LicensesPage(rememberPageNavigation(navigator))
    is RootPage.License -> LicensePage(route.id, onBack = rememberPageNavigation(navigator)::back)
  }
}

/**
 * The tab shown, over the tab bar, each tab keeping what it showed as another is gone to: its saved
 * state, and what it read (rememberRead), so it comes back drawn as it was.
 */
@Composable
private fun TabsScreen(navigator: RootNavigator, navigation: PageNavigation) {
  val tabStates = rememberSaveableStateHolder()
  val tabReads = retainRetainedValuesStoreRegistry()
  BackHandler(enabled = navigator.backGoesToFirstTab, onBack = navigator::back)
  // The tab bar gives way to a day's week and to ポチポチ入力's tray, as iOS's and /design's do.
  var barHidden by rememberSaveable { mutableStateOf(false) }
  val barValue = if (barHidden) NavigationSuiteScaffoldValue.Hidden else NavigationSuiteScaffoldValue.Visible
  val suite = rememberNavigationSuiteScaffoldState(barValue)
  // snapTo, as the scaffold's own spring still moves the bar, at once: show() holds it back until a
  // spring of the state's has ended, as hide() does not (#1134).
  LaunchedEffect(barValue) { suite.snapTo(barValue) }
  // Read once over the tabs, for their badges and the group rail's.
  val unread = rememberNotifyingUnread()
  val badges = tabBadges(unread)
  // Material 3 Expressive's navigation suite: its short bar on a phone, its wide rail on a larger
  // window, rather than the older bar and rail.
  NavigationSuiteScaffold(
    state = suite,
    navigationItems = {
      RootTab.entries.forEach { tab ->
        val selected = tab == navigation.tab
        NavigationSuiteItem(
          selected = selected,
          onClick = { navigation.select(tab) },
          icon = {
            Icon(painterResource(if (selected) tab.selectedIcon else tab.icon), contentDescription = null)
          },
          label = { Text(stringResource(tab.title)) },
          badge = tabBadge(badges[tab] ?: 0),
        )
      }
    },
  ) {
    CompositionLocalProvider(LocalNotifyingUnread provides unread) {
      tabStates.SaveableStateProvider(navigation.tab) {
        tabReads.LocalRetainedValuesStoreProvider(navigation.tab) { TabScreen(navigator, navigation, hidesTabBar = { barHidden = it }) }
      }
    }
  }
}

/** [navigation]'s tab. */
@Composable
private fun TabScreen(navigator: RootNavigator, navigation: PageNavigation, hidesTabBar: (Boolean) -> Unit) {
  when (navigation.tab) {
    RootTab.Calendar ->
      CalendarScreen(
        open = navigation::show,
        hidesTabBar = hidesTabBar,
        closePane = navigator::closePages,
        opening = navigator.openingDay,
        onOpening = { navigator.openingDay = null },
      )
    RootTab.Groups ->
      GroupsScreen(navigator.openGroup, navigation::pickGroup, GroupsActions(onNew = { navigation.show(RootPage.NewGroup) }, onScan = { navigation.show(RootPage.Scan) }, onShifts = { id, day -> navigation.show(RootPage.GroupShifts(id, day?.toString())) }, onChat = { id, thread -> navigation.show(RootPage.Chat(id, thread)) }) { group -> GroupButtons(group.id, navigation::show) })
    RootTab.Settings -> SettingsScreen(open = navigation::show)
  }
}
