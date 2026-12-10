package app.pochical.kit

import app.pochical.design.PlanSet
import app.pochical.v1.Calendar
import app.pochical.v1.CalendarShare
import app.pochical.v1.Change
import app.pochical.v1.DayField
import app.pochical.v1.Pattern
import app.pochical.v1.calendarOrder
import app.pochical.v1.calendarShare
import app.pochical.v1.calendarValue
import app.pochical.v1.change
import app.pochical.v1.coworkerOrder
import app.pochical.v1.coworkerValue
import app.pochical.v1.dayValue
import app.pochical.v1.entryFinished
import app.pochical.v1.patternOrder
import app.pochical.v1.patternValue
import app.pochical.v1.preferenceValue
import app.pochical.v1.repeatOrders
import com.google.protobuf.ByteString
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID

/**
 * The person's edits of their own values, each stamped with the device's next clock and kept in
 * the outbox in the same transaction as it shows (spec/sync-protocol.md, Outbox), whether a socket
 * is open or not: the user's socket sends it once it is. A day, a pattern or the orders is edited in
 * the calendar named with it (spec/sync-protocol.md, Calendars).
 */
class OwnEdits(private val database: AppDatabase, private val now: () -> Long = System::currentTimeMillis) {
  /**
   * Sets one field of a day but its memo ([setNote]), or clears it with null; nothing when it
   * already shows that, or when the server would refuse it (spec/vectors/fits.json, dayField).
   */
  suspend fun setDay(calendar: String, date: String, field: DayField, value: String?) = writeIn(calendar) {
    if (!fitsDayField(field, value)) return@writeIn
    val shown = day(calendar, date)
    val current =
      when (field) {
        DayField.DAY_FIELD_PATTERN -> shown?.pattern
        DayField.DAY_FIELD_START -> shown?.start
        DayField.DAY_FIELD_END -> shown?.end
        DayField.DAY_FIELD_PEOPLE -> shown?.people
        else -> throw IllegalArgumentException("No day field $field")
      }
    if (current == value) return@writeIn
    val clock = nextClock(now())
    edit(change {
      day = dayValue {
        calendarId = calendar
        this.date = date
        this.field = field
        if (value != null) this.value = value
        hlc = clock
      }
    })
  }

  /**
   * Sets a date's memo, or clears it with null, whichever calendars the person keeps
   * (spec/shift-patterns.md, A day's memo); nothing when it already says that, or when the server
   * would refuse it.
   */
  suspend fun setNote(date: String, note: String?) = database.write {
    if (!fitsDayField(DayField.DAY_FIELD_NOTE, note) || day(ORIGINAL_CALENDAR, date)?.note == note) return@write
    val clock = nextClock(now())
    edit(change {
      day = dayValue {
        // Kept as the "" calendar's, which a value names unset.
        this.date = date
        field = DayField.DAY_FIELD_NOTE
        if (note != null) value = note
        hlc = clock
      }
    })
  }

  /**
   * Sets the days in [edits] to show what they say, or nothing (null), as a day's detail does
   * (iOS OwnValues.set): each field whose own value changes is an edit of its own, and only what
   * differs from the repeating orders is kept as the person's (spec/vectors/own-days.json). A field
   * the server would refuse keeps every day as it was.
   */
  suspend fun setDays(calendar: String, edits: Map<LocalDate, ShownDay?>) = writeIn(calendar) {
    val first = edits.keys.minOrNull() ?: return@writeIn
    setShown(calendar, edits, ownCalendar(calendar, first, edits.keys.max()))
  }

  /**
   * Enters [shift] on [day], or clears it with null, as a key of ポチポチ入力's tray does: a pattern
   * with a next day fills the day after too (spec/vectors/entering.json, enter).
   */
  suspend fun enter(calendar: String, shift: String?, day: LocalDate) = writeIn(calendar) {
    val next = day.plusDays(1)
    val own = ownCalendar(calendar, day, next)
    val shown = own.shown(day, next)
    val entered = enteringShift(shift, day, shown, own::nextDay)
    setShown(calendar, listOf(day, next).filter { entered[it] != shown[it] }.associateWith { entered[it] }, own)
  }

  /**
   * Says the person finished entering their days, on today by the edits' clock (spec/chat.md,
   * Shifts changed): kept in the outbox after the day edits before it, so the user's socket sends it
   * after them, and their groups compare their days then. Not a value of theirs: nothing shows it,
   * and it is sent once.
   */
  suspend fun finishEntering() = database.write { finish() }

  private suspend fun SyncDao.finish() {
    val today = Instant.ofEpochMilli(now()).atZone(ZoneId.systemDefault()).toLocalDate()
    val opId = newId()
    insert(OutboxEdit(opId = opId, key = "$ENTRY_FINISHED/$opId", change = change { entryFinished = entryFinished { this.today = today.toString() } }.toByteArray(), clearFrom = null))
  }

  /** Puts [shift] on each of [days], as filling the blanks 完了 asks about does. */
  suspend fun fill(calendar: String, days: List<LocalDate>, shift: String) = writeIn(calendar) {
    val first = days.minOrNull() ?: return@writeIn
    setShown(calendar, days.associateWith { ShownDay(shift) }, ownCalendar(calendar, first, days.max()))
  }

  private suspend fun SyncDao.setShown(calendar: String, edits: Map<LocalDate, ShownDay?>, own: OwnCalendar) {
    if (edits.isEmpty()) return
    val edited = editedOwnDays(own.own, own.planned(edits.keys.min(), edits.keys.max()), edits)
    val changes = edits.keys.sorted().flatMap { day -> changedFields(own.own[day], edited[day]).map { (field, value) -> Triple(day, field, value) } }
    if (!changes.all { (_, field, value) -> fitsDayField(field, value) }) return
    for ((day, field, value) in changes) {
      val clock = nextClock(now())
      edit(change {
        this.day = dayValue {
          calendarId = calendar
          date = day.toString()
          this.field = field
          if (value != null) this.value = value
          hlc = clock
        }
      })
    }
  }

  /**
   * Keeps [pattern] as it is now; a new one goes at the end of the order. One the server would
   * refuse, or archiving one a repeating order in use or to come still has, is refused, and nothing
   * is written.
   */
  suspend fun savePattern(calendar: String, id: String, pattern: Pattern): PatternRefusal? = writeIn(calendar, null) {
    // Asked before the edit shows it.
    val saved = pattern(calendar, id)
    // A new one joins the order, which takes SyncLimits.patterns at most.
    val ids = patternIds(calendar)
    if (!fitsPattern(pattern.row(id, calendar)) || (saved == null && !fitsPatternOrder(ids + id))) return@writeIn PatternRefusal.Unfit
    if (pattern.archived && refusesArchiving(id, saved?.archived == true, repeatOrders(calendar).map { it.order })) {
      return@writeIn PatternRefusal.Repeating
    }
    putPattern(calendar, id, pattern)
    if (saved == null) orderPatterns(calendar, ids - id + id)
    null
  }

  /**
   * Deletes a pattern: it goes from the list and its order, kept as a tombstone, and nothing that
   * names it changes (spec/sync-protocol.md, Deleted values). One a repeating order in use or to
   * come still has is refused, and nothing is written.
   */
  suspend fun deletePattern(calendar: String, id: String): PatternRefusal? = writeIn(calendar, null) {
    if (repeats(id, repeatOrders(calendar).map { it.order })) return@writeIn PatternRefusal.Repeating
    putPattern(calendar, id, null)
    orderPatterns(calendar, patternIds(calendar) - id)
    null
  }

  /** Puts the patterns in this order; nothing for one the server would refuse (spec/vectors/fits.json, patternOrder). */
  suspend fun orderPatterns(calendar: String, ids: List<String>) = writeIn(calendar) { if (fitsPatternOrder(ids)) orderPatterns(calendar, ids) }

  /**
   * The repeating orders from now on, whole. A new job's order gives its start as [clearFrom], and
   * takes back the days' own shifts and times from there set before it (spec/sync-protocol.md,
   * Repeating orders).
   */
  suspend fun setRepeatOrders(calendar: String, orders: List<RepeatOrder>, clearFrom: String? = null) = writeIn(calendar) {
    writeOrders(calendar, orders, clearFrom)
  }

  /**
   * 繰り返し's periods: [order] put in on its start among the others, in place of one that started
   * that day, the rest kept. The days the person entered stay over it.
   */
  suspend fun putOrder(calendar: String, order: RepeatOrder) = writeIn(calendar) {
    writeOrders(calendar, ordersPutting(repeatOrders(calendar).map { it.order }, order))
  }

  /**
   * Moves the period starting on [from] to start on [to], its first shift staying on the day it fell
   * on. A start not between those of the periods before and after it is refused, false, and nothing
   * is written, so no period runs over another.
   */
  suspend fun moveOrder(calendar: String, from: LocalDate, to: LocalDate): Boolean = writeIn(calendar, false) {
    val orders = repeatOrders(calendar).map { it.order }
    val index = orders.indexOfFirst { it.start == from }
    if (index < 0 || !startFits(orders, index, to)) return@writeIn false
    val order = orders[index]
    if (to != from) writeOrders(calendar, ordersPutting(orders, order.copy(start = to, anchor = order.anchor ?: order.start), replacing = from))
    true
  }

  /** Takes out the period starting on [start], the one before running on. */
  suspend fun removeOrder(calendar: String, start: LocalDate) = writeIn(calendar) {
    writeOrders(calendar, ordersRemoving(repeatOrders(calendar).map { it.order }, start))
  }

  /**
   * Turns 祝日は休みにする on or off for the period starting on [start], holidays taking the pattern
   * [holidaySetting] gives; with none in use that counts as off it cannot be turned on, but it can
   * always be turned off (spec/shift-patterns.md, Holidays).
   */
  suspend fun setHolidaysOff(calendar: String, on: Boolean, picked: String? = null, start: LocalDate) = writeIn(calendar) {
    val orders = repeatOrders(calendar).map { it.order }
    val order = orders.find { it.start == start } ?: return@writeIn
    val daysOff = patterns(calendar).filter { it.countsAsOff && !it.archived }.map { it.id }
    val setting = holidaySetting(daysOff, order.holidaysOff, order.holidayShift, picked)
    if (on && !order.holidaysOff && !setting.canTurnOn) return@writeIn
    // Turned off, it keeps the pattern holidays took, so turned on again it takes it again.
    val changed = order.copy(holidaysOff = on, holidayShift = setting.shift ?: order.holidayShift)
    writeOrders(calendar, ordersPutting(orders, changed))
  }

  /**
   * 新しい仕事にする (spec/shift-patterns.md, Changing jobs): [incoming] take over the patterns from
   * [start], a pattern of the person's still on a day before it staying after them, archived; and
   * [sequence] repeats from [start] counted from [anchor], taking the days from there back from the
   * person's own. An empty sequence ends repeating there; a roster's [period], when asked, becomes
   * the calendar's シフトの期間. Patterns or orders past what the server takes, the new job's with
   * those kept for the days before it, write nothing: false.
   */
  suspend fun changeJob(
    calendar: String,
    incoming: List<PatternRow>,
    sequence: List<String>,
    start: LocalDate,
    anchor: LocalDate,
    holidayCountry: String,
    period: ShiftPeriod? = null,
  ): Boolean = writeIn(calendar, false) {
    takeJob(calendar, incoming, sequence, start, anchor, holidayCountry, repeating = true) && keptPeriod(calendar, period)
  }

  /**
   * はじめの設定 (spec/shift-patterns.md, The first run), as iOS's `OwnValues.begin`: [incoming]
   * become the person's patterns, and [sequence], when there is one, repeats counted from [anchor],
   * from the month before [today]'s or from [anchor] when that is earlier, so the days just past
   * show it too. A roster's work, with no sequence, sets no order, and its [period], when asked,
   * becomes the calendar's シフトの期間.
   */
  suspend fun begin(
    calendar: String,
    incoming: List<PatternRow>,
    sequence: List<String>,
    anchor: LocalDate,
    today: LocalDate,
    holidayCountry: String,
    period: ShiftPeriod? = null,
  ): Unit = writeIn(calendar) { begin(calendar, FirstJob(incoming, sequence, anchor, today, holidayCountry, period)) }

  /** [job] taken as はじめの設定 takes it, into [calendar]; false when the server would refuse it. */
  private suspend fun SyncDao.begin(calendar: String, job: FirstJob): Boolean {
    val start = minOf(job.anchor, job.today.withDayOfMonth(1).minusMonths(1))
    return takeJob(calendar, job.incoming, job.sequence, start, job.anchor, job.holidayCountry, repeating = job.sequence.isNotEmpty()) &&
      keptPeriod(calendar, job.period)
  }

  /** The calendar's シフトの期間 set to [period] when a job asked it, as the job's last step: true. */
  private suspend fun SyncDao.keptPeriod(calendar: String, period: ShiftPeriod?): Boolean {
    period?.let { editCalendar(calendar) { value -> value.setPeriodStartDay(it.start) } }
    return true
  }

  /**
   * [incoming] take over the patterns from [start], a pattern of the person's still on a day before
   * it staying after them; with [repeating], the job's sequence repeats from [start] counted from
   * [anchor], and an empty one ends repeating there. Patterns or orders the server would refuse
   * (spec/vectors/fits.json, patternOrder and repeatOrders) write nothing: false.
   */
  private suspend fun SyncDao.takeJob(
    calendar: String,
    incoming: List<PatternRow>,
    sequence: List<String>,
    start: LocalDate,
    anchor: LocalDate,
    holidayCountry: String,
    repeating: Boolean,
  ): Boolean {
    val own = patterns(calendar)
    val shownBefore = shownSoFar(calendar, through = start.minusDays(1)).mapTo(HashSet()) { it.shift }
    val job = patternsForJob(own, incoming, sequence, usedBefore = shownBefore::contains, newId = ::newId)
    val orders = ordersAdding(repeatOrders(calendar).map { it.order }, jobOrder(job, start, anchor, holidayCountry))
    if (!fitsPatternOrder(job.patterns.map { it.id }) || (repeating && !fitsRepeatOrders(orders))) return false
    val kept = job.patterns.mapTo(HashSet()) { it.id }
    for (pattern in own) if (pattern.id !in kept) putPattern(calendar, pattern.id, null)
    // Compared as rows of this calendar, as the patterns read from it are.
    for (pattern in job.patterns) if (pattern.copy(calendarId = calendar) !in own) putPattern(calendar, pattern.id, pattern.wire)
    orderPatterns(calendar, job.patterns.map { it.id })
    if (repeating) writeOrders(calendar, orders, clearFrom = start.toString())
    return true
  }

  /** The job's sequence from [start] counted from [anchor], holidays off as its days suggest. */
  private fun jobOrder(job: NewJob, start: LocalDate, anchor: LocalDate, holidayCountry: String): RepeatOrder {
    val byId = job.patterns.associateBy { it.id }
    val offShift = holidayShift(job.patterns.filter { it.countsAsOff && !it.archived }.map { it.id })
    val holidaysOff = offShift != null && holidaysOffByDefault(job.sequence, anchor) { byId[it]?.countsAsOff == true }
    return RepeatOrder(job.sequence, start, anchor, holidaysOff, offShift.takeIf { holidaysOff }, holidayCountry)
  }

  /**
   * The orders as one value; from [clearFrom], the days give their own shifts and times back to them.
   * A timeline the server would refuse (spec/vectors/fits.json, repeatOrders) writes nothing.
   */
  private suspend fun SyncDao.writeOrders(calendar: String, orders: List<RepeatOrder>, clearFrom: String? = null) {
    if (!fitsRepeatOrders(orders)) return
    val clock = nextClock(now())
    edit(change {
      repeatOrders = repeatOrders {
        calendarId = calendar
        this.orders += orders.map { it.wire }
        hlc = clock
      }
    }, clearFrom)
    // Saved whole, so entering ends with it (spec/chat.md, Shifts changed).
    finish()
  }

  /** Keeps [pattern] under [id] in [calendar], or deletes it with null, kept as a tombstone. */
  private suspend fun SyncDao.putPattern(calendar: String, id: String, pattern: Pattern?) {
    val clock = nextClock(now())
    edit(change {
      this.pattern = patternValue {
        calendarId = calendar
        this.id = id
        if (pattern != null) this.pattern = pattern
        hlc = clock
      }
    })
  }

  /**
   * Adds someone to 一緒に働く人, at the end of the list, and gives back their id: [id] when the caller
   * names them before this is written, as a day's detail does to put them on the day too. A name the
   * server would refuse adds no one, null.
   */
  suspend fun addCoworker(name: String, id: String = newId()): String? = database.write {
    if (!fitsCoworkerName(name)) return@write null
    putCoworker(id, name)
    orderCoworkers(coworkerOrder() + id)
    id
  }

  /**
   * Gives someone a new name, on every day they are on too; nothing for someone gone, whose newer
   * clock would bring them back (spec/sync-protocol.md, Deleted values), or for a name the server
   * would refuse.
   */
  suspend fun renameCoworker(id: String, name: String) = database.write {
    if (fitsCoworkerName(name) && id in coworkerIds()) putCoworker(id, name)
  }

  /** Deletes someone: gone from the list, and skipped on the days that name them. */
  suspend fun deleteCoworker(id: String) = database.write {
    putCoworker(id, null)
    orderCoworkers(coworkerIds() - id)
  }

  /** Lists the coworkers in this order. */
  suspend fun orderCoworkers(ids: List<String>) = database.write { orderCoworkers(ids) }

  /**
   * Makes a calendar of the person's (spec/calendar.md, Calendars: カレンダーを追加) named [name], and
   * gives back its id: a calendar of plans of [planSet], its blank days nothing and its plans put in
   * as it is made, or with none a calendar of shifts, its blank days not entered, with the patterns
   * and order of [job] as はじめの設定 takes them, all at once, so a calendar left partway is never
   * made. It keeps a シフトの期間 of its own in the same value, the job's answer, else the month,
   * so it never takes the account's of before (spec/calendar.md, Calendars). Its value goes first, so the server holds it by the time what it holds comes, and it goes
   * last in the calendars' order. None is made past `syncLimits.calendars`, under a name the server
   * would refuse, or with a job it would: null.
   */
  suspend fun makeCalendar(name: String, planSet: PlanSet? = null, job: FirstJob? = null): String? =
    try {
      database.write { madeCalendar(name, planSet, job) }
    } catch (_: RefusedJob) {
      null
    }

  private suspend fun SyncDao.madeCalendar(name: String, planSet: PlanSet?, job: FirstJob?): String? {
    val kept = keptCalendars().map { it.id }
    val id = newId()
    val order = kept + id
    if (!fitsCalendarName(name) || !fitsCalendarOrder(order)) return null
    val made =
      Calendar.newBuilder()
        .setName(name)
        .setBlanks(if (planSet != null) Blanks.None.wire else Blanks.Unentered.wire)
        .setPlanSet(planSet?.id.orEmpty())
        // Its own period from the first, the answer or the month, never the account's of before.
        .setPeriodStartDay((job?.period ?: ShiftPeriod()).start)
        .build()
    putCalendar(id, made)
    if (planSet != null) {
      for (pattern in planSet.patterns) putPattern(id, pattern.id, pattern.personsCopy(keeping = emptySet()).wire)
      orderPatterns(id, planSet.patterns.map { it.id })
    }
    // Refused, nothing of it is kept: the transaction goes back.
    if (job != null && !begin(id, job)) throw RefusedJob()
    orderCalendars(order)
    return id
  }

  /** A calendar's job the server would refuse, which takes the calendar made with it back. */
  private class RefusedJob : Exception()

  /** Gives the calendar [id] a new name; nothing for one the server would refuse. */
  suspend fun renameCalendar(id: String, name: String) {
    if (fitsCalendarName(name)) editCalendar(id) { it.setName(name) }
  }

  /**
   * Sets what the calendar's blank days mean (spec/calendar.md, Days left blank: カレンダーの設定's
   * 休みの日は入れない, as 完了's question offers it too). Nothing is written to the days.
   */
  suspend fun setBlanks(calendar: String, blanks: Blanks) = editCalendar(calendar) { it.setBlanks(blanks.wire) }

  /** Turns the calendar's リマインド on or off (spec/calendar.md, Calendars). */
  suspend fun setReminds(calendar: String, on: Boolean) = editCalendar(calendar) { it.setRemind(on) }

  /** Turns the calendar's 端末カレンダーに追加 on or off, what 自動で反映 keeps in the device's calendar. */
  suspend fun setAddsToDeviceCalendar(calendar: String, on: Boolean) = editCalendar(calendar) { it.setAddToDeviceCalendar(on) }

  /**
   * Sets the calendar's シフトの期間 (spec/calendar.md, The shift period: カレンダーの設定's シフトの期間),
   * the day its pages start on.
   */
  suspend fun setPeriod(calendar: String, period: ShiftPeriod) = editCalendar(calendar) { it.setPeriodStartDay(period.start) }

  /**
   * Deletes the calendar [id] for good (spec/sync-protocol.md, Calendars): its value goes with no
   * calendar, and the server clears what it held on every device. The account's last is never
   * deleted: false, and nothing is written.
   */
  suspend fun deleteCalendar(id: String): Boolean = database.write {
    val kept = keptCalendars().map { it.id }
    if (id !in kept || kept.size < 2) return@write false
    val clock = nextClock(now())
    edit(change {
      calendar = calendarValue {
        this.id = id
        hlc = clock
      }
    })
    true
  }

  /**
   * Shows the group [group] the calendar [calendar], or shows it no more (spec/calendar.md,
   * グループに見せる): shown again, with nothing set for the two, as one newly shown.
   */
  suspend fun setShown(group: String, calendar: String, on: Boolean) =
    editShares(group, calendar) { shares ->
      when {
        !on -> shares.filter { it.calendarId != calendar }
        shares.any { it.calendarId == calendar } -> shares
        else -> shares + calendarShare { calendarId = calendar }
      }
    }

  /** Turns 変更を知らせる on or off for the calendar [calendar] in the group [group], while it is shown there. */
  suspend fun setTells(group: String, calendar: String, on: Boolean) =
    editShares(group, calendar) { shares -> shares.map { if (it.calendarId == calendar) it.toBuilder().setNotifyChanges(on).build() else it } }

  /**
   * Edits which calendars the group [group] is shown by [work], one value sent whole with the rest as
   * kept; nothing for a group the person is not in, nor when it says that already.
   */
  private suspend fun editShares(group: String, calendar: String, work: (List<CalendarShare>) -> List<CalendarShare>) = writeIn(calendar) {
    if (!isListed(group)) return@writeIn
    val kept = calendarShares(group).shares(group)
    val edited = work(kept.calendarsList)
    if (edited == kept.calendarsList) return@writeIn
    val clock = nextClock(now())
    edit(change { calendarShares = kept.toBuilder().clearCalendars().addAllCalendars(edited).setHlc(clock).build() })
  }

  /** Lists the calendars in this order; nothing for one the server would refuse. */
  suspend fun orderCalendars(ids: List<String>) = database.write { if (fitsCalendarOrder(ids)) orderCalendars(ids) }

  /**
   * Edits the calendar [id]'s value by [change], sent whole with the rest as kept; nothing for one
   * not kept, deleted on this device or another, nor when it says that already.
   */
  private suspend fun editCalendar(id: String, change: (Calendar.Builder) -> Calendar.Builder) = database.write { editCalendar(id, change) }

  /** [editCalendar] in the transaction it runs in. */
  private suspend fun SyncDao.editCalendar(id: String, change: (Calendar.Builder) -> Calendar.Builder) {
    val kept = keptCalendars().find { it.id == id }?.value ?: return
    val edited = change(kept.toBuilder()).build()
    if (edited != kept) putCalendar(id, edited)
  }

  private suspend fun SyncDao.putCalendar(id: String, value: Calendar) {
    val clock = nextClock(now())
    edit(change {
      calendar = calendarValue {
        this.id = id
        calendar = value
        hlc = clock
      }
    })
  }

  private suspend fun SyncDao.orderCalendars(ids: List<String>) {
    val clock = nextClock(now())
    edit(change {
      calendarOrder = calendarOrder {
        this.ids += ids
        hlc = clock
      }
    })
  }

  /**
   * Sets preferences kept with the account, each its key's message encoded
   * (proto/pochical/v1/preferences.proto), in one write, so no reader sees some set and not others.
   */
  suspend fun setPreferences(messages: Map<String, ByteArray>) = database.write {
    for ((key, message) in messages.toSortedMap()) {
      val clock = nextClock(now())
      edit(change {
        preference = preferenceValue {
          this.key = key
          this.message = ByteString.copyFrom(message)
          hlc = clock
        }
      })
    }
  }

  /**
   * [work] in one write, only while the person keeps [calendar]: an edit of one deleted, on this
   * device or another, as a page bound to it closes, writes nothing and gives [otherwise], so it
   * never lands in the calendar shown after it (spec/sync-protocol.md, Calendars).
   */
  private suspend fun <T> writeIn(calendar: String, otherwise: T, work: suspend SyncDao.() -> T): T =
    database.write { if (keptCalendars().any { it.id == calendar }) work() else otherwise }

  /** [work] in one write, only while the person keeps [calendar], as [writeIn] with a value. */
  private suspend fun writeIn(calendar: String, work: suspend SyncDao.() -> Unit) = writeIn(calendar, Unit, work)

  private suspend fun SyncDao.edit(change: Change, clearFrom: String? = null) = edit(change, newId(), clearFrom)

  private suspend fun SyncDao.orderPatterns(calendar: String, ids: List<String>) {
    val clock = nextClock(now())
    edit(change {
      patternOrder = patternOrder {
        calendarId = calendar
        this.ids += ids
        hlc = clock
      }
    })
  }

  private suspend fun SyncDao.putCoworker(id: String, name: String?) {
    val clock = nextClock(now())
    edit(change {
      coworker = coworkerValue {
        this.id = id
        if (name != null) this.name = name
        hlc = clock
      }
    })
  }

  private suspend fun SyncDao.orderCoworkers(ids: List<String>) {
    val clock = nextClock(now())
    edit(change {
      coworkerOrder = coworkerOrder {
        this.ids += ids
        hlc = clock
      }
    })
  }
}

/** A new id for a value, an edit or a device: a UUID as the wire writes them, lowercase. */
fun newId(): String = UUID.randomUUID().toString().lowercase()
