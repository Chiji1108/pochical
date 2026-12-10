package app.pochical.groups

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.Headline
import app.pochical.LocalAccount
import app.pochical.LocalNotifyingUnread
import app.pochical.LocalThemeColors
import app.pochical.PageScaffold
import app.pochical.R
import app.pochical.RootPage
import app.pochical.SectionHeader
import app.pochical.Tip
import app.pochical.UnreadBadge
import app.pochical.calendar.holidayCountry
import app.pochical.calendar.holidayName
import app.pochical.calendar.rememberToday
import app.pochical.chat.ChatList
import app.pochical.chat.rememberChatList
import app.pochical.notifications.rememberChatNotifications
import app.pochical.rememberRead
import app.pochical.design.Metrics
import app.pochical.design.Radius
import app.pochical.kit.AccountState
import app.pochical.kit.GroupMember
import app.pochical.kit.KeptCalendar
import app.pochical.kit.memberRows
import app.pochical.kit.GroupMemberRow
import app.pochical.kit.GroupRow
import app.pochical.kit.OwnCalendar
import app.pochical.kit.OwnDay
import app.pochical.kit.PatternRow
import app.pochical.kit.PhotoShelf
import app.pochical.kit.isWeekend
import app.pochical.kit.readyCopies
import app.pochical.kit.weekday
import java.time.LocalDate

/** What the グループ tab's buttons open. */
class GroupsActions(
  /** グループを作る. */
  val onNew: () -> Unit,
  /** QRコードで参加. */
  val onScan: () -> Unit,
  /** みんなのシフト of a group, on a day when one is given. */
  val onShifts: (String, LocalDate?) -> Unit,
  /** One of a group's chats, by its thread. */
  val onChat: (String, String) -> Unit = { _, _ -> },
  /** The group's own buttons in the bar, over its page; none for a group not shown. */
  val groupActions: @Composable (GroupRow) -> Unit = {},
)

/**
 * The グループ tab (/design's DesignGroup): with no group yet, what groups are for and a way to
 * start one; else the groups down the side, as /design's rail, and the one open beside them, its
 * socket held while it shows (spec/sync-protocol.md, Sockets).
 */
@Composable
fun GroupsScreen(openId: String?, onOpen: (String) -> Unit, actions: GroupsActions) {
  val values = LocalValues.current
  val list = rememberRead(values) { values.groups() } ?: return
  val open = openGroup(openId, list)
  if (open == null) {
    NoGroups(actions)
    return
  }
  HoldSocket(open.id)
  Row(Modifier.fillMaxSize()) {
    GroupRail(list, open.id, onOpen, actions)
    // Each group's page its own, so one never shows another's days or chats while its own are read.
    key(open.id) { GroupHub(open, actions) }
  }
}

/** The group open in グループ: the one picked, the first until one is or once the one picked is gone. */
fun openGroup(openId: String?, groups: List<GroupRow>): GroupRow? = groups.firstOrNull { it.id == openId } ?: groups.firstOrNull()

/** Holds the group's socket while this shows, so what the group sends reaches it at once. */
@Composable
fun HoldSocket(groupId: String) {
  val account = LocalAccount.current
  DisposableEffect(account, groupId) {
    val hold = account.hold(groupId)
    onDispose { hold.release() }
  }
}

/**
 * No group yet (/design's NoGroups): a sample of 一覧, the table a group is mostly read in, filling the
 * page and fading out under what sharing shifts is for and the buttons, グループを作る and QRコードで
 * 参加, at the foot. Text too large to leave the sample room scrolls the words alone. A page as any
 * other, kept to its width with its buttons: the sample is a picture of a phone's table, not one to
 * read, so it has nothing more to show wider.
 */
@Composable
internal fun NoGroups(actions: GroupsActions) = PageScaffold { padding ->
  Column(Modifier.fillMaxSize().padding(padding).padding(horizontal = 20.dp)) {
    SampleDays(Modifier.weight(1f).fillMaxWidth())
    Column(
      Modifier.verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      Headline(stringResource(R.string.groups_none_title), textAlign = TextAlign.Center)
      Text(
        stringResource(R.string.groups_none_body),
        Modifier.padding(bottom = 12.dp),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.bodyMedium,
        textAlign = TextAlign.Center,
      )
      Button(onClick = actions.onNew, shapes = ButtonDefaults.shapes(), modifier = Modifier.fillMaxWidth().heightIn(min = Metrics.control)) {
        Icon(painterResource(R.drawable.ic_add), contentDescription = null)
        Text(stringResource(R.string.new_group), Modifier.padding(start = 8.dp))
      }
      OutlinedButton(onClick = actions.onScan, shapes = ButtonDefaults.shapes(), modifier = Modifier.fillMaxWidth().heightIn(min = Metrics.control)) {
        Icon(painterResource(R.drawable.ic_qr_code_scanner), contentDescription = null)
        Text(stringResource(R.string.scan), Modifier.padding(start = 8.dp))
      }
    }
  }
}

/**
 * The sample's 一覧 from today, as much of it as there is room for (only those rows drawn), its lower
 * part fading into the ground; a picture only, nothing in it to press, reach or read out.
 */
@Composable
private fun SampleDays(modifier: Modifier) {
  val today = rememberToday()
  val country = holidayCountry()
  val days = remember(today) { (0L until SAMPLE_DAYS).map { today.plusDays(it) } }
  val members = remember(days, country) { sampleMembers(days, country) }
  val group = remember(members, days) { groupDays(members, days.first(), days.last()) }
  Column(
    modifier
      .clipToBounds()
      .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
      .drawWithContent {
        drawContent()
        drawRect(Brush.verticalGradient(0.35f to Color.Black, 0.92f to Color.Transparent), blendMode = BlendMode.DstIn)
      }
      .clearAndSetSemantics {}
  ) {
    val rows = members.rows
    val columns = rememberMemberColumns(rows)
    GroupDayHeader(rows, SAMPLE_GROUP, meId = null, sideways = null, onFace = null)
    LazyColumn(userScrollEnabled = false) {
      items(days) { day ->
        DayRow(
          day,
          columns,
          rows.map { group.shift(it, day) },
          rows.map { group.blank(it, day) },
          together = day in group.together.days,
          picked = false,
          today = today,
          country = country,
          sideways = null,
          onPick = null,
        )
      }
    }
  }
}

/**
 * The sample's people, as /design's and iOS's: a partner at the office, home on Wednesdays; a mother
 * part-time on Mondays, Wednesdays and Fridays, both off on weekends and holidays; a nurse whose
 * week, the same every week, has Saturday off too, so everyone is off one day.
 */
private fun sampleMembers(days: List<LocalDate>, country: String): List<GroupMember> {
  val off = samplePattern("off", "休み", "🌿", "leaf", 0, off = true)
  val office = samplePattern("office", "出勤", "💼", "briefcase", 9)
  val home = samplePattern("home", "在宅", "🏠", "house", 10)
  val part = samplePattern("part", "パート", "🛒", "shoppingBag", 2)
  // Sunday on: 明け, 休み, 日勤, 日勤, 夜勤, 明け, 休み.
  val nurseWeek = listOf("after", "off", "day", "day", "night", "after", "off")
  val rests = { day: LocalDate -> day.isWeekend || day.holidayName(country) != null }
  fun member(id: String, name: String, face: Int, patterns: List<PatternRow>, shift: (LocalDate) -> String) =
    GroupMember(
      userId = id,
      name = name,
      photoId = "$SAMPLE_PHOTO$face",
      markStyle = "",
      markFill = true,
      calendars = memberRows(listOf(KeptCalendar.original)) { OwnCalendar(patterns, days.associateWith { OwnDay(shift = shift(it)) }, emptyList()) },
    )
  return listOf(
    member("yuki", "ゆうき", 1005, listOf(office, home, off)) {
      if (rests(it)) off.id else if (it.weekday == 3) home.id else office.id
    },
    member("mother", "お母さん", 429, listOf(part, off)) {
      if (it.weekday in listOf(1, 3, 5) && it.holidayName(country) == null) part.id else off.id
    },
    member("misaki", "みさき", 823, readyCopies(listOf("day", "night", "after", "off"))) { nurseWeek[it.weekday] },
  )
}

private fun samplePattern(id: String, name: String, emoji: String, icon: String, color: Int, off: Boolean = false) =
  PatternRow(id, name, emoji, name.take(1), icon, color, start = null, end = null, countsAsOff = off, nextDay = null, archived = false)

/** The sample's days, from today: a month, more than even a tall screen shows, so it always runs on into its fade. */
private const val SAMPLE_DAYS = 31L

/** The sample's made-up group, whose photos are none of the device's. */
private const val SAMPLE_GROUP = "sample"

/**
 * The groups down the start edge, as the messaging apps' server rails (/design's GroupRail): a mark
 * each, the open one ringed and flagged at the edge, then the ways to start or join one. A band
 * against the edge, as long as what it holds and rounded at its other two corners, in the middle of
 * the height from the bar's top to the foot of what the tabs leave it: the docked navigation bar,
 * or, while the tabs are a rail, the screen's foot over the system's gesture bar. However many the
 * groups, it keeps [RAIL_INSET] from both ends of that height, so its top stops level with the
 * hub's first section; groups that outgrow it scroll within it, fading out over its padding at both
 * ends (spec/shift-patterns.md).
 */
@Composable
private fun GroupRail(groups: List<GroupRow>, openId: String, onOpen: (String) -> Unit, actions: GroupsActions) {
  val colors = LocalThemeColors.current
  Box(
    Modifier.fillMaxHeight()
      .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Vertical))
      .padding(vertical = RAIL_INSET),
    contentAlignment = Alignment.CenterStart,
  ) {
    Column(
      Modifier.clip(RAIL_SHAPE)
        .background(colors.fillQuaternary)
        .fadingEnds(RAIL_PADDING)
        .verticalScroll(rememberScrollState())
        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Start))
        .width(RAIL_WIDTH)
        .padding(vertical = RAIL_PADDING),
      verticalArrangement = Arrangement.spacedBy(12.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      // The groups are the rail's tabs, one of them open; the ways to start or join one follow apart.
      Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // Each group's chats' unread lines that notify, as the グループ tab adds them up.
        val unread = LocalNotifyingUnread.current
        for (group in groups) key(group.id) {
          val count = unread[group.id] ?: 0
          val label = if (count > 0) stringResource(R.string.group_unread_label, group.name, count) else group.name
          RailTab(group, group.id == openId, label, count) { if (group.id != openId) onOpen(group.id) }
        }
      }
      Box(Modifier.size(28.dp, 2.dp).background(colors.borderDefault, CircleShape))
      RailAction(R.drawable.ic_add, stringResource(R.string.new_group), actions.onNew)
      RailAction(R.drawable.ic_qr_code_scanner, stringResource(R.string.scan), actions.onScan)
    }
  }
}

/** The content drawn here fading out over [length] at its top and its foot, the ground under it left as it is. */
private fun Modifier.fadingEnds(length: Dp) =
  graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen).drawWithContent {
    drawContent()
    val fade = (length.toPx() / size.height).coerceAtMost(0.5f)
    drawRect(
      Brush.verticalGradient(0f to Color.Transparent, fade to Color.Black, 1f - fade to Color.Black, 1f to Color.Transparent),
      blendMode = BlendMode.DstIn,
    )
  }

/**
 * A group's tab on the rail, its whole row pressed: its mark on the card's ground, flagged at the
 * edge while open, its unread count on its corner. The open one's mark is on the accent's tint, its
 * corners drawn in and ringed in the accent inside its edge, a thin gap of the card's ground keeping
 * the ring clear of a photo's own colors. Opening morphs it there on the motion scheme's spring, as
 * Material 3 Expressive's shapes morph and as iOS animates the corner and ring; the press's ripple
 * is the mark's own shape.
 */
@Composable
private fun RailTab(group: GroupRow, isOpen: Boolean, label: String, count: Int, onClick: () -> Unit) {
  val colors = LocalThemeColors.current
  val press = remember { MutableInteractionSource() }
  // How far open, 0 to 1: the flag, the corners and the ring all follow it.
  val open by animateFloatAsState(if (isOpen) 1f else 0f, MaterialTheme.motionScheme.fastSpatialSpec(), label = "open")
  val shown = open.coerceIn(0f, 1f)
  val shape = RoundedCornerShape(lerp(Radius.lg, Radius.md, shown))
  Box(
    Modifier.fillMaxWidth()
      .height(48.dp)
      .selectable(isOpen, interactionSource = press, indication = null, role = Role.Tab, onClick = onClick)
      .semantics { contentDescription = label },
    contentAlignment = Alignment.Center,
  ) {
    Box(
      Modifier.align(Alignment.CenterStart)
        .size(4.dp, 32.dp * open.coerceAtLeast(0f))
        .background(colors.accentDefault, RoundedCornerShape(topEnd = Radius.xs, bottomEnd = Radius.xs))
    )
    // The outer border is drawn last, so the accent's ring lies over the gap's outer half.
    val ring =
      if (shown > 0f) Modifier.border(2.dp, colors.accentDefault.copy(alpha = shown), shape).border(4.dp, colors.backgroundCard.copy(alpha = shown), shape)
      else Modifier
    GroupMarkView(
      group.mark,
      44.dp,
      Modifier.clip(shape).indication(press, ripple()).background(lerp(colors.backgroundCard, colors.accentContainer, shown), shape).then(ring),
      shelf = PhotoShelf.Group(group.id),
    )
    if (count > 0) {
      // Ringed in the rail's ground, so it stands clear of the mark.
      UnreadBadge(count, Modifier.align(Alignment.BottomEnd).padding(end = 3.dp).background(colors.fillQuaternary, CircleShape).padding(2.dp))
    }
  }
}

/** One of the rail's ways to start or join a group: its symbol in the accent on the card's ground. */
@Composable
private fun RailAction(icon: Int, label: String, onClick: () -> Unit) {
  val colors = LocalThemeColors.current
  Tip(label) {
    FilledIconButton(
      onClick = onClick,
      colors = IconButtonDefaults.filledIconButtonColors(containerColor = colors.backgroundCard, contentColor = colors.accentDefault),
    ) {
      Icon(painterResource(icon), label)
    }
  }
}

/**
 * The open group: its mark and name over its page, its buttons in the bar, and everyone's next days
 * and the chats under them, shown together once the device has read them, never one before the
 * other nor a chat as having no lines before its lines are read.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GroupHub(group: GroupRow, actions: GroupsActions) {
  val today = rememberToday()
  val members = rememberGroupMembers(group.id, today, today.plusDays(NEXT_TOGETHER_DAYS - 1))
  val me = rememberMeId()
  val chats = me?.let { rememberChatList(group.id, it) }
  val notifications = rememberChatNotifications()
  val bar = TopAppBarDefaults.pinnedScrollBehavior()
  PageScaffold(
    modifier = Modifier.nestedScroll(bar.nestedScrollConnection),
    topBar = {
      TopAppBar(
        scrollBehavior = bar,
        title = {
          Row(verticalAlignment = Alignment.CenterVertically) {
            GroupMarkBadge(
              group.mark,
              Modifier.padding(end = 8.dp),
              size = 26.dp,
              shelf = PhotoShelf.Group(group.id),
              ground = LocalThemeColors.current.fillQuaternary,
            )
            Text(group.name, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold)
          }
        },
        actions = { actions.groupActions(group) },
      )
    }
  ) { padding ->
    // Nothing under the bar until read, the list then laid out whole, so a scroll it kept starts where it was.
    if (members == null || (me != null && chats == null)) return@PageScaffold
    LazyColumn(contentPadding = padding) {
      item {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Box(Modifier.weight(1f)) { SectionHeader(stringResource(R.string.group_shifts_heading)) }
          // With no calendar shown, the month's page would say only what the card does.
          if (members.rows.isNotEmpty()) {
            TextButton(onClick = { actions.onShifts(group.id, null) }, Modifier.padding(end = 8.dp)) {
              Text(stringResource(R.string.group_shifts_month))
              Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, Modifier.size(18.dp))
            }
          }
        }
      }
      item { MemberWeek(members, group.id, today, onOpen = { actions.onShifts(group.id, it) }, Modifier.padding(horizontal = 16.dp)) }
      if (chats != null) item { ChatList(group.id, group.name, chats, notifications, onOpen = { actions.onChat(group.id, it) }) }
      item { Spacer(Modifier.height(24.dp)) }
    }
  }
}

/** The id of the user the device is signed in as, null while it is not. */
@Composable
fun rememberMeId(): String? {
  val state by LocalAccount.current.state.collectAsStateWithLifecycle()
  return state.userId
}

/** The open group's buttons in the bar over its page: メンバーを招待 and グループの設定. */
@Composable
fun GroupButtons(groupId: String, open: (RootPage) -> Unit) {
  val invite = stringResource(R.string.invite)
  val settings = stringResource(R.string.group_settings)
  Tip(invite) { IconButton(onClick = { open(RootPage.GroupInvite(groupId)) }) { Icon(painterResource(R.drawable.ic_person_add), invite) } }
  Tip(settings) { IconButton(onClick = { open(RootPage.GroupSettings(groupId)) }) { Icon(painterResource(R.drawable.ic_tune), settings) } }
}

/** The rail's width, which the page beside it starts after. */
private val RAIL_WIDTH = 60.dp

/** The room inside the rail's band over its first mark and under its last, which its content fades out over as it scrolls. */
private val RAIL_PADDING = 12.dp

/** The rail's band: square against the screen's edge, rounded at its other two corners. */
private val RAIL_SHAPE = RoundedCornerShape(topEnd = Radius.xl, bottomEnd = Radius.xl)

/**
 * How far the rail keeps from both ends of its height: as far as the hub's first section is from
 * the bar's top, the section starting right under the bar.
 */
private val RAIL_INSET = TopAppBarDefaults.TopAppBarExpandedHeight
