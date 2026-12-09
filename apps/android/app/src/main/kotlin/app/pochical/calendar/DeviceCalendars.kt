package app.pochical.calendar

import android.Manifest
import android.content.ContentProviderOperation
import android.content.ContentResolver
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract
import androidx.core.content.ContextCompat
import app.pochical.kit.EventMark
import app.pochical.kit.Period
import app.pochical.kit.PutEvent
import app.pochical.kit.SITE_DAY_LINKS
import app.pochical.kit.ShiftEvent
import app.pochical.kit.reflection
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** A calendar of the device that takes new events, under the account it is in. */
data class DeviceCalendar(val id: Long, val name: String, val color: Int, val account: String, val primary: Boolean)

/**
 * The device's calendars, through Android's calendar provider (CalendarContract), as iOS's
 * DeviceCalendars through EventKit: listed for 追加先 and written to (spec/calendar.md, Adding a
 * month to the device calendar). Each event Pochical puts in carries its mark ([EventMark]), the
 * app's link to its day and whose shift it is, on a line of the event's description, which Google's
 * sync keeps; not in the columns for an app's own link ([Events.CUSTOM_APP_URI]), which Google's
 * sync drops and Google Calendar does not open (#950).
 */
class DeviceCalendars(private val context: Context) {
  private val resolver: ContentResolver = context.contentResolver

  /** Whether the person let the app read and write the device's calendars. */
  val allowed: Boolean
    get() = PERMISSIONS.all { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }

  /** Signals now and again whenever the device's calendars or their events change, inside the app or out. */
  fun changes(): Flow<Unit> =
    callbackFlow {
        val observer =
          object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
              trySend(Unit)
            }
          }
        resolver.registerContentObserver(CalendarContract.CONTENT_URI, true, observer)
        trySend(Unit)
        awaitClose { resolver.unregisterContentObserver(observer) }
      }
      .conflate()

  /**
   * The calendars that take new events, grouped by account in the order the device lists them,
   * each account's by name: read-only ones like holidays and birthdays are left out, and so are
   * those hidden in the calendar apps, whose events would not show.
   */
  fun calendars(): List<DeviceCalendar> {
    val columns =
      arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.CALENDAR_COLOR, Calendars.ACCOUNT_NAME, Calendars.IS_PRIMARY)
    val found = mutableListOf<DeviceCalendar>()
    resolver
      .query(
        Calendars.CONTENT_URI,
        columns,
        "${Calendars.CALENDAR_ACCESS_LEVEL} >= ? AND ${Calendars.SYNC_EVENTS} = 1 AND ${Calendars.VISIBLE} = 1",
        arrayOf(Calendars.CAL_ACCESS_CONTRIBUTOR.toString()),
        null,
      )
      ?.use { rows ->
        while (rows.moveToNext()) {
          found +=
            DeviceCalendar(
              id = rows.getLong(0),
              name = rows.getString(1).orEmpty(),
              color = rows.getInt(2),
              account = rows.getString(3).orEmpty(),
              primary = rows.getInt(4) == 1,
            )
        }
      }
    val accounts = found.map { it.account }.distinct()
    return found.sortedWith(compareBy<DeviceCalendar> { accounts.indexOf(it.account) }.thenBy(String.CASE_INSENSITIVE_ORDER) { it.name })
  }

  /**
   * The calendar picked first: [last], the one added to last, while it still takes events, else an
   * account's own, else the first; but none while 自動で反映 is on ([reflecting]), which writes
   * nowhere the person did not pick.
   */
  fun pickedFirst(calendars: List<DeviceCalendar>, last: Long?, reflecting: Boolean): DeviceCalendar? =
    calendars.find { it.id == last } ?: if (reflecting) null else calendars.find { it.primary } ?: calendars.firstOrNull()

  /**
   * The events Pochical put in for the days of [span] as [user]'s of their calendar [calendar], in
   * any calendar of the device that takes changes, each as it is there now: those adding again
   * replaces, and ポチカルで入れた〇月の予定を消す takes out. Found by the mark on a line of each one's
   * description, so they are found whichever device put them in. An event's hours are counted from
   * its mark's day's midnight by the clock, none for one all day on that day.
   */
  fun marked(span: Period, user: String, calendar: String): List<PutEvent<Long>> = marked(span, user, calendar, target = null)

  /** The events of [marked], of any of the user's calendars when [calendar] is none. */
  private fun marked(span: Period, user: String, calendar: String?, target: Long?): List<PutEvent<Long>> {
    // From the day before the first to two past the last, at midnight in UTC, which all-day events
    // keep: a night's event ends the day after it, and a timed one's start is the device's clock.
    val from = span.first.minusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    val to = span.last.plusDays(2).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    val found = mutableListOf<PutEvent<Long>>()
    resolver
      .query(
        Events.CONTENT_URI,
        arrayOf(Events._ID, Events.DESCRIPTION, Events.CALENDAR_ID, Events.TITLE, Events.DTSTART, Events.DTEND, Events.ALL_DAY),
        "${Events.DELETED} = 0 AND ${Events.CALENDAR_ACCESS_LEVEL} >= ? AND ${Events.DTSTART} >= ? AND ${Events.DTSTART} < ? AND " +
          "${Events.DESCRIPTION} LIKE ?",
        arrayOf(Calendars.CAL_ACCESS_CONTRIBUTOR.toString(), from.toString(), to.toString(), "%$SITE_DAY_LINKS%"),
        null,
      )
      ?.use { rows ->
        while (rows.moveToNext()) {
          val notes = rows.getString(1)
          val mark = EventMark.inNotes(notes) ?: continue
          if (mark.user != user || mark.day !in span || (calendar != null && mark.calendar != calendar)) continue
          // All-day events are kept at midnight in UTC, the others by the device's clock.
          val allDay = rows.getInt(6) == 1
          val zone = if (allDay) ZoneOffset.UTC else ZoneId.systemDefault()
          val start = minutes(mark.day, rows.getLong(4), zone)
          // The provider keeps an end (DTEND) for every event but a repeating one, which has a
          // DURATION instead: one made to repeat in a calendar app reads as ending at 0 here, says
          // something else than any shift, and is replaced once by one that does not repeat.
          val end = minutes(mark.day, rows.getLong(5), zone)
          val wholeDay = allDay && start == 0 && end == MINUTES_A_DAY
          val said = ShiftEvent(mark.day, rows.getString(3).orEmpty(), start.takeUnless { wholeDay }, end.takeUnless { wholeDay }, notes)
          found += PutEvent(rows.getLong(0), inTarget = rows.getLong(2) == target, said)
        }
      }
    return found
  }

  /**
   * Puts [events], each of the user's calendars' by its id, of the days of its own span, in the
   * device's [calendar], writing only what differs ([reflection]): of the events Pochical put in
   * for those days as [user]'s of each, from any calendar, one in [calendar] that says the same
   * stays and the others go, so days added again are never there twice, and another calendar's
   * are left. Every calendar's in one batch, which the provider writes whole or not at all; the
   * marks are read and the batch written under [writing], so two writes never both take out the
   * same events and both put theirs in. Without the calendar or its access ([NoCalendar]) nothing
   * is written.
   */
  suspend fun put(events: Map<String, CalendarEvents>, user: String, calendar: Long) = write {
    if (!allowed || calendars().none { it.id == calendar }) throw NoCalendar()
    val operations = ArrayList<ContentProviderOperation>()
    for ((of, wanted) in events) operations += putting(wanted.events, wanted.span, user, of, calendar)
    if (operations.isNotEmpty()) resolver.applyBatch(CalendarContract.AUTHORITY, operations)
    Unit
  }

  /** What putting in [events] of the user's calendar [of] writes, as [put] does. */
  private fun putting(events: List<ShiftEvent>, span: Period, user: String, of: String, calendar: Long): List<ContentProviderOperation> {
    val zone = ZoneId.systemDefault()
    val changes = reflection(events, user, of, marked(span, user, of, calendar))
    val operations = ArrayList<ContentProviderOperation>()
    changes.remove.mapTo(operations) { ContentProviderOperation.newDelete(eventUri(it)).build() }
    for (event in changes.add) {
      val start = event.start
      val end = event.end
      val mark = EventMark(event.day, user, of)
      val insert =
        ContentProviderOperation.newInsert(Events.CONTENT_URI)
          .withValue(Events.CALENDAR_ID, calendar)
          .withValue(Events.TITLE, event.title)
          .withValue(Events.DESCRIPTION, mark.appendedTo(event.notes))
      if (start != null && end != null) {
        // By the clock of the day, so a change to summer time moves nothing.
        insert
          .withValue(Events.DTSTART, at(event.day, start, zone))
          .withValue(Events.DTEND, at(event.day, end, zone))
          .withValue(Events.EVENT_TIMEZONE, zone.id)
      } else {
        // All day: from the day's midnight in UTC to the next's, as the provider keeps all-day events.
        insert
          .withValue(Events.ALL_DAY, 1)
          .withValue(Events.DTSTART, event.day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
          .withValue(Events.DTEND, event.day.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
          .withValue(Events.EVENT_TIMEZONE, ZoneOffset.UTC.id)
      }
      operations += insert.build()
    }
    return operations
  }

  /**
   * Takes out the events Pochical put in for the page as [user]'s of their calendar [of], or of any
   * with none, all at once or none, and says how many went.
   */
  suspend fun remove(page: Period, user: String, of: String?): Int = write {
    val old = marked(page, user, of, target = null)
    resolver.applyBatch(CalendarContract.AUTHORITY, old.mapTo(ArrayList()) { ContentProviderOperation.newDelete(eventUri(it.id)).build() })
    old.size
  }

  /** [millis] as minutes after the start of [day] by the clock of [zone], as [at] counts them. */
  private fun minutes(day: LocalDate, millis: Long, zone: ZoneId): Int =
    ChronoUnit.MINUTES.between(day.atStartOfDay(), Instant.ofEpochMilli(millis).atZone(zone).toLocalDateTime()).toInt()

  /** [work] off the main thread, one write to the device's calendars at a time, whoever asks. */
  private suspend fun <T> write(work: () -> T): T = writing.withLock { withContext(Dispatchers.IO) { work() } }

  private fun eventUri(id: Long) = Events.CONTENT_URI.buildUpon().appendPath(id.toString()).build()

  /** The clock time [minutes] after the start of [day], a day on past 24 hours, in [zone]. */
  private fun at(day: LocalDate, minutes: Int, zone: ZoneId): Long =
    day.atStartOfDay().plusMinutes(minutes.toLong()).atZone(zone).toInstant().toEpochMilli()

  /** The calendar to write to is gone or takes events no more, or the calendars' access was taken away. */
  class NoCalendar : Exception()

  companion object {
    private const val MINUTES_A_DAY = 24 * 60

    /** The device's calendars are one for the whole app: its writes to them go one at a time. */
    private val writing = Mutex()

    /** What the calendar's full access is on Android: reading to list them and find its own, writing to put them in. */
    val PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
  }
}

/**
 * One of the person's calendars' events of the days of [span], its own pages' (spec/calendar.md,
 * The shift period): what [DeviceCalendars.put] keeps of it.
 */
data class CalendarEvents(val span: Period, val events: List<ShiftEvent>)
