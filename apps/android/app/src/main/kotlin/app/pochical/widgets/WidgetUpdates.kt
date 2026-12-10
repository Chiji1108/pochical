package app.pochical.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.AlarmManagerCompat
import androidx.core.content.edit
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.updateAll
import app.pochical.BuildConfig
import app.pochical.PochicalApplication
import app.pochical.kit.AppDatabase
import app.pochical.kit.CalendarId
import app.pochical.kit.DeviceSettings
import app.pochical.kit.KeptCalendar
import app.pochical.kit.OwnCalendar
import app.pochical.kit.calendarPicked
import app.pochical.kit.ownCalendar
import app.pochical.kit.ownedCalendars
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.flatMapLatest
import app.pochical.kit.SyncedSettings
import java.time.Duration
import java.time.LocalDate
import java.time.ZonedDateTime
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.shareIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// When the widgets are drawn again (spec/widgets.md, When an entry is made), as iOS's
// WidgetReloads and its timeline. A widget drawn by Glance follows its data itself while its
// session runs (the flows below, collected in provideContent); outside one, Glance draws it again
// only when asked (updateAll): as the data changes while the app runs, and at its turns: as the
// date turns, and いまのシフト's as its shifts start and end and its ring drains.

/**
 * What every widget draws from, read from the kit's database and the device's settings, again as
 * they change: shared by the widgets drawn at once, read while any is.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class WidgetSources(
  private val database: AppDatabase,
  /** The person's own calendars in their order, which alone a widget shows (spec/widgets.md, カレンダー). */
  val calendars: Flow<List<KeptCalendar>>,
  settings: SyncedSettings,
) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

  /**
   * The calendar a widget reads, its [picked] one while it is kept, else the first of the order
   * (spec/widgets.md, カレンダー; spec/vectors/calendars.json, widget).
   */
  fun calendar(picked: String?): Flow<PickedCalendar> =
    calendars
      .map { kept -> calendarPicked(picked, kept.map { it.id.id }) }
      .distinctUntilChanged()
      .flatMapLatest { id -> database.ownCalendar(CalendarId.Own(id)).map { PickedCalendar(id, it) } }

  /** Every calendar of the person's, which the widgets' turns are worked out from. */
  val everyCalendar: Flow<Collection<OwnCalendar>> = database.ownedCalendars { true }.map { (_, calendars) -> calendars.values }

  /** What the database holds, for who a widget is set to. */
  val values = database.values()

  // Read while a widget draws; once none does, what was read is forgotten, so the next session
  // starts from the database as it is then, not from the last session's reading.
  private val whileDrawn = SharingStarted.WhileSubscribed(replayExpirationMillis = 0)

  /** The settings the widgets are drawn in. */
  val settings: Flow<DeviceSettings> = settings.settings.shareIn(scope, whileDrawn, replay = 1)
}

/** The calendar a widget reads: its [id], which its links name, and its [days]. */
data class PickedCalendar(val id: String, val days: OwnCalendar)

/** The moment it is, and again at each [turn] after it, for a widget drawn across its turns. */
fun moments(turn: (ZonedDateTime) -> ZonedDateTime): Flow<ZonedDateTime> = flow {
  while (true) {
    val at = ZonedDateTime.now()
    emit(at)
    // A millisecond over, so the moment it wakes at is past the turn, never just short of it.
    delay(Duration.between(at, turn(at)).toMillis() + 1)
  }
}

/** The local midnight after [at]. */
fun nextMidnight(at: ZonedDateTime): ZonedDateTime = at.toLocalDate().plusDays(1).atStartOfDay(at.zone)

/** Every kind of widget. */
private val kinds: List<PochicalWidget>
  get() = listOf(SimpleWidget(), UpcomingWidget(), CalendarWidget(), NextOffWidget(), NowWidget())

/** Every kind of widget, drawn again. */
suspend fun updateAllWidgets(context: Context) {
  for (widget in kinds) widget.updateAll(context)
}

/**
 * Keeps the picker's previews drawn in the settings that draw the widgets (the theme, the marks, the
 * week) and on today's date, while the app's screens are open, where the settings change (sync too
 * runs only then): published once for each version of the app in each, the last the system took
 * kept across runs.
 */
suspend fun followForWidgetPreviews(
  context: Context,
  settings: Flow<DeviceSettings>,
  publish: suspend () -> Boolean = { publishWidgetPreviews(context) },
) =
  withContext(Dispatchers.IO) {
    val published = context.getSharedPreferences("widget-previews", Context.MODE_PRIVATE)
    settings
      .map { "${BuildConfig.VERSION_CODE} ${LocalDate.now()} ${listOf(it.theme.id, it.look, it.week, it.heading.english)}" }
      .distinctUntilChanged()
      .filter { it != published.getString("drawn", null) }
      // Kept only once the system took every kind's, so one it refused is tried again.
      .collect { drawn -> if (publish()) published.edit { putString("drawn", drawn) } }
  }

/**
 * Gives the picker each kind's generated preview, the sample week in the person's settings (Android
 * 15 on); whether the system took them all, as it takes a few an hour.
 */
suspend fun publishWidgetPreviews(context: Context): Boolean {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return true
  val manager = GlanceAppWidgetManager(context)
  return listOf(SimpleWidgetReceiver::class, UpcomingWidgetReceiver::class, CalendarWidgetReceiver::class, NextOffWidgetReceiver::class, NowWidgetReceiver::class)
    .map { manager.setWidgetPreviews(it) }
    .all { it == GlanceAppWidgetManager.SET_WIDGET_PREVIEWS_RESULT_SUCCESS }
}

/**
 * The tables a widget's entry is read from: the person's own, what their calendar's blank days mean
 * among them, and their groups' for the widgets set to someone.
 */
private val WIDGET_TABLES =
  arrayOf(
    "days",
    "patterns",
    "patternOrder",
    "repeatOrders",
    "calendars",
    "calendarOrder",
    "groups",
    "groupMembers",
    "memberDays",
    "memberPatterns",
    "memberOrders",
    "memberCalendars",
  )

/**
 * Draws the widgets again whenever, while the app runs, sync or an edit changes the tables they
 * read, or the settings they are drawn in change: a widget with no session running then reads them
 * anew. A burst of changes is drawn once more after the drawing under way, not once for each.
 */
fun followForWidgets(context: Context, database: AppDatabase, settings: SyncedSettings) {
  CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
    merge(
        database.invalidationTracker.createFlow(*WIDGET_TABLES, emitInitialState = false).map {},
        settings.settings.distinctUntilChanged().drop(1).map {},
      )
      .conflate()
      .collect { updateAllWidgets(context) }
  }
}

/**
 * The widgets' turn, the clock set or the time zone changed: the kinds whose turn it is are drawn
 * for the moment it is now (every kind as the clock changes), and the next turn is asked for: the
 * earliest of the placed kinds' ([PochicalWidget.turn]), midnight for most and いまのシフト's sooner.
 * A turn comes as an alarm the system delivers in Doze too, on the minute where the person lets the
 * app set exact alarms (as the reminders ask), as a widget's day must turn with the clock's, not
 * hours later.
 */
class WidgetDayReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action !in ACTIONS) return
    val pending = goAsync()
    CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
      try {
        schedule(context, (context.applicationContext as PochicalApplication).widgetSources.everyCalendar.first())
        val due = intent.getStringArrayListExtra(DUE)
        if (intent.action == TURNED && due != null) {
          for (widget in kinds) if (widget.javaClass.name in due) widget.updateAll(context)
        } else {
          updateAllWidgets(context)
        }
      } finally {
        pending.finish()
      }
    }
  }

  companion object {
    private const val TURNED = "app.pochical.widgets.TURNED"
    private const val DUE = "due"
    private val ACTIONS = setOf(TURNED, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED)

    /**
     * Asks for the widgets' next turn from [calendars], every one of the person's, in place of any
     * asked for before, with the kinds it is the turn of: every widget asks as its session starts and
     * as its calendar changes while it runs, and each works out the same one, the soonest any
     * calendar a widget may read turns at. None placed, none.
     */
    suspend fun schedule(context: Context, calendars: Collection<OwnCalendar>) {
      val at = ZonedDateTime.now()
      val manager = GlanceAppWidgetManager(context)
      val turns =
        kinds
          .filter { manager.getGlanceIds(it.javaClass).isNotEmpty() }
          .associateWith { kind -> calendars.minOfOrNull { kind.turn(it, at) } ?: nextMidnight(at) }
      val next = turns.values.minOrNull() ?: return
      val due = ArrayList(turns.filterValues { it == next }.keys.map { it.javaClass.name })
      val turn = Intent(context, WidgetDayReceiver::class.java).setAction(TURNED).putStringArrayListExtra(DUE, due)
      val alarm = PendingIntent.getBroadcast(context, 0, turn, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val alarms = context.getSystemService(AlarmManager::class.java)
      val time = next.toInstant().toEpochMilli()
      if (AlarmManagerCompat.canScheduleExactAlarms(alarms)) {
        AlarmManagerCompat.setExactAndAllowWhileIdle(alarms, AlarmManager.RTC, time, alarm)
      } else {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC, time, alarm)
      }
    }
  }
}
