package app.pochical.kit

import app.pochical.v1.Change
import app.pochical.v1.Change.KindCase
import app.pochical.v1.DayField
import app.pochical.v1.DayValue
import app.pochical.v1.Hlc
import app.pochical.v1.Pattern
import app.pochical.v1.RepeatOrder
import app.pochical.v1.change
import app.pochical.v1.pattern
import app.pochical.v1.calendarOrder
import app.pochical.v1.coworkerOrder
import app.pochical.v1.hiddenCalendars
import app.pochical.v1.patternOrder
import app.pochical.v1.repeatOrders

// The user's own values on the device (spec/sync-protocol.md, Outbox): for each value, the last
// change the server sent apart from the device's own edits of it still waiting, and the tables of
// Tables.kt showing the latest waiting edit's value, else the server's. The device never compares
// clocks to choose: the server has, and its Changes come before the Acked that ends a wait
// (spec/vectors/local-edits.json). A new job's order waiting hides the days' shifts and times it
// takes back (spec/vectors/order-clears.json), until its Acked.

/**
 * A local edit, stamped with its clock: it shows at once and waits in the outbox until the server
 * acknowledges it. [clearFrom] is a new job's repeating-orders edit's, "YYYY-MM-DD".
 */
internal suspend fun SyncDao.edit(change: Change, opId: String, clearFrom: String? = null) {
  val key = change.valueKey ?: return
  val edit = OutboxEdit(opId = opId, key = key, change = change.toByteArray(), clearFrom = clearFrom)
  insert(edit)
  show(change, waitingFloors())
  showDays(listOf(edit))
}

/**
 * A change from the server: the value's from now on, shown unless an edit of it still waits.
 * [floors] are the waiting orders', read once for a frame's changes, which leave the outbox alone.
 */
internal suspend fun SyncDao.takeOwn(change: Change, floors: Floors? = null) {
  val key = change.valueKey ?: return
  upsert(ServerValue(key, change.toByteArray()))
  if (!isWaiting(key)) show(change, floors ?: waitingFloors())
}

/**
 * The edits an Acked names stop waiting, and a value with none left shows the server's: by then
 * the edit's own, the correction for it, or the newer value it lost to.
 */
internal suspend fun SyncDao.acknowledge(opIds: List<String>) {
  if (opIds.isEmpty()) return
  val acked = outboxEdits(opIds).sortedBy { it.id }
  deleteOutboxEdits(opIds)
  // Read once the acked edits are gone: an acked order hides nothing.
  val floors = waitingFloors()
  for (edit in acked.distinctBy { it.key }) {
    if (isWaiting(edit.key)) continue
    val server = serverValue(edit.key)
    show(server?.let { Change.parseFrom(it.change) } ?: Change.parseFrom(edit.change).cleared(), floors)
  }
  showDays(acked)
}

/** A Reset: the server's values go, and the outbox stays and shows. */
internal suspend fun SyncDao.resetOwn() {
  deleteServerValues()
  deleteDays()
  deletePatterns()
  deleteAllPatternOrders()
  deleteAllRepeatOrders()
  deleteCalendars()
  deleteCalendarOrder()
  deleteCalendarShares()
  deleteHiddenCalendars()
  deleteCoworkers()
  deleteCoworkerOrder()
  deletePreferences()
  val floors = waitingFloors()
  for (edit in outbox()) show(Change.parseFrom(edit.change), floors)
}

/**
 * Shows again each day value of the calendars of [orders], the new jobs' orders among them, from
 * the earliest of their starts in each, the latest waiting edit's, else the server's: what a new
 * job's order waiting takes back changes there as it starts or stops waiting, or as its clock moves
 * (restamp).
 */
internal suspend fun SyncDao.showDays(orders: List<OutboxEdit>) {
  val starts =
    orders
      .mapNotNull { edit -> edit.clearFrom?.let { Change.parseFrom(edit.change).repeatOrders.calendarId to it } }
      .groupBy({ it.first }, { it.second })
  if (starts.isEmpty()) return
  val floors = waitingFloors()
  for ((calendarId, from) in starts) {
    val first = inCalendar(calendarId, "day/${from.min()}")
    val end = inCalendar(calendarId, "day0")
    val shown = LinkedHashMap<String, ByteArray>()
    for (value in serverDayValues(first, end)) shown[value.key] = value.change
    for (edit in waitingDayEdits(first, end)) shown[edit.key] = edit.change
    for (data in shown.values) show(Change.parseFrom(data), floors)
  }
}

/** The new jobs' orders waiting in the outbox, by the calendar each is of. */
internal typealias Floors = Map<String, List<OrderFloor>>

/** The new job's orders waiting in the outbox, each taking back its calendar's days from its start set before it. */
internal suspend fun SyncDao.waitingFloors(): Floors = floorsOf(waitingOrders())

/** The new jobs' orders among [edits]. */
internal fun floorsOf(edits: List<OutboxEdit>): Floors =
  edits
    .filter { it.clearFrom != null }
    .mapNotNull { edit ->
      val change = Change.parseFrom(edit.change)
      val hlc = change.hlc ?: return@mapNotNull null
      change.repeatOrders.calendarId to OrderFloor(edit.clearFrom ?: return@mapNotNull null, Clock.of(hlc))
    }
    .groupBy({ it.first }, { it.second })

/** Whether one of them, of the day's calendar, takes the day's value back. */
internal fun Floors.takesBack(value: DayValue): Boolean =
  value.hasHlc() && this[value.calendarId].orEmpty().any { givesWay(value.date, value.field, Clock.of(value.hlc), it) }

/**
 * Writes a value into the tables that show it, in the calendar it is of; a day's shift or time
 * that gives way to one of [floors], its calendar's waiting orders, shows cleared until the server
 * settles it.
 */
private suspend fun SyncDao.show(change: Change, floors: Floors) {
  when (change.kindCase) {
    KindCase.DAY -> {
      val value = change.day
      val calendarId = value.calendarId
      val field = if (value.hasValue() && !floors.takesBack(value)) value.value else null
      val empty = DayRow(value.date, calendarId = calendarId)
      val row = day(calendarId, value.date) ?: empty
      val shown =
        when (value.field) {
          DayField.DAY_FIELD_PATTERN -> row.copy(pattern = field)
          DayField.DAY_FIELD_START -> row.copy(start = field)
          DayField.DAY_FIELD_END -> row.copy(end = field)
          DayField.DAY_FIELD_NOTE -> row.copy(note = field)
          DayField.DAY_FIELD_PEOPLE -> row.copy(people = field)
          DayField.DAY_FIELD_UNSPECIFIED,
          DayField.UNRECOGNIZED,
          null -> return
        }
      if (shown == empty) deleteDay(calendarId, value.date) else upsert(shown)
    }
    KindCase.PATTERN -> {
      val value = change.pattern
      if (value.hasPattern()) upsert(value.pattern.row(value.id, value.calendarId)) else deletePattern(value.calendarId, value.id)
    }
    KindCase.PATTERN_ORDER -> {
      val order = change.patternOrder
      deletePatternOrder(order.calendarId)
      insertPatternOrder(order.idsList.mapIndexed { position, id -> PatternOrderRow(position, id, order.calendarId) })
    }
    KindCase.REPEAT_ORDERS -> {
      val orders = change.repeatOrders
      deleteRepeatOrders(orders.calendarId)
      insertRepeatOrders(orders.ordersList.mapIndexed { position, order -> order.row(position, orders.calendarId) })
    }
    KindCase.CALENDAR -> {
      val value = change.calendar
      if (value.hasCalendar()) upsert(CalendarRow(value.id, value.calendar.toByteArray())) else deleteCalendar(value.id)
      takeMove("", value)
    }
    KindCase.CALENDAR_ORDER -> {
      deleteCalendarOrder()
      insertCalendarOrder(change.calendarOrder.idsList.mapIndexed(::CalendarOrderRow))
    }
    KindCase.CALENDAR_SHARES -> {
      val shares = change.calendarShares
      upsert(CalendarSharesRow(shares.groupId, shares.toByteArray()))
    }
    KindCase.HIDDEN_CALENDARS -> {
      deleteHiddenCalendars()
      insertHiddenCalendars(change.hiddenCalendars.calendarsList.map { HiddenCalendarRow(it.ownerId, it.calendarId) }.distinct())
    }
    KindCase.COWORKER -> {
      val value = change.coworker
      if (value.hasName()) upsert(CoworkerRow(value.id, value.name)) else deleteCoworker(value.id)
    }
    KindCase.COWORKER_ORDER -> {
      deleteCoworkerOrder()
      insertCoworkerOrder(change.coworkerOrder.idsList.mapIndexed(::CoworkerOrderRow))
    }
    KindCase.PREFERENCE -> {
      val value = change.preference
      if (value.hasMessage()) upsert(PreferenceRow(value.key, value.message.toByteArray())) else deletePreference(value.key)
    }
    else -> return
  }
}

/**
 * The outbox's key of a finish of entering, before its op_id: no value's, so a finish is never
 * taken for one, and its own, so each is sent (`OwnEdits.finishEntering`).
 */
internal const val ENTRY_FINISHED = "entryFinished"

/**
 * Which of the user's own values the change is of: one a day's field, a pattern, a coworker, a
 * preference, a calendar or a group's share of them, and one each for the orders and the calendars
 * kept off home. Null for what is not the user's own. The "" calendar's day values' keys run "day/YYYY-MM-DD/field", so a day's
 * range is a range of keys; another calendar's days, patterns and orders are kept under
 * "calendar/{id}/" before the same, as they were before calendars were made.
 */
internal val Change.valueKey: String?
  get() =
    when (kindCase) {
      KindCase.DAY ->
        when (day.field) {
          DayField.DAY_FIELD_UNSPECIFIED,
          DayField.UNRECOGNIZED,
          null -> null
          else -> inCalendar(day.calendarId, "day/${day.date}/${day.field.number}")
        }
      KindCase.PATTERN -> inCalendar(pattern.calendarId, "pattern/${pattern.id}")
      KindCase.PATTERN_ORDER -> inCalendar(patternOrder.calendarId, "patternOrder")
      KindCase.REPEAT_ORDERS -> inCalendar(repeatOrders.calendarId, "repeatOrders")
      KindCase.COWORKER -> "coworker/${coworker.id}"
      KindCase.COWORKER_ORDER -> "coworkerOrder"
      KindCase.PREFERENCE -> "preference/${preference.key}"
      KindCase.CALENDAR -> "calendar/${calendar.id}"
      KindCase.CALENDAR_ORDER -> "calendarOrder"
      KindCase.CALENDAR_SHARES -> "calendarShares/${calendarShares.groupId}"
      KindCase.HIDDEN_CALENDARS -> "hiddenCalendars"
      else -> null
    }

/** The key of a value of [calendarId], [key] as the "" calendar's keeps it. */
private fun inCalendar(calendarId: String, key: String) = if (calendarId == ORIGINAL_CALENDAR) key else "calendar/$calendarId/$key"

/** The clock of the user's own value the change carries. */
internal val Change.hlc: Hlc?
  get() =
    when (kindCase) {
      KindCase.DAY -> day.takeIf { it.hasHlc() }?.hlc
      KindCase.PATTERN -> pattern.takeIf { it.hasHlc() }?.hlc
      KindCase.PATTERN_ORDER -> patternOrder.takeIf { it.hasHlc() }?.hlc
      KindCase.REPEAT_ORDERS -> repeatOrders.takeIf { it.hasHlc() }?.hlc
      KindCase.COWORKER -> coworker.takeIf { it.hasHlc() }?.hlc
      KindCase.COWORKER_ORDER -> coworkerOrder.takeIf { it.hasHlc() }?.hlc
      KindCase.PREFERENCE -> preference.takeIf { it.hasHlc() }?.hlc
      KindCase.CALENDAR -> calendar.takeIf { it.hasHlc() }?.hlc
      KindCase.CALENDAR_ORDER -> calendarOrder.takeIf { it.hasHlc() }?.hlc
      KindCase.CALENDAR_SHARES -> calendarShares.takeIf { it.hasHlc() }?.hlc
      KindCase.HIDDEN_CALENDARS -> hiddenCalendars.takeIf { it.hasHlc() }?.hlc
      else -> null
    }

/** The same value under [hlc]. */
internal fun Change.withHlc(hlc: Hlc): Change =
  toBuilder()
    .apply {
      when (kindCase) {
        KindCase.DAY -> setDay(day.toBuilder().setHlc(hlc))
        KindCase.PATTERN -> setPattern(pattern.toBuilder().setHlc(hlc))
        KindCase.PATTERN_ORDER -> setPatternOrder(patternOrder.toBuilder().setHlc(hlc))
        KindCase.REPEAT_ORDERS -> setRepeatOrders(repeatOrders.toBuilder().setHlc(hlc))
        KindCase.COWORKER -> setCoworker(coworker.toBuilder().setHlc(hlc))
        KindCase.COWORKER_ORDER -> setCoworkerOrder(coworkerOrder.toBuilder().setHlc(hlc))
        KindCase.PREFERENCE -> setPreference(preference.toBuilder().setHlc(hlc))
        KindCase.CALENDAR -> setCalendar(calendar.toBuilder().setHlc(hlc))
        KindCase.CALENDAR_ORDER -> setCalendarOrder(calendarOrder.toBuilder().setHlc(hlc))
        KindCase.CALENDAR_SHARES -> setCalendarShares(calendarShares.toBuilder().setHlc(hlc))
        KindCase.HIDDEN_CALENDARS -> setHiddenCalendars(hiddenCalendars.toBuilder().setHlc(hlc))
        else -> {}
      }
    }
    .build()

/** The same value, cleared: what shows of it with no server value. */
private fun Change.cleared(): Change =
  when (kindCase) {
    KindCase.DAY -> change { day = this@cleared.day.toBuilder().clearValue().build() }
    KindCase.PATTERN -> change { pattern = this@cleared.pattern.toBuilder().clearPattern().build() }
    KindCase.PATTERN_ORDER -> change { patternOrder = patternOrder { calendarId = this@cleared.patternOrder.calendarId } }
    KindCase.REPEAT_ORDERS -> change { repeatOrders = repeatOrders { calendarId = this@cleared.repeatOrders.calendarId } }
    KindCase.COWORKER -> change { coworker = this@cleared.coworker.toBuilder().clearName().build() }
    KindCase.COWORKER_ORDER -> change { coworkerOrder = coworkerOrder {} }
    KindCase.PREFERENCE -> change { preference = this@cleared.preference.toBuilder().clearMessage().build() }
    KindCase.CALENDAR -> change { calendar = this@cleared.calendar.toBuilder().clearCalendar().build() }
    KindCase.CALENDAR_ORDER -> change { calendarOrder = calendarOrder {} }
    KindCase.CALENDAR_SHARES -> change { calendarShares = sharesUnset(this@cleared.calendarShares.groupId) }
    KindCase.HIDDEN_CALENDARS -> change { hiddenCalendars = hiddenCalendars {} }
    else -> this
  }

internal fun Pattern.row(id: String, calendarId: String) =
  PatternRow(
    id = id,
    name = name,
    emoji = emoji,
    symbol = symbol,
    icon = icon,
    color = color,
    start = if (hasStart()) start else null,
    end = if (hasEnd()) end else null,
    countsAsOff = countsAsOff,
    nextDay = if (hasNextDay()) nextDay else null,
    archived = archived,
    calendarId = calendarId,
  )

/** The pattern as the wire carries it, its id aside. */
internal val PatternRow.wire: Pattern
  get() =
    pattern {
      name = this@wire.name
      emoji = this@wire.emoji
      symbol = this@wire.symbol
      icon = this@wire.icon
      color = this@wire.color
      this@wire.start?.let { start = it }
      this@wire.end?.let { end = it }
      countsAsOff = this@wire.countsAsOff
      this@wire.nextDay?.let { nextDay = it }
      archived = this@wire.archived
    }

internal fun RepeatOrder.row(position: Int, calendarId: String) =
  RepeatOrderRow(
    position = position,
    start = start,
    anchor = if (hasAnchor()) anchor else null,
    sequence = sequenceList.joinToString(" "),
    holidaysOff = holidaysOff,
    holidayShift = if (hasHolidayShift()) holidayShift else null,
    holidayCountry = holidayCountry,
    calendarId = calendarId,
  )
