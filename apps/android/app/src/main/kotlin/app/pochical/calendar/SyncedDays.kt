package app.pochical.calendar

import android.util.Log
import app.pochical.ReviewPrompt
import app.pochical.kit.AppDatabase
import app.pochical.kit.Blanks
import app.pochical.kit.CalendarId
import app.pochical.kit.CalendarMoves
import app.pochical.kit.Editors
import app.pochical.kit.KeptCalendar
import app.pochical.design.PlanSet
import app.pochical.design.ReadyPatterns
import app.pochical.kit.FirstJob
import app.pochical.kit.calendarsChecked
import app.pochical.kit.calendarsTogether
import app.pochical.kit.fixedCalendar
import app.pochical.kit.own
import app.pochical.kit.ownedCalendars
import app.pochical.kit.OwnCalendar as KitCalendar
import app.pochical.kit.OwnEdits
import app.pochical.kit.PageSummary
import app.pochical.kit.PatternRefusal
import app.pochical.kit.PatternRow
import app.pochical.kit.Reminder
import app.pochical.kit.ReminderFiring
import app.pochical.kit.RepeatOrder
import app.pochical.kit.ShiftPeriod
import app.pochical.kit.ShownDay
import app.pochical.kit.daysShowing
import app.pochical.kit.moves
import app.pochical.kit.newId
import app.pochical.kit.nextDayOff
import app.pochical.kit.ownCalendar
import app.pochical.kit.readyCopies
import app.pochical.kit.summary
import app.pochical.kit.time
import app.pochical.v1.DayField
import app.pochical.v1.pattern
import java.time.LocalDate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * The person's days as the device keeps them (:kit): the calendars [picked] of those of [kept] on
 * home, the first of them while none is picked or all those picked are gone
 * (spec/vectors/calendars.json, together), read from its database whenever sync or an edit changes
 * them, and edited through its outbox, which sends them to the server and the person's other devices.
 * [pick] changes the calendars picked, kept on the device.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class SyncedDays(
  private val database: AppDatabase,
  private val edits: OwnEdits,
  kept: Flow<List<KeptCalendar>>,
  picked: Flow<List<CalendarId>?>,
  private val pick: ((List<CalendarId>?) -> List<CalendarId>) -> Unit,
  scope: CoroutineScope,
) : OwnDays {
  private val unread = Synced(CalendarId.original, KitCalendar.empty)

  /** Those [picked] as they are now, one whose owner changed its new owner's (spec/calendar.md, Changing its owner). */
  private fun together(calendars: List<CalendarId>, picked: List<CalendarId>?, moves: CalendarMoves?) =
    calendarsTogether(if (moves == null) picked else picked?.let { moves.followed(it, calendars) }, calendars)

  private val moves = database.moves().stateIn(scope, SharingStarted.Eagerly, null)

  override val calendars: StateFlow<List<KeptCalendar>> = kept.stateIn(scope, SharingStarted.Eagerly, emptyList())

  override val shown: StateFlow<List<OwnCalendar>> =
    combine(kept, picked, database.moves()) { calendars, ids, moves -> together(calendars.home, ids, moves) }
      .distinctUntilChanged()
      .flatMapLatest { ids -> combine(ids.map(::calendar)) { it.asList() } }
      .stateIn(scope, SharingStarted.Lazily, listOf(unread))

  override val calendar: StateFlow<OwnCalendar> = shown.map { it.first() }.stateIn(scope, SharingStarted.Lazily, unread)

  override val holdsPatterns: StateFlow<Boolean?> = database.values().hasPatterns().stateIn(scope, SharingStarted.Eagerly, null)

  override val reminded: StateFlow<List<OwnCalendar>> =
    database
      .ownedCalendars { it.reminds }
      .map { (_, calendars) -> calendars.map { (id, calendar) -> Synced(CalendarId.Own(id), calendar) } }
      .stateIn(scope, SharingStarted.Lazily, emptyList())

  override suspend fun awaitRead() {
    calendar.first { it !== unread }
    holdsPatterns.first { it != null }
  }

  // One at a time in the order they were made: each reads the day as the one before left it.
  private val writes = Channel<suspend () -> Unit>(Channel.UNLIMITED)

  init {
    // Picked anew as what it is now: the group that says where it went may be left.
    scope.launch {
      combine(kept, picked, database.moves()) { calendars, ids, moves -> ids?.let { it to moves.followed(it, calendars.map(KeptCalendar::id)) } }
        .collect { found -> if (found != null && found.first != found.second && found.first.size == found.second.size) pick { found.second } }
    }
    scope.launch {
      for (write in writes) {
        try {
          write()
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          // Not kept: said to the review prompt, which waits (spec/review.md), and the next goes on.
          Log.w("PochicalDays", "A day's edit was not kept: $e")
          ReviewPrompt.troubled = true
        }
      }
    }
  }

  private val edited = MutableStateFlow(0)
  override val dayEdits: StateFlow<Int> = edited.asStateFlow()

  /**
   * The calendars a shift was put on the days of since the last finish of entering, which says so to
   * the groups: the person's own together, as one finish is of them all, and each of others' by itself.
   * Read and written in the writes' turn alone. Lost with the process, the server says the days by
   * themselves a while after their last change (spec/chat.md, Shifts changed: When).
   */
  private val unfinished = LinkedHashSet<CalendarId>()

  private fun entered(calendar: CalendarId) {
    if (calendar is CalendarId.Others || unfinished.none { it is CalendarId.Own }) unfinished += calendar
  }

  override fun set(calendar: CalendarId, day: LocalDate, entry: DayEntry?) {
    // No memo in the entry keeps the day's.
    val set = entry?.let { ShownDay(it.shift, it.start, it.end, people = it.people) }
    writes.trySend {
      edits.setDays(calendar, mapOf(day to set))
      entered(calendar)
    }
    edited.update { it + 1 }
  }

  override fun enter(calendar: CalendarId, day: LocalDate, shift: String?) {
    writes.trySend {
      edits.enter(calendar, shift, day)
      entered(calendar)
    }
    edited.update { it + 1 }
  }

  override fun fill(calendar: CalendarId, days: List<LocalDate>, shift: String) {
    writes.trySend {
      edits.fill(calendar, days, shift)
      entered(calendar)
    }
    edited.update { it + 1 }
  }

  override fun setBlanks(id: CalendarId, blanks: Blanks) {
    writes.trySend { edits.setBlanks(id, blanks) }
  }

  override fun show(id: CalendarId) = pick { listOf(id) }

  override fun check(id: CalendarId) {
    val all = calendars.value.home
    pick { picked -> calendarsChecked(id, together(all, picked, moves.value), all) }
  }

  override fun calendar(id: CalendarId): Flow<OwnCalendar> = database.ownCalendar(id).map { Synced(id, it) }

  /** The calendars once read, never none: the last of them is never deleted. */
  private suspend fun keptCalendars(): List<KeptCalendar> = calendars.first { it.isNotEmpty() }

  override suspend fun showKept(id: CalendarId?): OwnCalendar =
    showing(id?.takeIf { it in keptCalendars().home } ?: calendar.first { it !== unread }.id)

  override suspend fun fixed(): OwnCalendar = calendar(fixedCalendar(keptCalendars().own)).first()

  /** Shows the calendar [id] alone, and gives it once it is the one shown and read. */
  private suspend fun showing(id: CalendarId): OwnCalendar {
    show(id)
    return shown.mapNotNull { it.singleOrNull() }.first { it !== unread && it.id == id }
  }

  override suspend fun addCalendar(name: String, planSet: PlanSet): Boolean = made(inTurn { edits.makeCalendar(name, planSet) })

  override suspend fun addCalendar(name: String, ids: List<String>, sequence: List<String>, anchor: LocalDate, period: ShiftPeriod?): Boolean =
    made(inTurn { edits.makeCalendar(name, job = FirstJob(readyCopies(ids), sequence, anchor, LocalDate.now(), holidayCountry(), period)) })

  /** Shows the calendar just made alone, if one was. */
  private fun made(id: CalendarId?): Boolean {
    id?.let(::show)
    return id != null
  }

  override fun renameCalendar(id: CalendarId, name: String) {
    writes.trySend { edits.renameCalendar(id, name) }
  }

  override fun setReminds(id: CalendarId, on: Boolean) {
    writes.trySend { edits.setReminds(id, on) }
  }

  override fun setAddsToDeviceCalendar(id: CalendarId, on: Boolean) {
    writes.trySend { edits.setAddsToDeviceCalendar(id, on) }
  }

  override fun setPeriod(id: CalendarId, period: ShiftPeriod) {
    writes.trySend { edits.setPeriod(id, period) }
  }

  override fun setShown(group: String, id: CalendarId, on: Boolean) {
    writes.trySend { edits.setShown(group, id, on) }
  }

  override fun setTells(group: String, id: CalendarId, on: Boolean) {
    writes.trySend { edits.setTells(group, id, on) }
  }

  override fun setEditors(group: String, id: CalendarId, editors: Editors) {
    writes.trySend { edits.setEditors(group, id, editors) }
  }

  override fun setOffHome(id: CalendarId, off: Boolean) {
    writes.trySend { edits.setOffHome(id, off) }
  }

  override fun orderCalendars(ids: List<CalendarId>) {
    writes.trySend { edits.orderCalendars(ids) }
  }

  override fun deleteCalendar(id: CalendarId) {
    writes.trySend { edits.deleteCalendar(id) }
  }

  override fun finishEntering() {
    writes.trySend { finish() }
  }

  /** Says the person finished entering, on their device's today, when they changed their days since the last time. */
  private suspend fun finish() {
    for (calendar in unfinished) edits.finishEntering(calendar)
    unfinished.clear()
  }

  override suspend fun shownOnceWritten(calendar: CalendarId, from: LocalDate, through: LocalDate): Set<LocalDate> =
    inTurn { database.ownCalendar(calendar).first().shown(from, through).keys }

  override suspend fun savePattern(calendar: CalendarId, pattern: Pattern): PatternRefusal? = inTurn { edits.savePattern(calendar, pattern.id, pattern.wire) }

  override suspend fun deletePattern(calendar: CalendarId, id: String): PatternRefusal? = inTurn { edits.deletePattern(calendar, id) }

  override fun orderPatterns(calendar: CalendarId, ids: List<String>) {
    writes.trySend { edits.orderPatterns(calendar, ids) }
  }

  override suspend fun daysShowing(calendar: CalendarId, id: String): Int = inTurn { database.daysShowing(calendar, id) }

  override suspend fun putOrder(calendar: CalendarId, order: RepeatOrder) = inTurn { edits.putOrder(calendar, order) }

  override suspend fun moveOrder(calendar: CalendarId, from: LocalDate, to: LocalDate): Boolean = inTurn { edits.moveOrder(calendar, from, to) }

  override suspend fun removeOrder(calendar: CalendarId, start: LocalDate) = inTurn { edits.removeOrder(calendar, start) }

  override suspend fun setHolidaysOff(calendar: CalendarId, on: Boolean, picked: String?, start: LocalDate) =
    inTurn { edits.setHolidaysOff(calendar, on, picked, start) }

  override suspend fun begin(calendar: CalendarId, ids: List<String>, sequence: List<String>, anchor: LocalDate, period: ShiftPeriod?) = inTurn {
    edits.begin(calendar, readyCopies(ids), sequence, anchor, LocalDate.now(), holidayCountry(), period)
  }

  override suspend fun changeJob(calendar: CalendarId, ids: List<String>, sequence: List<String>, start: LocalDate, anchor: LocalDate, period: ShiftPeriod?): Boolean =
    inTurn { edits.changeJob(calendar, readyCopies(ids), sequence, start, anchor, holidayCountry(), period) }

  /** What [work] gives once every write before it is done, in the writes' turn. */
  private suspend fun <T> inTurn(work: suspend () -> T): T {
    val done = CompletableDeferred<T>()
    writes.send {
      // One not done is the caller's to hear too, never left waiting.
      try {
        done.complete(work())
      } catch (e: Throwable) {
        done.completeExceptionally(e)
        throw e
      }
    }
    return done.await()
  }

  override fun setNote(day: LocalDate, note: String) {
    writes.trySend { edits.setNote(day.toString(), note.ifEmpty { null }) }
    edited.update { it + 1 }
  }

  override fun addCoworker(name: String): Coworker {
    val coworker = Coworker(newId(), name)
    writes.trySend { edits.addCoworker(name, coworker.id) }
    return coworker
  }

  override fun renameCoworker(id: String, name: String) {
    writes.trySend { edits.renameCoworker(id, name) }
  }

  override fun deleteCoworker(id: String) {
    writes.trySend { edits.deleteCoworker(id) }
  }

  override fun orderCoworkers(ids: List<String>) {
    writes.trySend { edits.orderCoworkers(ids) }
  }

  internal class Synced(override val id: CalendarId, private val own: KitCalendar) : OwnCalendar {
    override val patterns = own.patterns.map { it.pattern }
    override val coworkers = own.coworkers.map { Coworker(it.id, it.name) }

    override fun shown(from: LocalDate, through: LocalDate): Map<LocalDate, DayEntry> =
      own.shown(from, through).mapValues { (_, day) -> DayEntry(day.shift, day.start, day.end, day.people.orEmpty()) }

    override fun summary(first: LocalDate, last: LocalDate): PageSummary = own.summary(first, last)

    override val blanks: Blanks
      get() = own.blanks

    override fun period(account: ShiftPeriod): ShiftPeriod = own.period(account)

    override fun blank(day: LocalDate): Blanks = own.blank(day)

    override fun nextDayOff(today: LocalDate): LocalDate = own.nextDayOff(today)

    override fun note(day: LocalDate): String? = own.note(day)

    override fun nextDay(shift: String): String? = own.nextDay(shift)

    override val orders: List<RepeatOrder>
      get() = own.orders

    override fun hasOwnShift(day: LocalDate): Boolean = own.hasOwnShift(day)

    override fun firings(reminder: Reminder, from: LocalDate, through: LocalDate): List<ReminderFiring> =
      reminder.firings(id.id, own, from, through)
  }
}

/** Those of the calendars on home, which the calendar menu lists and the page shows. */
internal val List<KeptCalendar>.home: List<CalendarId>
  get() = filter { it.onHome }.map { it.id }

/** The pattern as the wire carries it. */
private val Pattern.wire
  get() = pattern {
    name = this@wire.name
    emoji = this@wire.emoji
    symbol = this@wire.symbol
    icon = this@wire.icon
    color = this@wire.color
    this@wire.time?.let { time ->
      start = time.start
      end = time.end
    }
    countsAsOff = this@wire.countsAsOff
    this@wire.nextDay?.let { nextDay = it }
    archived = this@wire.archived
  }

/** The pattern as :kit holds it. */
internal val Pattern.row: PatternRow
  get() = PatternRow(id, name, emoji, symbol, icon, color, time?.start, time?.end, countsAsOff, nextDay, archived)

/** The pattern as the screens draw it. */
internal val PatternRow.pattern: Pattern
  get() =
    Pattern(
      id = id,
      name = name,
      icon = icon,
      emoji = emoji,
      symbol = symbol,
      color = color,
      time = time,
      countsAsOff = countsAsOff,
      nextDay = nextDay,
      archived = archived,
    )
