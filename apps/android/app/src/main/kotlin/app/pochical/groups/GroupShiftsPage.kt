package app.pochical.groups

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.BottomSheetScaffold
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberBottomSheetScaffoldState
import androidx.compose.material3.rememberStandardBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.PageBar
import app.pochical.R
import app.pochical.calendar.MonthPicker
import app.pochical.calendar.holidayCountry
import app.pochical.calendar.rememberToday
import app.pochical.calendar.shortText
import app.pochical.calendar.yearMonthText
import app.pochical.chat.GroupedMenu
import app.pochical.chat.LineMenuItem
import app.pochical.design.PochicalTextStyles
import app.pochical.design.Radius
import app.pochical.kit.GroupRow
import app.pochical.kit.weekStartingOn
import java.time.LocalDate
import java.time.YearMonth
import kotlinx.coroutines.flow.dropWhile
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import app.pochical.rememberRead
import app.pochical.chat.LocalChats

/** How many months either side of this one the list holds, as /design's (monthSpan). */
private const val MONTH_SPAN = 24L

/**
 * How everyone's shifts are laid out (/design's Layout): a row a day (一覧), a block a week (週ごと), or
 * one member's month at a time (1人ずつ).
 */
enum class ShiftsLayout(@param:StringRes val title: Int) {
  Days(R.string.layout_days),
  Weeks(R.string.layout_weeks),
  Person(R.string.layout_person),
}

/** A place in the list of months, which the list goes to and names its month by. */
private sealed interface Place {
  /** The month whose name the row pinned over the list shows while this is at the top. */
  val month: YearMonth
  val key: String

  /** A month's heading. */
  data class Heading(override val month: YearMonth) : Place {
    override val key = "m$month"
  }

  /** A day's row of 一覧. */
  data class Day(val day: LocalDate) : Place {
    override val month: YearMonth = YearMonth.from(day)
    override val key = "d$day"
  }

  /** A week's block of 週ごと, which belongs to the month it ends in. */
  data class Week(val days: List<LocalDate>) : Place {
    override val month: YearMonth = YearMonth.from(days.last())
    override val key = "w${days.first()}"
  }

  fun holds(day: LocalDate) =
    when (this) {
      is Heading -> false
      is Day -> this.day == day
      is Week -> day in days
    }
}

/** The list's places for [layout]: each month's heading, then its days or the weeks that end in it. */
private fun places(layout: ShiftsLayout, thisMonth: YearMonth, weekStart: Int): List<Place> =
  (-MONTH_SPAN..MONTH_SPAN).flatMap { offset ->
    val month = thisMonth.plusMonths(offset)
    listOf(Place.Heading(month)) +
      when (layout) {
        ShiftsLayout.Days -> (1..month.lengthOfMonth()).map { Place.Day(month.atDay(it)) }
        ShiftsLayout.Weeks ->
          generateSequence(month.atDay(1).weekStartingOn(weekStart)) { it.plusDays(7) }
            .takeWhile { it <= month.atEndOfMonth() }
            // A week belongs to the month it ends in; the list's last month keeps the one its last days are in.
            .filter { YearMonth.from(it.plusDays(6)) == month || (offset == MONTH_SPAN && it <= month.atEndOfMonth()) }
            .map { start -> Place.Week((0L until 7L).map(start::plusDays)) }
            .toList()
        // 1人ずつ pages through months rather than listing them.
        ShiftsLayout.Person -> emptyList()
      }
  }

/**
 * みんなのシフト (/design's ShiftsPage with its list of months): each month under its heading with its
 * みんな休み, then its days a row each (一覧) or its weeks a block each (週ごと), two years either side
 * of today. A group of up to seven rows, one for each calendar its members show it, opens on 一覧, which
 * shows them all across; a bigger one on 週ごと, its 一覧 scrolling sideways. It opens on [opening], else today; from a member's shifts changed, on
 * 1人ずつ for [person] at the month of the first of the days [changed], each dotted in 1人ずつ and
 * 一覧 until the page is left (spec/chat.md, Shifts changed). A day pressed shows everyone's that day
 * in a sheet along the bottom, the table left live above it, each saying when their shift that day
 * last changed.
 */
@Composable
fun GroupShiftsPage(
  groupId: String,
  opening: LocalDate?,
  onBack: () -> Unit,
  onShare: (LocalDate) -> Unit,
  person: String? = null,
  changed: Set<LocalDate> = emptySet(),
) {
  GroupPage(groupId, stringResource(R.string.group_shifts), onBack) { group -> ShiftsPage(group, opening, person, changed, onBack, onShare) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ShiftsPage(group: GroupRow, opening: LocalDate?, person: String?, changed: Set<LocalDate>, onBack: () -> Unit, onShare: (LocalDate) -> Unit) {
  val colors = LocalThemeColors.current
  val today = rememberToday()
  val thisMonth = YearMonth.from(today)
  val weekStart = LocalDeviceSettings.current.device.week.start
  val country = holidayCountry()
  val meId = rememberMeId()
  val members =
    rememberGroupMembers(group.id, thisMonth.minusMonths(MONTH_SPAN).atDay(1).minusDays(6), thisMonth.plusMonths(MONTH_SPAN).atEndOfMonth().plusDays(6))
  // What the person picked, kept as the activity is made anew.
  var pickedLayout by rememberSaveable { mutableStateOf<ShiftsLayout?>(null) }
  var pickedDay by rememberSaveable { mutableStateOf<String?>(null) }
  var legendOf by rememberSaveable { mutableStateOf<String?>(null) }
  var togetherOf by rememberSaveable { mutableStateOf<String?>(null) }
  var choosingMonth by rememberSaveable { mutableStateOf(false) }
  /** The layout the list was last put in place for. */
  var placed by rememberSaveable { mutableStateOf<ShiftsLayout?>(null) }
  val picked = pickedDay?.let(LocalDate::parse)
  val shown = members ?: emptyList()
  val rows = remember(shown) { shown.rows }
  val wide = DayRowsDensity.of(rows.size) == DayRowsDensity.Scroll
  val layout = pickedLayout ?: if (person != null) ShiftsLayout.Person else if (wide) ShiftsLayout.Weeks else ShiftsLayout.Days
  // The members' shifts changed in 全体チャット, which a day's sheet says the latest of for each.
  val chats = LocalChats.current
  val shiftChanges = rememberRead(chats, group.id) { chats.shiftChanges(group.id) }.orEmpty()
  // The days a member's line names, dotted as the page shows them: those of the calendar lines are of.
  fun changedOf(row: MemberRow): Set<LocalDate> = if (row.member.userId == person && row.tellsChanges) changed else emptySet()
  // 一覧's columns: the viewer's own first in a big group, pinned beside the dates, as /design's.
  val tableRows = remember(rows, meId, wide) { if (wide) rows.sortedByDescending { it.member.userId == meId } else rows }
  val columns = rememberMemberColumns(tableRows)
  val places = remember(layout, thisMonth, weekStart) { places(layout, thisMonth, weekStart) }
  val list = rememberLazyListState()
  val scope = rememberCoroutineScope()
  fun indexOf(day: LocalDate) = places.indexOfFirst { it.holds(day) }.coerceAtLeast(0)
  fun go(day: LocalDate) = scope.launch { list.scrollToItem(indexOf(day)) }
  fun goMonth(month: YearMonth) = scope.launch { list.scrollToItem(places.indexOfFirst { it is Place.Heading && it.month == month }.coerceAtLeast(0)) }

  // Once there are rows, as they decide the layout, to the day it opens on with its sheet up;
  // in a new layout, to the picked day or today. Here, once the new layout's list is laid out, as
  // the list keeps the item it had at its top by key across the change.
  LaunchedEffect(layout, rows.isNotEmpty()) {
    if (rows.isEmpty() || placed == layout) return@LaunchedEffect
    val first = placed == null
    placed = layout
    list.scrollToItem(indexOf(if (first) opening ?: today else picked ?: today))
    if (first && opening != null) pickedDay = opening.toString()
  }

  val sheet = rememberBottomSheetScaffoldState(rememberStandardBottomSheetState(initialValue = SheetValue.Hidden, skipHiddenState = false))
  // The sheet follows the picked day. Swiped down, the day is no longer picked: once the sheet is
  // on its way up for this day, it settling anywhere else (hidden or, with no peek, part way up,
  // which looks the same) unpicks it. Kept to this day's sheet, a settle from before it started up
  // or from an earlier day's is never taken for a swipe.
  LaunchedEffect(picked) {
    val state = sheet.bottomSheetState
    if (picked == null) {
      state.hide()
      return@LaunchedEffect
    }
    // A drag that stops it on its way up cancels this, and the settle below unpicks the day.
    launch { state.expand() }
    snapshotFlow { state.targetValue to state.currentValue }
      .dropWhile { (target, _) -> target != SheetValue.Expanded }
      .first { (target, current) -> target == current && current != SheetValue.Expanded }
    pickedDay = null
  }
  BackHandler(enabled = picked != null) { pickedDay = null }
  var sheetHeight by remember { mutableIntStateOf(0) }
  // The day the sheet shows, kept while it goes down once no day is picked.
  var sheetDay by remember { mutableStateOf(picked) }
  if (picked != null) sheetDay = picked
  val monthDays = remember(members) { HashMap<YearMonth, GroupDays>() }
  fun daysOf(month: YearMonth) = monthDays.getOrPut(month) { groupDays(shown, month.atDay(1), month.atEndOfMonth()) }
  val monthInSight by remember(places) { derivedStateOf { places.getOrNull(list.firstVisibleItemIndex)?.month ?: thisMonth } }

  val bar = TopAppBarDefaults.pinnedScrollBehavior()
  BottomSheetScaffold(
    scaffoldState = sheet,
    sheetPeekHeight = 0.dp,
    sheetContent = {
      Box(Modifier.onSizeChanged { sheetHeight = it.height }) {
        sheetDay?.let { day -> DaySheetContent(day, rows, daysOf(YearMonth.from(day)), group.id, meId, shiftChanges, onShare) }
      }
    },
    topBar = {
      PageBar(group.name, onBack, bar) {
        if (rows.isNotEmpty()) {
          LayoutMenu(layout, onLayout = { pickedLayout = it }, onLegend = { legendOf = (rows.firstOrNull { it.member.userId != meId } ?: rows.first()).key })
        }
      }
    },
  ) { padding ->
    if (members == null) return@BottomSheetScaffold
    if (rows.isEmpty()) {
      NoCalendarShown(Modifier.padding(padding).fillMaxSize().padding(horizontal = 32.dp))
      return@BottomSheetScaffold
    }
    val sideways = if (wide && layout == ShiftsLayout.Days) rememberScrollState() else null
    val todayIndex = places.indexOfFirst { it.holds(today) }
    val todayInSight by remember(places, todayIndex) { derivedStateOf { list.layoutInfo.visibleItemsInfo.any { it.index == todayIndex } } }
    val bottom = with(LocalDensity.current) { if (picked != null) sheetHeight.toDp() else 0.dp }
    if (layout == ShiftsLayout.Person) {
      GroupPersonView(
        members,
        group.id,
        meId,
        today,
        country,
        picked,
        opening = person?.let { PersonOpening(it, changed.minOrNull()?.let(YearMonth::from), changed) },
        onPick = { pickedDay = if (it == picked) null else it.toString() },
        onTogether = { togetherOf = it.toString() },
        daysOf = ::daysOf,
        modifier = Modifier.nestedScroll(bar.nestedScrollConnection).padding(padding).padding(bottom = bottom),
      )
      return@BottomSheetScaffold
    }
    // The bar takes the scrolled color from the days, not from the sheet's rows.
    Column(Modifier.nestedScroll(bar.nestedScrollConnection).padding(padding).fillMaxSize()) {
      MonthRow(monthInSight, back = if (todayInSight) null else stringResource(R.string.today), onChoose = { choosingMonth = true }, onBack = { go(today) })
      when (layout) {
        ShiftsLayout.Days ->
          GroupDayHeader(tableRows, group.id, meId, sideways, onFace = { legendOf = it.key }, Modifier.padding(horizontal = 16.dp))
        ShiftsLayout.Weeks -> GroupWeekdays(Modifier.padding(horizontal = 20.dp).padding(bottom = 6.dp))
        ShiftsLayout.Person -> Unit
      }
      LazyColumn(Modifier.weight(1f), state = list, contentPadding = PaddingValues(bottom = 24.dp + bottom)) {
        items(places, key = { it.key }, contentType = { it::class }) { place ->
          when (place) {
            is Place.Heading ->
              MonthHeading(place.month, thisMonth, layout, daysOf(place.month).together.takeIf { members.shareDaysOff }) { togetherOf = place.month.toString() }
            is Place.Day -> {
              val days = daysOf(place.month)
              DayRow(
                place.day,
                columns,
                tableRows.map { days.shift(it, place.day) },
                tableRows.map { days.blank(it, place.day) },
                together = place.day in days.together.days,
                picked = place.day == picked,
                changed = tableRows.map { place.day in changedOf(it) },
                today = today,
                country = country,
                sideways = sideways,
                onPick = { pickedDay = if (it == picked) null else it.toString() },
                modifier = Modifier.padding(horizontal = 16.dp),
              )
            }
            is Place.Week ->
              GroupWeek(
                place.days,
                members,
                group.id,
                today,
                Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
                  .border(1.dp, colors.separator, RoundedCornerShape(Radius.xxl))
                  .padding(4.dp),
                month = place.month.monthValue,
                picked = picked?.takeIf { it in place.days },
                onPick = { pickedDay = if (it == picked) null else it.toString() },
                onFace = { legendOf = it.key },
              )
          }
        }
      }
    }
  }

  legendOf?.let { first -> LegendSheet(rows, group.id, first) { legendOf = null } }
  togetherOf?.let { key ->
    val month = YearMonth.parse(key)
    val days = daysOf(month).together.days
    TogetherSheet(togetherTitle(month, thisMonth), days, country, onPick = { day ->
      togetherOf = null
      pickedDay = day.toString()
      // 1人ずつ shows the month already; the list goes to the day.
      if (layout != ShiftsLayout.Person) go(day)
    }) { togetherOf = null }
  }
  if (choosingMonth) {
    MonthPicker(
      monthInSight,
      thisMonth.minusMonths(MONTH_SPAN)..thisMonth.plusMonths(MONTH_SPAN),
      onPick = { goMonth(it) },
      onDismiss = { choosingMonth = false },
    )
  }
}

/** What a month's みんな休み is called: this month's as 今月, another by its name. */
@Composable
fun togetherTitle(month: YearMonth, thisMonth: YearMonth): String =
  stringResource(R.string.together_of, if (month == thisMonth) stringResource(R.string.calendar_this_month) else month.shortText(thisMonth))

/** The month's name as a heading, rolling to the next month as it changes, up as the months go on and down as they go back. */
@Composable
private fun RollingMonth(month: YearMonth) {
  AnimatedContent(
    month,
    transitionSpec = {
      val on = if (targetState > initialState) 1 else -1
      (slideInVertically { it * on } + fadeIn()) togetherWith (slideOutVertically { -it * on } + fadeOut())
    },
    label = "month",
  ) {
    Text(it.yearMonthText, style = PochicalTextStyles.headline, color = LocalThemeColors.current.textPrimary)
  }
}

/**
 * A month's name that opens 月を選ぶ ([onChoose]), its chevron saying so (iOS's MonthTitleButton):
 * over みんなのシフト's list, one person's month and a repeating order's.
 */
@Composable
fun MonthChooser(onChoose: () -> Unit, modifier: Modifier = Modifier, title: @Composable () -> Unit) {
  val choose = stringResource(R.string.month_choose_hint)
  TextButton(onClick = onChoose, modifier.semantics { onClick(label = choose, action = null) }) {
    title()
    Icon(painterResource(R.drawable.ic_expand_more), contentDescription = null, Modifier.padding(start = 4.dp).size(18.dp), tint = LocalThemeColors.current.textTertiary)
  }
}

/**
 * The month in sight, which opens 月を選ぶ, and the way back ([back], 今日 or 今月) while what it goes
 * back to is out of sight (/design's MonthRow): over みんなのシフト's list, its name rolling to the
 * next month as the list reaches it, and over one person's month, where [title] rolls it with the
 * finger instead.
 */
@Composable
fun MonthRow(
  month: YearMonth,
  back: String?,
  onChoose: () -> Unit,
  onBack: () -> Unit,
  title: @Composable () -> Unit = { RollingMonth(month) },
) {
  Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 8.dp, end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
    MonthChooser(onChoose, Modifier.weight(1f, fill = false), title)
    Box(Modifier.weight(1f))
    // Fades in and out where it stands as what it goes back to leaves sight and comes back, keeping
    // its words as it goes and pressed no more once going.
    AnimatedContent(back, transitionSpec = { (fadeIn() togetherWith fadeOut()) using null }, label = "back") { shown ->
      if (shown != null) {
        val said = stringResource(R.string.go_back_to, shown)
        OutlinedButton(
          onClick = onBack,
          shapes = ButtonDefaults.shapes(),
          enabled = transition.targetState == EnterExitState.Visible,
          modifier = Modifier.semantics { contentDescription = said },
        ) {
          Text(shown)
        }
      }
    }
  }
}

/**
 * A month's heading, over the row of its みんな休み when it has any, else a note beside its name: none,
 * or that days not entered yet leave it open (/design's MonthDivider); nothing of it for one person.
 */
@Composable
private fun MonthHeading(month: YearMonth, thisMonth: YearMonth, layout: ShiftsLayout, together: app.pochical.kit.Together?, onOpen: () -> Unit) {
  val colors = LocalThemeColors.current
  val name = month.shortText(thisMonth)
  Column(
    Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = if (layout == ShiftsLayout.Weeks) 12.dp else 36.dp, bottom = if (layout == ShiftsLayout.Weeks) 6.dp else 12.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      Text(name, Modifier.alignByBaseline().semantics { heading() }, style = PochicalTextStyles.headline.copy(fontSize = PochicalTextStyles.headline.fontSize * 1.18f), fontWeight = FontWeight.Bold)
      if (together != null && together.days.isEmpty()) {
        Text(
          stringResource(if (together.unsure) R.string.together_unsure else R.string.together_none),
          Modifier.alignByBaseline(),
          style = PochicalTextStyles.subheadline,
          color = colors.textTertiary,
        )
      }
    }
    if (together != null && together.days.isNotEmpty()) {
      TogetherSummary(stringResource(R.string.together_day), together, onOpen)
    }
  }
}

/** The page's menu: how the table is laid out, and what the marks mean. */
@Composable
private fun LayoutMenu(layout: ShiftsLayout, onLayout: (ShiftsLayout) -> Unit, onLegend: () -> Unit) {
  var open by remember { mutableStateOf(false) }
  Box {
    TextButton(onClick = { open = true }) {
      Text(stringResource(layout.title))
      Icon(painterResource(R.drawable.ic_expand_more), contentDescription = null)
    }
    GroupedMenu(
      open,
      onDismiss = { open = false },
      items =
        ShiftsLayout.entries.map { option -> LineMenuItem(stringResource(option.title), icon = null, selected = option == layout) { onLayout(option) } } +
          LineMenuItem(stringResource(R.string.patterns), R.drawable.ic_info, startsGroup = true, run = onLegend),
    )
  }
}
