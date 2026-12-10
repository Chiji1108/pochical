package app.pochical.chat

import android.content.res.Resources
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.LocalAccount
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.PageScaffold
import app.pochical.R
import app.pochical.ShiftMark
import app.pochical.Tip
import app.pochical.calendar.fullText
import app.pochical.calendar.slashText
import app.pochical.calendar.weekdayName
import app.pochical.design.Radius
import app.pochical.groups.HoldSocket
import app.pochical.groups.LocalValues
import app.pochical.groups.MemberAvatar
import app.pochical.groups.drawing
import app.pochical.groups.rememberMeId
import app.pochical.kit.ChatSocket
import app.pochical.kit.ChatLine
import app.pochical.kit.GroupMemberRow
import app.pochical.kit.LineContent
import app.pochical.kit.ShiftsOwner
import app.pochical.kit.folds
import app.pochical.kit.PhotoShelf
import app.pochical.kit.ShiftChangesPaging
import app.pochical.kit.ShiftChangeSaid
import app.pochical.kit.ownerOf
import app.pochical.kit.shiftChangeSaid
import app.pochical.kit.weekday
import app.pochical.rememberRead
import app.pochical.v1.ShiftChangeDay
import kotlinx.coroutines.flow.onSubscription
import java.time.LocalDate
import java.time.ZoneId

// A member's shifts changed, their line in 全体チャット (spec/chat.md, Shifts changed; /design's
// ShiftChangeCard and シフトの変更): its words, its card in the chat, and 全体チャット's ⋯ list of them.

/**
 * What the line did, without who: シフトを変更しました, or 9月・10月のシフトを入力しました; of a calendar of
 * its own name, 「推し活」を変更しました, or 「推し活」に9月・10月分を入力しました; by an editor of someone
 * else's, あやさんのシフトを変更しました, or あやさんの9月のシフトを入力しました.
 */
fun shiftChangeWhat(resources: Resources, said: ShiftChangeSaid): String {
  val named = said.calendar.isNotEmpty()
  val owner = said.owner?.let { ownerWords(resources, it) }
  return when (said) {
    is ShiftChangeSaid.Filled ->
      when {
        named -> resources.getString(R.string.shifts_filled_in, said.calendar, said.months)
        owner != null -> resources.getString(R.string.shifts_filled_of, owner, said.months)
        else -> resources.getString(R.string.shifts_filled, said.months)
      }
    is ShiftChangeSaid.Changed ->
      when {
        named -> resources.getString(R.string.shifts_changed_in, said.calendar)
        owner != null -> resources.getString(R.string.shifts_changed_of, owner)
        else -> resources.getString(R.string.shifts_changed)
      }
  }
}

/** あやさん, or あなた for the reader's own. */
private fun ownerWords(resources: Resources, owner: ShiftsOwner): String =
  if (owner.mine) resources.getString(R.string.shifts_owner_me) else resources.getString(R.string.shifts_owner, owner.name)

/** What the line says to the user, whose shifts an editor changed by the name the group shows ([nameOf]). */
@Composable
fun rememberSaid(content: LineContent.Shifts, nameOf: (String) -> String): ShiftChangeSaid {
  val owner = content.change.ownerId.takeIf { it.isNotEmpty() }?.let { ShiftsOwner(nameOf(it), mine = it == rememberMeId()) }
  return remember(content, owner) { shiftChangeSaid(content.change, owner) }
}

/**
 * A line for each day it names, as the card names them (9月26日(土) 出勤→休み, 未入力 for a day
 * emptied), then ほか{n}日; none for days only filled.
 */
fun shiftChangeDayLines(resources: Resources, said: ShiftChangeSaid): List<String> {
  val changed = said as? ShiftChangeSaid.Changed ?: return emptyList()
  val unentered = resources.getString(R.string.day_unentered)
  return changed.named.mapNotNull { day ->
    val date = runCatching { LocalDate.parse(day.date) }.getOrNull() ?: return@mapNotNull null
    resources.getString(R.string.shifts_day_line, date.fullText, day.before.name, day.after.name.takeIf { day.hasAfter() } ?: unentered)
  } + listOfNotNull(changed.rest.takeIf { it > 0 }?.let { resources.getString(R.string.chat_days_rest, it) })
}

/** The line as the chat list and a quote say it: 🗓️ and what it did. */
@Composable
fun shiftChangeSummary(content: LineContent.Shifts, nameOf: (String) -> String): String =
  stringResource(R.string.shifts_summary, shiftChangeWhat(LocalResources.current, rememberSaid(content, nameOf)))

/** A line of shifts changed: シフト表で見る, which the link under the card offers too, opening the month of whose shifts they are. */
data class ShiftsPart(val shifts: LineContent.Shifts) : LinePart {
  @Composable
  override fun actions(line: PartLine): List<CustomAccessibilityAction> {
    val label = stringResource(R.string.chat_see_shifts)
    val writer = line.writerId ?: line.handlers.me ?: return emptyList()
    return listOf(CustomAccessibilityAction(label) { line.handlers.openShiftChanges(shifts.change.ownerOf(writer), shifts); true })
  }
}

/**
 * The card a line of shifts changed is drawn as (/design's ShiftChangeCard): what its writer did,
 * then a row for each day it names, its date and weekday as the shared days' card has them, the
 * shift before in the tertiary color, →, and the shift after with its mark as the line keeps it,
 * in the writer's shape; ほか{n}日 under them, or {n}日分 under days only filled.
 */
@Composable
fun ShiftChangeCard(shifts: LineContent.Shifts, writer: GroupMemberRow?, nameOf: (String) -> String, modifier: Modifier = Modifier) = CardScale {
  val colors = LocalThemeColors.current
  val resources = LocalResources.current
  val look = LocalDeviceSettings.current.device.look.let { if (writer != null) it.drawing(writer.markStyle, writer.markFill) else it }
  val said = rememberSaid(shifts, nameOf)
  val unentered = stringResource(R.string.day_unentered)
  val shape = RoundedCornerShape(Radius.lg)
  Column(
    modifier.background(MaterialTheme.colorScheme.surfaceContainerLow, shape).border(1.dp, colors.borderDefault, shape).widthIn(min = 160.dp).padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Text(shiftChangeWhat(resources, said), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = colors.textPrimary)
    when (said) {
      is ShiftChangeSaid.Changed -> {
        for (day in said.named) ChangedDay(day, look, unentered)
        if (said.rest > 0) Text(stringResource(R.string.chat_days_rest, said.rest), style = MaterialTheme.typography.labelSmall, color = colors.textTertiary)
      }
      is ShiftChangeSaid.Filled -> Text(stringResource(R.string.shifts_filled_days, said.days), style = MaterialTheme.typography.labelSmall, color = colors.textTertiary)
    }
  }
}

/** One day of the card: 9/26 土, 出勤 →, and the mark and name of the shift after. */
@Composable
private fun ChangedDay(day: ShiftChangeDay, look: app.pochical.kit.Look, unentered: String) {
  val colors = LocalThemeColors.current
  val english = LocalDeviceSettings.current.device.heading.english
  val date = runCatching { LocalDate.parse(day.date) }.getOrNull() ?: return
  val tone = dayTone(date)
  Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
    Row(Modifier.widthIn(min = 56.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
      Text(date.slashText, Modifier.alignByBaseline(), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = tone, maxLines = 1)
      Text(weekdayName(date.weekday, english), Modifier.alignByBaseline(), fontSize = 10.sp, color = tone, maxLines = 1)
    }
    Text("${day.before.name} →", fontSize = 13.sp, color = colors.textTertiary, maxLines = 1)
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
      if (day.hasAfter()) {
        val after = day.after
        ShiftMark(after.icon, after.emoji, after.symbol, after.color, 15.cardDp, look = look)
      }
      Text(day.after.name.takeIf { day.hasAfter() } ?: unentered, fontSize = 13.sp, color = colors.textPrimary, maxLines = 1)
    }
  }
}

/**
 * シフトの変更, from 全体チャット's ⋯ (spec/chat.md, Shifts changed), as 写真 lists the chat's photos:
 * the chat's lines of shifts changed alone, the latest first, under the day they were written as
 * the chat parts its days, each a row as the chats are listed; chips over them, すべて and each
 * member who has one, pick them down to one. A row opens the chat on its line ([onOpen]).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShiftChangesPage(groupId: String, onBack: () -> Unit, onOpen: (seq: Long) -> Unit) {
  val colors = LocalThemeColors.current
  val values = LocalValues.current
  val chats = LocalChats.current
  val members by remember(values, groupId) { values.members(groupId) }.collectAsStateWithLifecycle(emptyList())
  val held = rememberRead(chats, groupId) { chats.shiftChanges(groupId) }
  // Whom the user has blocked: their lines are left out, as the chat folds them and 写真 leaves out their photos.
  val blocked by remember(values) { values.blocks() }.collectAsStateWithLifecycle(emptyList())
  val lines = remember(held, blocked) { held?.let { all -> blocked.map { it.userId }.toSet().let { ids -> all.filterNot { it.folds(ids) } } } }
  val deleted = stringResource(R.string.deleted_account)
  val writers = remember(members) { members.associateBy { it.userId } }
  val nameOf = { id: String -> writers[id]?.shownName(deleted) ?: deleted }
  var pickedId by rememberSaveable { mutableStateOf<String?>(null) }
  // Each member who has one, in the order they joined.
  val havingOne = remember(lines, members) { members.filter { member -> lines.orEmpty().any { it.authorId == member.userId } } }
  val shown = lines.orEmpty().filter { pickedId == null || it.authorId == pickedId }
  val zone = remember { ZoneId.systemDefault() }
  // The group's pages of them into the device's lines, the latest as it opens (ShiftChangesPaging).
  HoldSocket(groupId)
  val account = LocalAccount.current
  val socket by remember(account, groupId) { account.chatSocket(groupId) }.collectAsStateWithLifecycle(null)
  val paging = remember(groupId) { ShiftChangesPaging() }
  var atStart by remember(groupId) { mutableStateOf(false) }
  var endInSight by remember(groupId) { mutableStateOf(false) }
  LaunchedEffect(socket) {
    val socket = socket ?: return@LaunchedEffect
    // A page asked for before it was listened to is asked again.
    socket.shiftPages.onSubscription { paging.dropped(); paging.askOn(socket) }.collect { page ->
      paging.take(page)
      atStart = paging.atStart
      paging.askOn(socket)
    }
  }
  LaunchedEffect(socket) {
    val socket = socket ?: return@LaunchedEffect
    // Each time the socket opens: the page asked may have gone with the socket before it.
    socket.openings.collect {
      paging.dropped()
      paging.askOn(socket)
    }
  }
  LaunchedEffect(socket, endInSight) {
    paging.inSight = endInSight
    socket?.let { paging.askOn(it) }
  }
  PageScaffold(
    topBar = {
      TopAppBar(
        title = { Text(stringResource(R.string.shifts_list_title)) },
        navigationIcon = {
          val back = stringResource(R.string.back)
          Tip(back) { IconButton(onClick = onBack) { Icon(painterResource(R.drawable.ic_back), back) } }
        },
      )
    },
  ) { padding ->
    if (lines == null) return@PageScaffold
    if (lines.isEmpty() && atStart) {
      Column(Modifier.fillMaxSize().padding(padding), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(painterResource(R.drawable.ic_event), contentDescription = null, Modifier.size(48.dp), tint = colors.textTertiary)
        Text(stringResource(R.string.shifts_list_none), Modifier.padding(top = 12.dp), style = MaterialTheme.typography.titleMedium, color = colors.textSecondary)
      }
      return@PageScaffold
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = padding) {
      if (lines.isNotEmpty()) item(key = "chips") {
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          item { FilterChip(selected = pickedId == null, onClick = { pickedId = null }, label = { Text(stringResource(R.string.shifts_list_all)) }) }
          items(havingOne, key = { it.userId }) { member ->
            FilterChip(
              selected = pickedId == member.userId,
              onClick = { pickedId = member.userId },
              label = { Text(member.shownName(deleted), maxLines = 1) },
              leadingIcon = { MemberAvatar(member.shownName(deleted), member.photoId, PhotoShelf.Group(groupId), 24.dp) },
            )
          }
        }
      }
      // Under the day each was written, as the chat parts its days.
      for ((day, written) in shown.groupBy { dayOf(it.sentAtMs, zone) }) {
        item(key = "day-$day") {
          Text(
            dayWords(day),
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp).semantics { heading() },
            style = MaterialTheme.typography.labelLarge,
            color = colors.textSecondary,
          )
        }
        items(written, key = { it.seq }) { line -> ShiftChangeRow(line, writers[line.authorId], nameOf, groupId, deleted) { onOpen(line.seq) } }
      }
      if (!atStart) item(key = "end") { Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { ListEnd { endInSight = it } } }
    }
  }
}

/** The page the list wants now, asked once until it comes. */
private fun ShiftChangesPaging.askOn(socket: ChatSocket) {
  val before = ask() ?: return
  if (!socket.requestShifts(before)) unasked(before)
}

/** The list's end, while the group has more: Material's spinner, telling [inSight] while it is drawn. */
@Composable
private fun ListEnd(inSight: (Boolean) -> Unit) {
  DisposableEffect(Unit) {
    inSight(true)
    onDispose { inSight(false) }
  }
  CircularProgressIndicator()
}

/**
 * A line of shifts changed as シフトの変更 lists it: the writer's face and name, its time on the right, and
 * under them the days it changed, a calendar of its own name (「推し活」) or of someone else
 * (あやさんのシフト) said over them, or what was entered.
 */
@Composable
private fun ShiftChangeRow(line: ChatLine, writer: GroupMemberRow?, nameOf: (String) -> String, groupId: String, deleted: String, onOpen: () -> Unit) {
  val colors = LocalThemeColors.current
  val resources = LocalResources.current
  val shifts = line.content as? LineContent.Shifts ?: return
  val said = rememberSaid(shifts, nameOf)
  val name = writer?.shownName(deleted) ?: deleted
  val time = clock(line.sentAtMs)
  val days = shiftChangeDayLines(resources, said)
  val calendar =
    if (said.calendar.isNotEmpty()) stringResource(R.string.shifts_calendar, said.calendar)
    else said.owner?.let { stringResource(R.string.shifts_of, ownerWords(resources, it)) }
  val told = if (days.isEmpty()) listOf(shiftChangeWhat(resources, said)) else listOfNotNull(calendar) + days
  val spoken = (listOf(name, time) + told).joinToString("、")
  Row(
    Modifier.fillMaxWidth()
      .clickable(role = Role.Button, onClick = onOpen)
      .clearAndSetSemantics {
        contentDescription = spoken
        role = Role.Button
        onClick { onOpen(); true }
      }
      .padding(horizontal = 16.dp, vertical = 10.dp),
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Face(line.authorId, name, writer?.photoId.orEmpty(), PhotoShelf.place(groupId), 40.dp)
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(time, style = MaterialTheme.typography.labelMedium, color = colors.textTertiary)
      }
      for (line in told) Text(line, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
  }
}
