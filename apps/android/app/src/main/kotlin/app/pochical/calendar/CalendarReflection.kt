package app.pochical.calendar

import android.util.Log
import app.pochical.kit.CalendarAdd
import app.pochical.kit.CalendarId
import app.pochical.kit.DeviceSettings
import app.pochical.kit.OwnCalendar as KitCalendar
import app.pochical.kit.Period
import app.pochical.kit.ShiftPeriod
import app.pochical.kit.ShownDay
import app.pochical.kit.reflected
import app.pochical.kit.shiftEvents
import app.pochical.kit.shown
import java.time.LocalDate
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * What 端末カレンダーに追加 puts in from the days of [page] as [putting] has it: the patterns to pick
 * from and those picked, the events, and which switches would put something in, worked out once
 * for each. No memo goes in when not [withNotes]: the dates' go in once, with the first of several
 * calendars (spec/calendar.md, Reflecting automatically).
 */
internal class Adding(calendar: OwnCalendar, page: Period, putting: CalendarAdd, withNotes: Boolean = true) {
  private val rows = calendar.patterns.map { it.row }
  private val shownDays = calendar.shown(page.first, page.last)

  /** The patterns to pick from: those in use, and one left that still shows on the page. */
  val listed: List<Pattern> = calendar.patterns.filter { pattern -> !pattern.archived || shownDays.values.any { it.shift == pattern.id } }

  val picked: Set<String> = putting.shown(calendar.id.id, rows)

  private val memos = page.days.mapNotNull { day -> calendar.note(day)?.takeIf { it.isNotEmpty() }?.let { day to it } }.toMap()

  private val people: Map<LocalDate, List<String>> =
    calendar.coworkers.associate { it.id to it.name }.let { names ->
      shownDays.mapNotNull { (day, entry) -> entry.people.mapNotNull(names::get).takeIf { it.isNotEmpty() }?.let { day to it } }.toMap()
    }

  val events =
    shiftEvents(
      page,
      shownDays.mapValues { (_, entry) -> ShownDay(entry.shift, entry.start, entry.end) },
      rows.associateBy { it.id },
      picked,
      if (putting.notes && withNotes) memos else emptyMap(),
      if (putting.people) people else emptyMap(),
    )

  // A switch only when it would put something in: a memo goes in any day, those on a day only in its shift's event.
  val offersNotes = memos.isNotEmpty()
  val offersPeople = people.keys.any { shownDays[it]?.shift in picked }
}

/**
 * 自動で反映 (spec/calendar.md, Reflecting automatically; iOS's CalendarReflection): while it is on,
 * the days from today's page through the pages ahead of each of the person's calendars whose
 * 端末カレンダーに追加 is on are kept in the device's calendar, written
 * anew whenever what would be put in changes, the days, patterns and orders, sync's changes among
 * them, and what 端末カレンダーに追加 is set to put in, and each time the app comes to the front, as
 * the reminders' alarms are set. Only what differs is written ([DeviceCalendars.put]). Without the
 * calendar or its access nothing is written, and the page says so.
 */
class CalendarReflection(
  private val calendars: DeviceCalendars,
  /**
   * The person's calendars whose 端末カレンダーに追加 is on, by id, with the user they are of, read
   * together ([ownedCalendars]), so one user's days never go in under another's mark while the
   * account changes.
   */
  private val own: Flow<Pair<String, Map<String, KitCalendar>>>,
  private val settings: Flow<DeviceSettings>,
  private val change: ((DeviceSettings) -> DeviceSettings) -> Unit,
  private val scope: CoroutineScope,
  private val today: () -> LocalDate = LocalDate::now,
) {
  /** How many times the app came to the front: each reads the day and the calendar again. */
  private val fronts = MutableStateFlow(0)

  /**
   * Follows what is put in, as the app starts. A calendar with no patterns holds nothing of the
   * person's to go by, as one erased and not yet synced again: of it, or while the database is no
   * one's, nothing is written, so what was put in stays. A calendar whose switch is turned off, or
   * that is deleted, is left as turning 自動で反映 off leaves it.
   */
  fun start() {
    scope.launch {
      combine(own, settings, fronts) { (user, calendars), device, front ->
          val target = device.deviceCalendar
          if (!device.calendarReflects || target == null || user.isEmpty()) return@combine null
          val holding = calendars.filterValues { it.patterns.isNotEmpty() }
          val events =
            holding
              .mapValues { (id, calendar) ->
                // Each calendar's own pages, a month or its シフトの期間.
                val span = calendar.period(device.accountPeriod).reflected(today())
                CalendarEvents(span, Adding(SyncedDays.Synced(CalendarId.Own(id), calendar), span, device.calendarAdd, withNotes = id == holding.keys.first()).events)
              }
          // What the user before may have kept: every calendar's days, by the month for none.
          val spans = events.values.map { it.span } + ShiftPeriod().reflected(today())
          val covered = Period(spans.minOf { it.first }, spans.maxOf { it.last })
          Wanted(events, covered, user, target, device.calendarReflectedBy, front)
        }
        .distinctUntilChanged()
        .collectLatest { wanted -> if (wanted != null) reflect(wanted) }
    }
  }

  /** The app came to the front. */
  fun foreground() {
    fronts.update { it + 1 }
  }

  private suspend fun reflect(wanted: Wanted) {
    try {
      calendars.put(wanted.events, wanted.user, wanted.target)
      // The device was another user's when it last reflected: theirs go from the days kept, which
      // would else show each day twice.
      if (wanted.before != null && wanted.before != wanted.user) calendars.remove(wanted.covered, wanted.before, of = null)
      if (wanted.before != wanted.user) change { it.copy(calendarReflectedBy = wanted.user) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // Tried again with the next change, or as the app next comes to the front.
      Log.w("PochicalCalendarAdd", "The days were not reflected: $e")
    }
  }

  private data class Wanted(
    /** Each calendar's events of its own span, by its id. */
    val events: Map<String, CalendarEvents>,
    /** The days of every calendar's span together. */
    val covered: Period,
    val user: String,
    val target: Long,
    /** The user whose days were last kept. */
    val before: String?,
    val front: Int,
  )
}
