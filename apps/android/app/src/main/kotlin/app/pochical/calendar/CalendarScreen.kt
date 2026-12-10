package app.pochical.calendar

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.runtime.saveable.rememberSerializable
import app.pochical.DayOpening
import app.pochical.Tip
import app.pochical.kit.CalendarId
import app.pochical.paneDirective
import app.pochical.TabletopSplit
import app.pochical.tabletopHinge
import app.pochical.SUPPORTING_PANE_WIDTH
import androidx.compose.material3.adaptive.navigation3.LocalSupportingPaneSceneScope
import androidx.compose.material3.adaptive.layout.ThreePaneScaffoldValue
import androidx.compose.material3.adaptive.layout.SupportingPaneScaffold
import androidx.compose.material3.adaptive.layout.PaneAdaptedValue
import androidx.compose.material3.adaptive.layout.AnimatedPane
import androidx.compose.material3.adaptive.ExperimentalMaterial3AdaptiveApi
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.pager.PagerState
import androidx.compose.animation.core.rememberTransition
import androidx.compose.animation.core.SeekableTransitionState
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.updateTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.exclude
import androidx.compose.foundation.layout.ime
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
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.ConfirmAction
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.ReviewPrompt
import app.pochical.RootPage
import app.pochical.chat.GroupedMenu
import app.pochical.chat.LineMenuItem
import app.pochical.design.Metrics
import app.pochical.design.PochicalTextStyles
import app.pochical.design.Springs
import app.pochical.kit.DayTone
import app.pochical.kit.Period
import app.pochical.kit.ShiftPeriod
import app.pochical.kit.Week
import app.pochical.kit.byPeriod
import app.pochical.kit.firstBlankDay
import app.pochical.kit.Blanks
import app.pochical.kit.gapDays
import app.pochical.kit.monthHolding
import app.pochical.kit.page
import app.pochical.kit.pageHolding
import app.pochical.kit.selectedAfterEntering
import app.pochical.kit.weekStartingOn
import app.pochical.notifications.LocalNotificationAsking
import app.pochical.reminders.ReminderOfferDialog
import app.pochical.reminders.reminderOfferTime
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlin.coroutines.cancellation.CancellationException
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.serializer

/** How far the pages reach either side of the month the screen opened on. Only the pages in view are drawn. */
private const val MONTHS_AROUND = 120

/** How far a pull let go must have unfolded the month for it to unfold. */
private const val UNFOLD_SHARE = 1f / 3

/** A pull let go faster than this, a second, goes the way it was flicked, as iOS's 400 points. */
private val UNFOLD_FLICK = 400.dp


/** The shortest a day gets on a short screen, keeping its date and mark clear. */

internal val SCREEN_EDGE = 16.dp

/** Material's fade through, in milliseconds: what goes is gone before what comes starts to show. */
private const val FADE_THROUGH_OUT = 90
private const val FADE_THROUGH_IN = 210

/**
 * カレンダー: the person's month, a page a month, turned by swiping, a
 * day opened from it under its week, and ポチポチ入力 under the month
 * (spec/calendar.md, The month, A day's detail and ポチポチ入力). On a wide window the month never
 * folds: the day stands in a pane beside it, today's while none is open, and ポチポチ入力 stays under
 * the month (On a wide screen); the state is one, so the window widened or narrowed keeps where it was.
 * Several calendars shown are a month's table in the month's place, to look over (SideBySide).
 * `hidesTabBar` says when a day or the tray takes the tab bar's place.
 * `closePane` takes away シフト's list standing in the pane's place, as a day tapped does.
 * `opening` is a day a link asks to open, as a tap on it does, once its calendar is shown alone
 * (spec/widgets.md, Opening the app), taken with `onOpening`.
 */
@OptIn(ExperimentalMaterial3AdaptiveApi::class)
@Composable
fun CalendarScreen(
  open: (RootPage) -> Unit,
  hidesTabBar: (Boolean) -> Unit,
  closePane: () -> Unit,
  opening: DayOpening? = null,
  onOpening: () -> Unit = {},
) {
  val days = LocalOwnDays.current
  val shown by days.shown.collectAsStateWithLifecycle()
  val shownIds = shown.map { it.id }
  // The calendar shown, and whether it is the first of several side by side.
  val calendar = shown.first()
  val sideBySide = shown.size > 1
  val week = LocalDeviceSettings.current.device.week
  // シフトの期間: each page the period starting in its month, named by that month (spec/calendar.md, The shift period);
  // side by side, the month whatever each calendar's, as those of different periods have no page in common.
  val period = if (sideBySide) ShiftPeriod() else calendar.period(LocalDeviceSettings.current.device.accountPeriod)
  val today = rememberToday()
  val country = remember { holidayCountry() }
  val reduceMotion = rememberReducedMotion()
  val resources = LocalResources.current
  // Two panes side by side, the window's own split (spec/calendar.md, On a wide screen).
  val directive = paneDirective()
  val twoPanes = directive.maxHorizontalPartitions > 1
  // A fold across the window, the device half folded on a table (spec/calendar.md, On a table).
  val hinge = tabletopHinge()
  // The month never folds: on a wide window the day stands beside it, on a table under it.
  val wide = twoPanes || hinge != null
  // シフト's list stands in the pane's place, a page beside the tabs (TabPanes).
  val listBeside = LocalSupportingPaneSceneScope.current != null
  // The pages count from the month the screen opened on, so they stay put
  // when today moves into another month.
  val openedMonth = rememberSaveable { YearMonth.from(today).toString() }
  val range = remember(openedMonth, period) { CalendarRange(YearMonth.parse(openedMonth), MONTHS_AROUND, period) }
  // The calendar opens on the page holding today.
  val pager = rememberPagerState(initialPage = range.pageOf(period.monthHolding(today))) { range.monthPages }
  // This month's table of several calendars, from today's row each time it opens, as a group's 一覧.
  val todayRow = today.dayOfMonth - 1
  val thisMonthRows = rememberSaveable(sideBySide, YearMonth.from(today), saver = LazyListState.Saver) { LazyListState(todayRow) }
  val scope = rememberCoroutineScope()
  val turnTo = { month: YearMonth ->
    scope.launch {
      if (reduceMotion) {
        pager.scrollToPage(range.pageOf(month))
      } else {
        pager.animateScrollToPage(range.pageOf(month), animationSpec = Springs.standard())
      }
    }
  }

  // The day opened, and the month its week folds out of: the one shown
  // while the week is one of its rows, a faded day's too, else the day's own.
  var openedKey by rememberSaveable { mutableStateOf<String?>(null) }
  var foldedKey by rememberSaveable { mutableStateOf<String?>(null) }
  val opened = openedKey?.let(LocalDate::parse)
  val folded = foldedKey?.let(YearMonth::parse) ?: range.monthAt(pager.currentPage)
  // 一緒に働く人 stays unfolded as another day opens, for noting people day after day.
  var peopleOpen by rememberSaveable { mutableStateOf(false) }
  // The memo being written, above the layouts, so it moves with the day between the pane and the screen.
  val memoWriting = rememberMemoWriting().apply { layout = wide }
  // How far the month is folded into the opened day's week, 0 to 1; on a wide window, where it
  // never folds, as it would be on a phone, for the window narrowed.
  val fold = remember { Animatable(if (opened != null) 1f else 0f) }
  // How much of the fold a finger pulling the week down has taken back, until it lets go.
  var pulled by remember { mutableFloatStateOf(0f) }
  val folding = (fold.value - pulled).coerceIn(0f, 1f)
  var closing by remember { mutableStateOf(false) }
  // The day ポチポチ入力 enters next, while entering, and what its last key did, for a screen reader.
  var enteringKey by rememberSaveable { mutableStateOf<String?>(null) }
  val entering = enteringKey?.let(LocalDate::parse)
  var said by remember { mutableStateOf<String?>(null) }
  // The day a key last entered, opened in the pane once entering has ended on a wide window.
  var lastEnteredKey by rememberSaveable { mutableStateOf<String?>(null) }
  // The tray's page of keys, kept as the window widens or narrows.
  val keyPages = rememberKeyPages(calendar.patterns.count { !it.archived })
  // The blank days 完了 asks about, and the pattern picked to fill them.
  var gapKeys by rememberSaveable { mutableStateOf("") }
  // The first day of the page they are on, as the question dates a month's 1st past it.
  var gapsPageFirst by rememberSaveable { mutableStateOf("") }
  val gaps = remember(gapKeys) { gapKeys.split(",").filter { it.isNotEmpty() }.map(LocalDate::parse) }
  var gapPick by rememberSaveable { mutableStateOf<String?>(null) }
  val offPatterns = calendar.patterns.daysOff()
  val gapFill = offPatterns.find { it.id == gapPick } ?: offPatterns.firstOrNull()
  // 今月の内訳's month while it is open, and the days off of the months a swipe can bring in,
  // counted as the days or the month change rather than as a finger moves the pages.
  var breakingDown by rememberSaveable { mutableStateOf<String?>(null) }
  val offCounts =
    remember(calendar, period, pager.settledPage) {
      (-2..2).map { range.monthAt(pager.settledPage + it) }.associateWith { calendar.summaryCount(period.page(it)) }
    }
  val hidesBar by rememberUpdatedState(hidesTabBar)
  val showsDay = opened != null && !closing

  // The reminders offered, once, the first time shifts are entered or an order was set up: what
  // they are for, then Android's question only if wanted (spec/calendar.md, Reminders).
  val settings by rememberUpdatedState(LocalDeviceSettings.current)
  val asking = LocalNotificationAsking.current
  var offeringReminders by rememberSaveable { mutableStateOf<String?>(null) }
  // A shift was entered since ポチポチ入力 opened, so its closing may offer the reminders.
  var entered by rememberSaveable { mutableStateOf(false) }
  // From 完了 until its question about the blank days has closed too, as long as the work that asks it.
  var finishing by remember { mutableStateOf(false) }
  // A day closed at once, as a table's has no fold to go back through.
  fun closeDay() {
    scope.launch { fold.snapTo(0f) }
    openedKey = null
    foldedKey = null
  }

  // The day open, ポチポチ入力 and 完了's question are of the calendar shown as they started: another
  // shown, picked or that one deleted here or on another device, or one more beside it, closes and ends
  // them, so nothing in them, a dialog of the day's among them, writes in a calendar they did not start
  // on; a memo being written is kept in its own as its field goes (spec/calendar.md, Calendars).
  // シフト's list of the day goes with it.
  var startedOn by rememberSerializable(stateSerializer = serializer<List<CalendarId>>()) { mutableStateOf(shownIds) }
  val enteringOn = startedOn.first()
  fun follow(shown: List<CalendarId>) {
    if (shown == startedOn) return
    startedOn = shown
    enteringKey = null
    said = null
    gapKeys = ""
    gapPick = null
    finishing = false
    lastEnteredKey = null
    entered = false
    memoWriting.draft = null
    peopleOpen = false
    if (listBeside) closePane()
    closeDay()
  }
  LaunchedEffect(shownIds) { follow(shownIds) }
  // The day the pane shows on a wide window: the day being entered while entering, else the day open,
  // the last day entered while 完了 asks about the blank days, and today's while none is; and what is
  // under its bar on the way to another.
  val paneDay = entering ?: opened ?: lastEnteredKey?.takeIf { finishing }?.let(LocalDate::parse) ?: today
  val paneHolds = remember { SeekableTransitionState(paneDay) }
  val paneTransition = rememberTransition(paneHolds, label = "pane")
  LaunchedEffect(paneDay) { if (reduceMotion) paneHolds.snapTo(paneDay) else paneHolds.animateTo(paneDay) }
  // Widened or narrowed, the memo being written goes on only where its day's detail comes: the pane
  // has no place on a phone, so today's or the day being entered's is left, kept as its field went,
  // rather than taken up by the field of the day once it is opened.
  LaunchedEffect(wide) { if (memoWriting.draft?.day != if (wide) paneDay else opened) memoWriting.draft = null }
  // The edits of the days the review prompt has seen; one made since is asked about once done.
  val dayEdits by days.dayEdits.collectAsStateWithLifecycle()
  var reviewSeen by rememberSaveable { mutableIntStateOf(dayEdits) }
  fun offerReminders() {
    val time = settings.device.reminderOfferTime(asking.notAsked) ?: return
    settings.change { it.copy(reminderOffered = true) }
    offeringReminders = time
    // Offered instead of the review, which waits for another time (spec/review.md).
    reviewSeen = dayEdits
  }
  // Something put on the days, once entering, a day and 完了's question have all closed: the store's
  // review prompt, if the person has used Pochical long enough (spec/review.md). A memo kept as its
  // day closes comes after the day has gone. On a wide window the pane is always there, so a day
  // in it is no day open.
  val activity = LocalActivity.current
  // A day in it is left when the pane goes to another, so the edits made there are asked about then,
  // not one chip or hour at a time.
  val done = (wide || opened == null) && entering == null && !finishing && gaps.isEmpty() && offeringReminders == null
  val edits by rememberUpdatedState(dayEdits)
  LaunchedEffect(done, if (wide) opened ?: today else edits) {
    // Entering finished, said to the groups once the days changed (spec/chat.md, Shifts changed).
    if (done) days.finishEntering()
    // The count starts from 0 in each process, so one kept from an ended process is taken as seen.
    if (edits < reviewSeen) reviewSeen = edits
    if (!done || edits == reviewSeen || activity == null) return@LaunchedEffect
    reviewSeen = edits
    ReviewPrompt.askIfDue(activity)
  }
  // A repeating order set up fills the days without ポチポチ入力: offered as the calendar shows.
  val offerWaiting = LocalDeviceSettings.current.device.reminderOfferWaiting
  LaunchedEffect(offerWaiting) {
    if (!offerWaiting) return@LaunchedEffect
    settings.change { it.copy(reminderOfferWaiting = false) }
    offerReminders()
  }
  // The tab bar gives way on a phone; beside the pane the rail stays.
  val hides = !wide && (showsDay || entering != null)
  LaunchedEffect(hides) { hidesBar(hides) }

  fun monthShowing(day: LocalDate, month: YearMonth): YearMonth =
    if (period.page(month).weeks(week.start).any { day in it }) month else period.monthHolding(day)

  // Only a day the pages show opens, so no week is asked for past them.
  val reachable = range.days(week.start)
  fun openDay(day: LocalDate, from: YearMonth = if (wide) range.monthAt(pager.currentPage) else folded) {
    if (day !in reachable) return
    // A day tapped while シフト's list stands in the pane's place opens in the pane instead.
    if (listBeside) closePane()
    foldedKey = monthShowing(day, from).toString()
    openedKey = day.toString()
    scope.launch { if (reduceMotion || wide) fold.snapTo(1f) else fold.animateTo(1f, Springs.standard()) }
  }

  // On a wide window the month a day's week would fold out of follows the page shown, so the window
  // narrowed folds the page it showed; on a phone the pages wait on the month folded, so the window
  // widened shows that page (spec/calendar.md, On a wide screen: Widened or narrowed).
  LaunchedEffect(wide, opened, pager.settledPage) {
    val day = opened ?: return@LaunchedEffect
    if (wide) foldedKey = monthShowing(day, range.monthAt(pager.settledPage)).toString()
  }
  LaunchedEffect(wide, foldedKey) { if (!wide && foldedKey != null) pager.requestScrollToPage(range.pageOf(folded)) }

  // ポチポチ入力 and 完了's question about the blank days have closed: on a wide window the last day
  // entered opens in the pane.
  fun closedEntering() {
    finishing = false
    lastEnteredKey?.let { if (wide) openDay(LocalDate.parse(it), from = period.monthHolding(LocalDate.parse(it))) }
    lastEnteredKey = null
    if (!entered) return
    entered = false
    offerReminders()
  }

  /** Entering starts on the page's first blank day, its first when none is blank. */
  fun firstBlank(month: YearMonth): LocalDate {
    val page = period.page(month)
    return firstBlankDay(page.first, page.last, calendar.shown(page.first, page.last)::containsKey)
  }

  // A day tapped while entering is entered next, turning to its page when it is one around.
  fun selectDay(day: LocalDate) {
    if (enteringKey == null) return openDay(day)
    if (day !in reachable) return
    enteringKey = day.toString()
    said = null
    val month = period.monthHolding(day)
    if (month != range.monthAt(pager.currentPage)) turnTo(month)
  }

  // ‹ and ›: the day before or after the one shown; on a wide window, past the page's weeks, the
  // pages turn to the page holding it, as a swipe turns them. While entering, they move the day being
  // entered, as a day tapped does.
  fun step(by: Int) {
    val day = paneDay.plusDays(by.toLong())
    if (entering != null) return selectDay(day)
    if (wide) {
      val shown = range.monthAt(pager.currentPage)
      if (day in reachable && monthShowing(day, shown) != shown) turnTo(period.monthHolding(day))
    }
    openDay(day)
  }

  /** Says what a key did on [day] and where entering goes on, as /design's live region does. */
  fun say(done: String, day: LocalDate, next: LocalDate) {
    val after =
      if (next == day) {
        resources.getString(if (period.byPeriod) R.string.entering_period_end else R.string.entering_month_end)
      } else {
        resources.getString(R.string.entering_selecting, if (next.month == day.month) next.dayText else next.monthDayText)
      }
    said = resources.getString(R.string.entering_said, day.monthDayText, done, after)
  }

  // 完了, or a back: entering ends, then the page's blank days before its last entered one are
  // asked about, when a pattern that counts as off could fill them and the calendar's blank days
  // are not entered.
  fun finish() {
    val day = enteringKey?.let(LocalDate::parse) ?: return
    finishing = true
    enteringKey = null
    said = null
    if (calendar.patterns.daysOff().isEmpty()) return closedEntering()
    val page = period.pageHolding(day)
    val blanks = calendar.blanks
    val on = startedOn
    scope.launch {
      val filled = days.shownOnceWritten(on.first(), page.first, page.last)
      // Ended meanwhile by another calendar shown.
      if (on != startedOn) return@launch
      gapsPageFirst = page.first.toString()
      gapKeys = gapDays(blanks, page.first, page.last, filled::contains).joinToString(",")
      if (gapKeys.isEmpty()) closedEntering()
    }
  }
  BackHandler(enabled = entering != null, onBack = ::finish)

  // A day a link opens: on its page, opened as a tap opens it, or entered next while entering; once
  // its calendar is shown alone, entering on another ended first.
  LaunchedEffect(opening, shownIds) {
    val (day, linked) = opening ?: return@LaunchedEffect
    if (listOf(linked) != shownIds) return@LaunchedEffect
    follow(shownIds)
    if (enteringKey != null) {
      selectDay(day)
    } else if (day in reachable) {
      // The month is asked of the pages, which take it as they are next laid out: with a day open,
      // its week shows in their place, and they are not laid out until it folds back.
      pager.requestScrollToPage(range.pageOf(period.monthHolding(day)))
      openDay(day, from = period.monthHolding(day))
    }
    // Taken once the day is picked, nothing above waiting on the pages.
    onOpening()
  }

  // A page swiped to while entering starts on its first blank day.
  LaunchedEffect(pager.settledPage, entering != null) {
    val month = range.monthAt(pager.settledPage)
    if (entering != null && entering !in period.page(month)) {
      enteringKey = firstBlank(month).toString()
      said = null
    }
  }

  // A シフトの期間 changed, here or on another device, turns to the page holding today, or with a day
  // open to the page holding it, which its week folds back into; entering goes on from that page's
  // first blank day. Other calendars shown, one or several, keep the month shown, a switch being no
  // change of a period, but the page holding today goes to theirs holding it.
  var pagedBy by rememberSaveable { mutableIntStateOf(period.start) }
  var pagedOn by rememberSerializable(stateSerializer = serializer<List<CalendarId>>()) { mutableStateOf(shownIds) }
  LaunchedEffect(shownIds, period) {
    if (pagedOn == shownIds && pagedBy == period.start) return@LaunchedEffect
    val elsewhere = range.monthAt(pager.currentPage) != ShiftPeriod(pagedBy).monthHolding(today)
    val switched = pagedOn != shownIds
    pagedOn = shownIds
    pagedBy = period.start
    if (switched && elsewhere) return@LaunchedEffect
    val month = period.monthHolding(opened ?: today)
    if (opened != null) foldedKey = month.toString()
    pager.requestScrollToPage(range.pageOf(month))
    if (enteringKey != null) {
      enteringKey = firstBlank(month).toString()
      said = null
    }
  }

  suspend fun unfold() {
    closing = true
    try {
      // The pages wait on the month the week folds back into.
      pager.requestScrollToPage(range.pageOf(folded))
      if (reduceMotion) fold.snapTo(0f) else fold.animateTo(0f, Springs.standard())
      openedKey = null
      foldedKey = null
    } finally {
      // Taken over by a day opened as it unfolds, that day stays open.
      closing = false
    }
  }

  // A back, predictive or not, unfolds the month, following the finger as it goes.
  PredictiveBackHandler(enabled = !wide && opened != null && !closing) { progress ->
    try {
      progress.collect { fold.snapTo(1f - it.progress) }
      // In the screen's scope: unfolding disables this handler, which would cancel what it runs.
      scope.launch { unfold() }
    } catch (e: CancellationException) {
      // The back taken back folds the week again, though its own job is done.
      withContext(NonCancellable) { fold.animateTo(1f, Springs.standard()) }
      throw e
    }
  }

  // On a wide window a back closes the day open, the pane going back to today's, which shows under
  // the open day's as the finger moves; while シフト's list is beside, a back takes the list.
  PredictiveBackHandler(enabled = wide && opened != null && entering == null && !listBeside) { progress ->
    val from = opened
    try {
      progress.collect { if (from != today) paneHolds.seekTo(it.progress, targetState = today) }
      // Nothing waits after the day is closed, as closing it disables this handler.
      fold.snapTo(0f)
      openedKey = null
      foldedKey = null
    } catch (e: CancellationException) {
      withContext(NonCancellable) { paneHolds.animateTo(paneHolds.currentState) }
      throw e
    }
  }

  @Composable
  fun heading() =
    Heading(
      pages = if (opened != null && !wide) range.pageOf(folded).toFloat() else pager.currentPage + pager.currentPageOffsetFraction,
      range = range,
      todayPage = range.pageOf(period.monthHolding(today)),
      period = period,
      reduceMotion = reduceMotion,
      // On a wide window the month never folds, so its heading stays the month's.
      dayOpen = opened != null && !wide,
      entering = entering != null,
      sideBySide = sideBySide,
      thisWeekAway = opened != null && opened.weekStartingOn(week.start) != today.weekStartingOn(week.start),
      onPick = { turnTo(it) },
      onThisMonth = {
        val month = period.monthHolding(today)
        if (sideBySide) thisMonthRows.requestScrollToItem(todayRow)
        turnTo(month)
        // The pane would otherwise show a day off the page.
        if (wide && opened != null) openDay(today, from = month)
      },
      onThisWeek = { openDay(today) },
      onDone = ::finish,
      // The page the heading names, though the pages are still on their way to it.
      onPicture = { open(RootPage.MonthPicture(calendar.id, range.monthAt(pager.currentPage).toString())) },
      // Someone else's shifts are not the person's device's to hold.
      onDeviceCalendar =
        if (calendar.id is CalendarId.Own) ({ open(RootPage.DeviceCalendar(calendar.id, range.monthAt(pager.currentPage).toString())) }) else null,
      onOpen = { open(it) },
    )

  // Read as a day is tapped, so the pages, laid out within the panes, tap with what the screen says
  // now: a lambda, as references to one local function are equal however their closures differ, so
  // the state would keep the first.
  val select by rememberUpdatedState<(LocalDate) -> Unit> { selectDay(it) }

  @Composable
  fun pageDays(cell: Dp, weekWidth: Dp): PageDays {
    // While 完了 asks, the blank days show faint as the pattern picked would fill them.
    val preview = if (gapFill != null) gaps.associateWith { gapFill } else emptyMap()
    val markScale = monthMarkScale(cell, weekWidth)
    return remember(calendar, week, period, today, country, cell, markScale, opened, entering, preview) {
      PageDays(
        calendar,
        week,
        period,
        today,
        country,
        cell,
        markScale,
        selected = entering ?: opened,
        isEntering = entering != null,
        preview = preview,
        onSelect = { select(it) },
      )
    }
  }

  @Composable
  fun summary(modifier: Modifier = Modifier) =
    MonthSummary(
      pages = { pager.currentPage + pager.currentPageOffsetFraction },
      monthAt = range::monthAt,
      thisMonth = YearMonth.from(today),
      byPeriod = period.byPeriod,
      reduceMotion = reduceMotion,
      plans = calendar.blanks == Blanks.None,
      count = { month -> offCounts[month] ?: calendar.summaryCount(period.page(month)) },
      // The row fading out as entering starts opens nothing.
      onOpen = { if (enteringKey == null) breakingDown = it.toString() },
      modifier = modifier,
    )

  @Composable
  fun enterButton(modifier: Modifier = Modifier) =
    Button(
      shapes = ButtonDefaults.shapes(),
      onClick = {
        // The page the pages settle on, as a swipe while entering starts there too.
        val month = range.monthAt(pager.settledPage)
        said = null
        lastEnteredKey = null
        // Entering closes the day the pane showed, as a phone's is closed before its foot shows, so
        // a day open and entering are never both kept, whatever width the window goes to next.
        openedKey = null
        foldedKey = null
        scope.launch { fold.snapTo(0f) }
        enteringKey = firstBlank(month).toString()
        scope.launch { keyPages.scrollToPage(0) }
      },
      modifier = modifier.fillMaxWidth().heightIn(min = Metrics.control),
    ) {
      Icon(painterResource(R.drawable.ic_edit), null, Modifier.size(20.dp))
      Spacer(Modifier.width(8.dp))
      Text(stringResource(R.string.entering), style = PochicalTextStyles.headline)
    }

  @Composable
  fun tray(day: LocalDate, modifier: Modifier = Modifier) {
    // Entering stays on the page of the day entered, to its last day.
    val last = period.pageHolding(day).last
    EntryTray(
      day = day,
      week = week,
      country = country,
      patterns = calendar.patterns.filterNot { it.archived },
      canClear = calendar.shown(day, day).containsKey(day),
      canSkip = day != last,
      said = said,
      onEnter = { shift ->
        // A key of the tray fading out after 完了 enters nothing.
        if (enteringKey != day.toString()) return@EntryTray
        days.enter(enteringOn, day, shift)
        lastEnteredKey = day.toString()
        // Someone else's shifts are not reminded of.
        if (shift != null && enteringOn is CalendarId.Own) entered = true
        val next = selectedAfterEntering(shift, day, last, calendar::nextDay)
        enteringKey = next.toString()
        val pattern = shift?.let { id -> calendar.patterns.find { it.id == id } }
        val following = shift?.let(calendar::nextDay)?.let { id -> calendar.patterns.find { it.id == id } }
        say(
          when {
            pattern == null -> resources.getString(R.string.entering_cleared)
            following != null -> resources.getString(R.string.entering_entered_next, pattern.name, following.name)
            else -> resources.getString(R.string.entering_entered, pattern.name)
          },
          day,
          next,
        )
      },
      onSkip = {
        if (enteringKey != day.toString()) return@EntryTray
        val next = minOf(day.plusDays(1), last)
        enteringKey = next.toString()
        say(resources.getString(R.string.entering_skipped), day, next)
      },
      keyPages = keyPages,
      modifier = modifier,
    )
  }

  // What stands under the days: 今月のお休み and ポチポチ入力, or its tray while entering. The tray fading
  // out keeps its last day.
  val foot = updateTransition(entering != null, "entering")
  val footMoving = foot.isRunning || foot.currentState != foot.targetState
  val trayDay = remember { mutableStateOf<LocalDate?>(null) }.apply { if (entering != null) value = entering }.value

  // ポチポチ入力 and its tray trade places in a fade through, the one gone before the other shows. Both stand
  // on the foot's lower edge, which goes with the tab bar, so that alone moves them; the height follows on
  // Material's standard spatial spring, the one the scaffold gives the bar. Clear of the navigation bar, but
  // not of the keyboard: the memo is written in the pane on a wide window, and the month stays as it is.
  @Composable
  fun monthFoot() =
    foot.AnimatedContent(
      Modifier.padding(horizontal = SCREEN_EDGE).padding(top = 12.dp, bottom = 12.dp),
      transitionSpec = {
        fadeIn(tween(FADE_THROUGH_IN, delayMillis = FADE_THROUGH_OUT, easing = LinearOutSlowInEasing)) togetherWith
          fadeOut(tween(FADE_THROUGH_OUT, easing = FastOutLinearInEasing)) using
          SizeTransform(clip = false) { _, _ -> MotionScheme.standard().defaultSpatialSpec() }
      },
      contentAlignment = Alignment.BottomCenter,
    ) { on ->
      val bottom = WindowInsets.safeDrawing.exclude(WindowInsets.ime).only(WindowInsetsSides.Bottom)
      val day = trayDay
      if (!on || day == null) {
        // Clear of the navigation bar beside a rail, a tablet's; the tab bar takes it on a phone.
        Column(Modifier.windowInsetsPadding(bottom), verticalArrangement = Arrangement.spacedBy(12.dp)) {
          summary()
          enterButton()
        }
      } else {
        // Read from the window, as the tab bar's scaffold takes the inset away the moment the bar starts
        // back, which would drop the tray by it.
        tray(day, Modifier.padding(bottom.asPaddingValues()))
      }
    }

  // Several calendars' month in the month's place, under the same heading, so the calendar menu that
  // turned the one into the other stays open over it.
  @Composable
  fun table(modifier: Modifier) = SideBySide(shown, pager, range, today, country, thisMonthRows, modifier)

  // The month unfolded, as a wide window and a table have it: its heading, weekdays and days.
  @Composable
  fun unfoldedMonth(modifier: Modifier) =
    Column(modifier) {
      heading()
      if (sideBySide) {
        table(Modifier.weight(1f))
        return@Column
      }
      WeekdayRow(week, Modifier.padding(horizontal = SCREEN_EDGE).padding(bottom = 12.dp))
      BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
        // The days take their size from the room the foot leaves them once it is still, the tray's
        // while entering, as the tabs stay.
        val room = remember { mutableStateOf(maxHeight) }.apply { if (!footMoving) value = maxHeight }.value
        val weekWidth = maxWidth - SCREEN_EDGE * 2
        val cell by animateDpAsState(monthCellHeight(room - DAY_GAP, tallestDay(weekWidth)), Springs.standard(), label = "cell")
        // A window too short for six weeks at their shortest, a phone on its side, scrolls them.
        Box(Modifier.verticalScroll(rememberScrollState())) { MonthPages(pager, range, pageDays(cell, weekWidth)) }
      }
    }

  // The day's detail in a pane of its own, today's while none is open and the day being entered while entering.
  @Composable
  fun dayPane(onClose: (() -> Unit)? = null) =
    Column(Modifier.fillMaxSize().padding(top = 8.dp).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))) {
      DayDetail(
        day = paneDay,
        holds = paneTransition,
        calendar = calendar,
        days = days,
        writing = memoWriting,
        peopleOpen = peopleOpen,
        onPeopleOpenChange = { peopleOpen = it },
        onStep = { step(it) },
        canStep = { paneDay.plusDays(it.toLong()) in reachable },
        // Always there beside the month: no ×.
        onClose = onClose,
        // Entering, the shift is the tray's to change and to clear.
        onPickShift = if (entering == null) ({ open(RootPage.ShiftChoice(calendar.id, paneDay.toString())) }) else null,
        reduceMotion = reduceMotion,
        modifier = Modifier.weight(1f),
      )
    }

  val sky = rememberSurpriseSky(reduceMotion)
  Column(
    Modifier.fillMaxSize()
      .drawBehind(sky)
      .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
  ) {
    if (hinge != null) {
      // On a table: the month to look at above the fold, what is touched below it (spec/calendar.md, On a table).
      TabletopSplit(
        hinge,
        top = { unfoldedMonth(Modifier.fillMaxSize()) },
        // Several calendars' table takes the whole page, nothing under it to touch.
        bottom = if (sideBySide) null else ({
          if (twoPanes) {
            // Entering, the keys alone, as the days entered show above; else the day beside 今月のお休み and
            // ポチポチ入力, at the foot as on a phone, nearest the hand.
            Row(Modifier.fillMaxSize()) {
              Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.BottomCenter) { monthFoot() }
              // シフト's list takes the pane's place, a page beside the tabs, as on a wide window.
              if (entering == null && !listBeside) Box(Modifier.width(SUPPORTING_PANE_WIDTH).fillMaxHeight()) { dayPane() }
            }
          } else if (entering == null && opened != null) {
            // Too narrow for both: the day opened in their place, closed with its ×.
            dayPane(onClose = { closeDay() })
          } else {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) { monthFoot() }
          }
        }),
      )
    } else if (wide) {
      // Material's supporting pane: the month in the main pane, the day in a pane of Material's
      // fixed width at the trailing side, or at a separating hinge one each side of it; the pane's
      // place goes to the month while シフト's list stands in it, and to several calendars' table.
      SupportingPaneScaffold(
        directive = directive,
        value =
          ThreePaneScaffoldValue(
            primary = PaneAdaptedValue.Expanded,
            secondary = if (listBeside || sideBySide) PaneAdaptedValue.Hidden else PaneAdaptedValue.Expanded,
            tertiary = PaneAdaptedValue.Hidden,
          ),
        mainPane = {
          AnimatedPane {
            // The phone's calendar, which never folds: the month, and under it 今月のお休み and
            // ポチポチ入力, or its tray while entering.
            Column {
              unfoldedMonth(Modifier.weight(1f))
              if (!sideBySide) monthFoot()
            }
          }
        },
        supportingPane = {
          AnimatedPane(Modifier.preferredWidth(SUPPORTING_PANE_WIDTH)) { dayPane() }
        },
      )
    } else {
      heading()
      if (sideBySide) {
        table(Modifier.weight(1f))
        return@Column
      }
      WeekdayRow(week, Modifier.padding(horizontal = SCREEN_EDGE).padding(bottom = 12.dp))
      BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
        // The days take their size from the room left at rest, so neither the foot nor the tab bar moves
        // them on the way, and ease to a room that differs once all is still.
        // Measured at rest too, with neither a day open nor entering, as the days' size follows the room.
        val atRest = !footMoving && opened == null && entering == null
        val room = remember { mutableStateOf(maxHeight) }.apply { if (atRest) value = maxHeight }.value
        val weekWidth = maxWidth - SCREEN_EDGE * 2
        val cell by animateDpAsState(monthCellHeight(room - DAY_GAP, tallestDay(weekWidth)), Springs.standard(), label = "cell")
        val monthHeight = monthGridHeight(cell)
        val monthScroll = rememberScrollState()
        Column {
          val pageDays = pageDays(cell, weekWidth)
          // Pulling the week down unfolds the month, following the finger: let
          // go past a third of the way, or flicked down, it unfolds, else it
          // folds back. A pull never presses the day it starts on.
          val unfoldPx = with(LocalDensity.current) { (monthHeight - cell).toPx() }
          val flickPx = with(LocalDensity.current) { UNFOLD_FLICK.toPx() }
          val pull = rememberDraggableState { down -> pulled = (pulled + down / unfoldPx).coerceIn(0f, fold.value) }
          Box(
            Modifier.fillMaxWidth()
              // As tall as the days past the room the foot leaves them on its way, and within it at rest.
              .wrapContentHeight(Alignment.Top, unbounded = footMoving)
              .height(cell + (monthHeight - cell) * (1 - folding))
              .clipToBounds()
              .draggable(
                pull,
                Orientation.Vertical,
                enabled = opened != null && !closing,
                onDragStopped = { speed ->
                  // In the screen's scope: unfolding disables this drag, which
                  // would cancel what it runs.
                  scope.launch {
                    fold.snapTo((fold.value - pulled).coerceIn(0f, 1f))
                    pulled = 0f
                    val unfolds = if (abs(speed) > flickPx) speed > 0 else fold.value < 1 - UNFOLD_SHARE
                    if (unfolds) unfold() else fold.animateTo(1f, Springs.standard())
                  }
                },
              )
          ) {
            when {
              // A window too short for six weeks at their shortest, a phone on its side, scrolls them while
              // the month is unfolded.
              opened == null && folding == 0f -> Box(Modifier.verticalScroll(monthScroll)) { MonthPages(pager, range, pageDays) }
              opened != null && folding == 1f && !closing ->
                // Its pages counted anew from the range's first week when the range changes.
                key(range) {
                  WeekPager(opened, range, week.start, pageDays) { day ->
                    foldedKey = monthShowing(day, folded).toString()
                    openedKey = day.toString()
                  }
                }
              else ->
                MonthPage(folded, pageDays, Modifier.padding(horizontal = SCREEN_EDGE), foldedInto = opened, fold = folding)
            }
          }
          if (opened != null && !closing) {
            DayDetail(
              day = opened,
              holds = updateTransition(opened, "day"),
              calendar = calendar,
              days = days,
              writing = memoWriting,
              peopleOpen = peopleOpen,
              onPeopleOpenChange = { peopleOpen = it },
              onStep = { step(it) },
              canStep = { step -> opened.plusDays(step.toLong()) in reachable },
              onClose = { scope.launch { unfold() } },
              onPickShift = { open(RootPage.ShiftChoice(calendar.id, opened.toString())) },
              reduceMotion = reduceMotion,
              modifier = Modifier.weight(1f).padding(top = 8.dp).graphicsLayer { alpha = folding },
            )
          }
        }
      }
      if (opened == null) monthFoot()
    }
  }
  breakingDown?.let { month ->
    MonthBreakdownSheet(
      remember(calendar, period, month) { calendar.breakdown(period.page(YearMonth.parse(month)), period.byPeriod) },
      onDismiss = { breakingDown = null },
    )
  }
  if (gaps.isNotEmpty() && gapFill != null) {
    GapSheet(
      days = gaps,
      pageFirst = LocalDate.parse(gapsPageFirst),
      offPatterns = offPatterns,
      picked = gapFill,
      onPick = { gapPick = it.id },
      onFill = { days.fill(enteringOn, gaps, it.id) },
      // What someone else's blank days mean is its owner's to set.
      onAlwaysOff = if (enteringOn is CalendarId.Own) ({ days.setBlanks(enteringOn, Blanks.Off) }) else null,
      onDismiss = {
        gapKeys = ""
        gapPick = null
        closedEntering()
      },
    )
  }
  offeringReminders?.let { time -> ReminderOfferDialog(time, onAccept = asking::ask, onDismiss = { offeringReminders = null }) }
}

/** The months of one calendar, a page each. */
@Composable
private fun MonthPages(pager: PagerState, range: CalendarRange, days: PageDays) =
  MonthPager(pager, range, Modifier.fillMaxWidth()) { month, modifier -> MonthPage(month, days, modifier.padding(horizontal = SCREEN_EDGE)) }

/**
 * The months, a [page] each, running to the screen's or the pane's edges, so a month slides out of
 * sight rather than being cut off inside them.
 */
@Composable
internal fun MonthPager(pager: PagerState, range: CalendarRange, modifier: Modifier, page: @Composable (YearMonth, Modifier) -> Unit) {
  val turnedAway = remember { mutableStateOf(false) }
  HorizontalPager(
    pager,
    modifier,
    beyondViewportPageCount = 1,
    verticalAlignment = Alignment.Top,
    flingBehavior = PagerDefaults.flingBehavior(pager, snapAnimationSpec = Springs.standard()),
  ) { at ->
    KeysOnPageShown(pager, at, turnedAway) { keys -> page(range.monthAt(at), keys) }
  }
}

/**
 * The month's name, which opens 月を選ぶ, and 今月, which fades in as the
 * pages leave this month and out as they come back. With a day open, the
 * name stays put and 今週 shows while another week is open; while entering,
 * 完了 alone, filled with the accent, ends it. Over several calendars
 * [sideBySide] there is no save menu, as one saves one calendar's month.
 */
@Composable
private fun Heading(
  pages: Float,
  range: CalendarRange,
  todayPage: Int,
  /** The calendar's シフトの期間: by a period, 今月 is 今日, as no page is a month. */
  period: ShiftPeriod,
  reduceMotion: Boolean,
  dayOpen: Boolean,
  entering: Boolean,
  sideBySide: Boolean,
  thisWeekAway: Boolean,
  onPick: (YearMonth) -> Unit,
  onThisMonth: () -> Unit,
  onThisWeek: () -> Unit,
  onDone: () -> Unit,
  onPicture: () -> Unit,
  /** None for someone else's calendar. */
  onDeviceCalendar: (() -> Unit)?,
  /** Opens a page of the calendar menu's. */
  onOpen: (RootPage) -> Unit,
) {
  var picking by remember { mutableStateOf(false) }
  val colors = LocalThemeColors.current
  val settings = LocalDeviceSettings.current
  Row(
    Modifier.fillMaxWidth().padding(start = SCREEN_EDGE + 8.dp, end = SCREEN_EDGE, top = 8.dp, bottom = 12.dp),
    verticalAlignment = Alignment.Bottom,
  ) {
    val pickLabel = stringResource(R.string.calendar_pick_month)
    val skyLabel = stringResource(R.string.calendar_change_sky)
    // In the room what is at the trailing side leaves, past which the calendar's name is cut short.
    Box(Modifier.weight(1f)) {
      MonthName(
        pages,
        range::monthAt,
        period,
        reduceMotion,
        // Only the month on its own opens 月を選ぶ, or with おたのしみ drifts the sky to another;
        // entering and a day's week keep to the days around.
        when {
          dayOpen || entering -> Modifier
          settings.device.heading.surprise ->
            Modifier.clickable(onClickLabel = skyLabel, role = Role.Button) {
              settings.change { it.copy(chosenHeading = it.chosenHeading.copy(sky = nextSky(it.heading.sky, it.theme))) }
            }
          else -> Modifier.clickable(onClickLabel = pickLabel, role = Role.Button) { picking = true }
        },
        calendar = calendarLabel(),
      )
    }
    val away = if (dayOpen) (if (thisWeekAway) 1f else 0f) else abs(pages - todayPage).coerceAtMost(1f)
    if (entering) {
      ConfirmAction(stringResource(R.string.entering_done), onClick = onDone, endInset = 0.dp)
    } else if (away > 0f) {
      OutlinedButton(
        onClick = if (dayOpen) onThisWeek else onThisMonth,
        shapes = ButtonDefaults.shapes(),
        modifier = Modifier.alpha(away),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = colors.textPrimary),
      ) {
        Text(
          stringResource(
            when {
              dayOpen -> R.string.calendar_this_week
              period.byPeriod -> R.string.calendar_today
              else -> R.string.calendar_this_month
            }
          )
        )
      }
    }
    // The heading's corner holds saving whenever it is wanted, as a picture or in the device's
    // calendar (/design's save menu); it is never offered by itself.
    if (!entering && !dayOpen && !sideBySide) {
      Box {
        var saving by remember { mutableStateOf(false) }
        val save = stringResource(if (period.byPeriod) R.string.calendar_save_period else R.string.calendar_save_month)
        Tip(save) { IconButton(onClick = { saving = true }) { Icon(painterResource(R.drawable.ic_download), save, tint = colors.textPrimary) } }
        GroupedMenu(
          saving,
          onDismiss = { saving = false },
          items =
            listOfNotNull(
              LineMenuItem(stringResource(R.string.picture), R.drawable.ic_image, run = onPicture),
              onDeviceCalendar?.let { LineMenuItem(stringResource(R.string.calendar_add), R.drawable.ic_calendar_add, run = it) },
            ),
        )
      }
    }
    // Beside saving, one group at the trailing side: the calendars shown, and their menu.
    if (!entering && !dayOpen) CalendarButton(onOpen)
  }
  if (picking) {
    MonthPicker(range.monthAt(pages.roundToInt()), range.months, onPick = onPick, onDismiss = { picking = false })
  }
}

/**
 * 月を選ぶ: Material's date picker in a dialog, turned to the month shown,
 * as Android has no picker of months alone, offering the pages' `months`.
 * A day picked turns the pages to its month; 表示 turns them to the month
 * the picker shows, or the nearest the pages hold.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MonthPicker(
  month: YearMonth,
  months: ClosedRange<YearMonth>,
  onPick: (YearMonth) -> Unit,
  onDismiss: () -> Unit,
) {
  val state =
    rememberDatePickerState(
      initialDisplayedMonthMillis = month.atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
      yearRange = months.start.year..months.endInclusive.year,
      selectableDates =
        object : SelectableDates {
          override fun isSelectableDate(utcTimeMillis: Long) =
            YearMonth.from(Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC)) in months
        },
    )
  // A day picked turns to its month at once, as nothing more is asked of it.
  LaunchedEffect(state.selectedDateMillis) {
    val picked = state.selectedDateMillis ?: return@LaunchedEffect
    onPick(YearMonth.from(Instant.ofEpochMilli(picked).atZone(ZoneOffset.UTC)))
    onDismiss()
  }
  DatePickerDialog(
    onDismissRequest = onDismiss,
    confirmButton = {
      TextButton(
        onClick = {
          onPick(YearMonth.from(Instant.ofEpochMilli(state.displayedMonthMillis).atZone(ZoneOffset.UTC)).coerceIn(months))
          onDismiss()
        }
      ) {
        Text(stringResource(R.string.calendar_show_month))
      }
    },
    dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
  ) {
    DatePicker(state, title = null, headline = null, showModeToggle = false)
  }
}

/**
 * A weekday's color as the person's カレンダー settings have it: Sundays and holidays in Sunday's
 * red, Saturdays in their blue, each unless turned off, else [plain].
 */
@Composable
fun weekdayColor(weekday: Int, holiday: Boolean, week: Week, plain: Color): Color {
  val colors = LocalThemeColors.current
  return when (week.tone(weekday, holiday)) {
    DayTone.Holiday -> colors.calendarHoliday
    DayTone.Saturday -> colors.calendarSaturday
    DayTone.Plain -> plain
  }
}

/** The patterns that count as off and are in use: what 完了's blank days are filled with. */
private fun List<Pattern>.daysOff(): List<Pattern> = filter { it.countsAsOff && !it.archived }

/** The weekday names over the pages, from the week's start, Sundays and Saturdays in their colors unless turned off. */
@Composable
fun WeekdayRow(week: Week, modifier: Modifier = Modifier) {
  val colors = LocalThemeColors.current
  val english = LocalDeviceSettings.current.device.heading.english
  Row(modifier.clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(DAY_GAP)) {
    repeat(7) { index ->
      val weekday = week.weekdayAt(index)
      Text(
        weekdayLetter(weekday, english),
        Modifier.weight(1f),
        style = PochicalTextStyles.caption2,
        color = weekdayColor(weekday, holiday = false, week, plain = colors.textTertiary),
        textAlign = TextAlign.Center,
      )
    }
  }
}

/** What every page's days are drawn with. */
private class PageDays(
  val calendar: OwnCalendar,
  val week: Week,
  val period: ShiftPeriod,
  val today: LocalDate,
  val country: String,
  val cell: Dp,
  /** How much larger than a phone's the days draw their marks (monthMarkScale). */
  val markScale: Float,
  /** The day opened, or the day being entered, framed. */
  val selected: LocalDate?,
  /** ポチポチ入力 is on: today's frame gives way to the day being entered. */
  val isEntering: Boolean,
  /** Blank days drawn faint with the pattern 完了's question would fill them with. */
  val preview: Map<LocalDate, Pattern>,
  val onSelect: (LocalDate) -> Unit,
) {
  private val patterns = calendar.patterns.associateBy { it.id }

  /**
   * A week's row, its days outside `fadingOutside` faded when a page is given, the 1st of a month
   * inside a シフトの期間's page dated 11/1.
   */
  @Composable
  fun Week(
    days: List<LocalDate>,
    shown: Map<LocalDate, DayEntry>,
    fadingOutside: Period?,
    modifier: Modifier = Modifier,
    selectable: Boolean = true,
  ) {
    WeekRow(days, modifier) { Day(it, shown, fadingOutside, selectable) }
  }

  /** A day of a week's row, in its share of the row: see [Week]. */
  @Composable
  fun RowScope.Day(day: LocalDate, shown: Map<LocalDate, DayEntry>, fadingOutside: Period?, selectable: Boolean) {
    val entry = shown[day]
    DayCell(
      DayLook(
        day = day,
        entry = entry,
        pattern = entry?.let { patterns[it.shift] },
        note = calendar.note(day),
        holiday = day.holidayName(country),
        outside = fadingOutside != null && day !in fadingOutside,
        isToday = day == today,
        isSelected = day == selected,
        framesToday = !isEntering,
        preview = preview[day].takeIf { entry == null },
        blank = calendar.blank(day),
        // Blank days off come back faint while entering and in a day's week, where the days are looked at.
        offShown = if (selected != null) OffShown.Faint else OffShown.Hidden,
        withMonth = period.byPeriod && day.dayOfMonth == 1 && fadingOutside != null && day in fadingOutside,
      ),
      height = cell,
      colorsHoliday = week.holiday,
      onClick = { onSelect(day) },
      enabled = selectable,
      modifier = Modifier.weight(1f),
      markScale = markScale,
    )
  }
}

/**
 * A month's page, or a シフトの期間's: its weeks, a row each, with room kept
 * for six, so what is under it stays put as the months turn. A day opened folds the page into
 * its week, as the Calendar apps do and /design's: the weeks move up to bring
 * that week to the top while the others fade, all following `fold`, so a
 * predictive back moves it as the animations do.
 */
@Composable
private fun MonthPage(
  month: YearMonth,
  days: PageDays,
  modifier: Modifier = Modifier,
  foldedInto: LocalDate? = null,
  fold: Float = 0f,
) {
  val page = days.period.page(month)
  val weeks = remember(page, days.week.start) { page.weeks(days.week.start) }
  val shown = remember(days.calendar, weeks) { days.calendar.shown(weeks.first().first(), weeks.last().last()) }
  val row = foldedInto?.let { day -> weeks.indexOfFirst { day in it } }?.takeIf { it >= 0 } ?: 0
  // Folded away, the rest of the month is out of reach.
  fun away(index: Int) = foldedInto != null && index != row
  MonthGrid(
    weeks,
    days.cell,
    modifier.wrapContentHeight(Alignment.Top, unbounded = true).graphicsLayer { translationY = -row * monthRowPitch(days.cell).toPx() * fold },
    week = { index ->
      val away = away(index)
      Modifier.graphicsLayer { alpha = if (away) 1 - fold else 1f }.then(if (away) Modifier.clearAndSetSemantics {} else Modifier)
    },
  ) { index, day ->
    with(days) { Day(day, shown, fadingOutside = if (foldedInto == null) page else null, selectable = !away(index)) }
  }
}

/**
 * The weeks around an opened day, a page each, swiped as the months are:
 * once a swipe settles, the same weekday opens there; a day opened in another
 * week slides the pages to it.
 */
@Composable
private fun WeekPager(opened: LocalDate, range: CalendarRange, weekStart: Int, days: PageDays, onOpen: (LocalDate) -> Unit) {
  val weekAt = { page: Int -> range.weekAt(page, weekStart) }
  val openedPage = range.weekPageOf(opened, weekStart)
  val pager = rememberPagerState(initialPage = openedPage) { range.weekPages(weekStart) }
  val latestOpened by rememberUpdatedState(opened)
  LaunchedEffect(pager.settledPage) {
    val week = weekAt(pager.settledPage)
    val day = latestOpened
    val weeks = pager.settledPage - range.weekPageOf(day, weekStart)
    if (weeks != 0) onOpen(day.plusWeeks(weeks.toLong()))
  }
  LaunchedEffect(openedPage) {
    if (pager.currentPage != openedPage) pager.animateScrollToPage(openedPage, animationSpec = Springs.standard())
  }
  val turnedAway = remember { mutableStateOf(false) }
  HorizontalPager(
    pager,
    Modifier.fillMaxWidth(),
    beyondViewportPageCount = 1,
    verticalAlignment = Alignment.Top,
    flingBehavior = PagerDefaults.flingBehavior(pager, snapAnimationSpec = Springs.standard()),
  ) { page ->
    val week = List(7) { weekAt(page).plusDays(it.toLong()) }
    KeysOnPageShown(pager, page, turnedAway) { keys ->
      days.Week(
        week,
        remember(days.calendar, week) { days.calendar.shown(week.first(), week.last()) },
        fadingOutside = null,
        keys.padding(horizontal = SCREEN_EDGE),
      )
    }
  }
}

/**
 * A page of the calendar's pagers, [content] given what keeps the keys to the page shown
 * (spec/calendar.md, Keys): only the page settled on takes focus as it is entered, so focus search
 * passes over the pages Compose's pager lays out beside it, and those it lays out past them for a
 * key; and focus left on a page as it turns out of sight (a swipe, or a faded day entered) moves to
 * the page shown, through [turnedAway], which the pager's pages share. A key never acts on a month
 * or week out of sight, so it never turns the pages to one.
 */
@Composable
private fun KeysOnPageShown(pager: PagerState, page: Int, turnedAway: MutableState<Boolean>, content: @Composable (Modifier) -> Unit) {
  val shown = page == pager.settledPage
  val requester = remember { FocusRequester() }
  var holdsFocus by remember { mutableStateOf(false) }
  LaunchedEffect(shown, holdsFocus, turnedAway.value) {
    if (!shown && holdsFocus) turnedAway.value = true
    if (shown && turnedAway.value) {
      turnedAway.value = false
      requester.requestFocus()
    }
  }
  content(
    Modifier.onFocusChanged { holdsFocus = it.hasFocus }
      .focusRequester(requester)
      .focusProperties { onEnter = { if (page != pager.settledPage) cancelFocusChange() } }
      .focusGroup()
  )
}

/** How tall a day is for six weeks to fit in `room`: its full height where there is room, else less. */

/** Today, moving on at midnight while the screen is open, as the system says the date changed. */
@Composable
fun rememberToday(): LocalDate {
  val context = LocalContext.current
  var today by remember { mutableStateOf(LocalDate.now()) }
  DisposableEffect(context) {
    val receiver =
      object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
          today = LocalDate.now()
        }
      }
    val changes =
      IntentFilter().apply {
        addAction(Intent.ACTION_DATE_CHANGED)
        addAction(Intent.ACTION_TIME_CHANGED)
        addAction(Intent.ACTION_TIMEZONE_CHANGED)
      }
    ContextCompat.registerReceiver(context, receiver, changes, ContextCompat.RECEIVER_NOT_EXPORTED)
    onDispose { context.unregisterReceiver(receiver) }
  }
  return today
}

/**
 * Whether the person turned animations off (Android's 「アニメーションを削除」),
 * which Compose does not say itself; followed while the screen is open, as
 * it may change while the app is in the background.
 */
@Composable
internal fun rememberReducedMotion(): Boolean {
  val resolver = LocalContext.current.contentResolver
  fun read() = Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
  var reduced by remember(resolver) { mutableStateOf(read()) }
  DisposableEffect(resolver) {
    val observer =
      object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) {
          reduced = read()
        }
      }
    resolver.registerContentObserver(Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE), false, observer)
    onDispose { resolver.unregisterContentObserver(observer) }
  }
  return reduced
}
