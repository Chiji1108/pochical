package app.pochical.kit

import app.pochical.design.SyncLimits
import app.pochical.v1.CalendarEdit
import app.pochical.v1.CalendarEdits
import app.pochical.v1.Change
import app.pochical.v1.Change.KindCase
import app.pochical.v1.ClientFrame
import app.pochical.v1.EntryFinishedEdit
import app.pochical.v1.CoworkerEdit
import app.pochical.v1.CoworkerEdits
import app.pochical.v1.DayEdit
import app.pochical.v1.DayEdits
import app.pochical.v1.Hlc
import app.pochical.v1.PatternEdit
import app.pochical.v1.PatternEdits
import app.pochical.v1.PreferenceEdit
import app.pochical.v1.PreferenceEdits
import app.pochical.v1.RepeatOrdersEdit
import app.pochical.v1.RepeatOrdersEdits

/**
 * The sync schema the app reads Changes by. Raise it whenever the app starts reading a Change, or a
 * field of one, it did not read before: a device moves its cursor past Changes it cannot read, so
 * after the update it takes everything again (`TakeAllAgainIfOlder`). 1: the user's own values,
 * their preferences and memberships, and the groups' members and their shared values. 2: a
 * preference's value as its key's message (`PreferenceValue.message`). 3: the user's `Profile`,
 * their usual name and photo. 4: the chats' lines and read marks, the unread counts, blocks, chats
 * turned off and メンションはいつも通知. 5: a group's end (`GroupProfile.ends_at_ms`) and the chat's
 * lines of it. 6: a chat line of a sticker (`ChatContent.sticker`) on the wire, read as one of a
 * later kind until the app draws it (#1276). 7: the sticker drawn. 8: a member's shifts changed
 * (`ChatContent.shifts`), シフトの変更はいつも通知 (`ChatNotifications.shifts_when_muted`) and a
 * finish of entering (`Change.entry_finished`), recorded before the unread count said its shifts,
 * never shipped. 9: `UnreadCount.shifts` (#1316). 10: calendars on the wire (`Change.calendar` and
 * its kin, the values' `calendar_id`, `Member.shown_calendars`), which the server sends only to apps
 * of protocol 3 (#1314): this app, of protocol 2, is sent none, so the app that reads them raises it
 * again. 11: calendars kept (protocol 3): the user's `CalendarValue`, `CalendarOrder` and
 * `CalendarShares`, each value's `calendar_id`, a member's `MemberCalendar` and `shown_calendars`.
 * 12: a calendar's `remind` and `add_to_device_calendar`, kept in the calendar as it comes. 13: a
 * calendar's `period_start_day`, its own シフトの期間. 14: which calendars a group is shown, each with
 * whether its changes are told there (`CalendarShares.calendars`). 15: the calendar a line of shifts
 * changed is of (`ChatShiftChange.calendar_id`, `calendar_name`).
 * 16: a calendar's editors in a group (`CalendarShare.editors`, `Member.edited_calendars`,
 * `MemberPatternOrder`) and the calendars kept off home (`HiddenCalendars`), sent before the app
 * read them. 17: those read, the editors and the patterns' order kept for each member.
 * 18: where a calendar whose owner changed went (`CalendarValue.moved_to_user`,
 * `moved_to_calendar`) and the notice of it (`ChatNotice.owner_change`), sent before the app read
 * them. 19: those read.
 * `mise run sync:check` fails when `Change`'s messages in proto/ change while this stays.
 */
const val SYNC_SCHEMA = 19

// What the user's socket brings into the device's database (spec/sync-protocol.md, Sockets; Change
// log and cursor), each in one transaction with the cursor it moves.

/** The row, or a new device's: a new id, no clock, no offset, no cursor. */
internal suspend fun SyncDao.state(): SyncState =
  syncState() ?: SyncState(deviceId = newId())

/**
 * Takes the database for [userId]'s: one that is no one's becomes theirs, with what was entered
 * before signing in, and an erasing it noted is over. True when it is theirs now; false when it is
 * another user's, which a socket as [userId] neither sends from nor takes into
 * (spec/sync-protocol.md, Sockets).
 */
internal suspend fun SyncDao.claim(userId: String): Boolean {
  val state = state()
  if (state.owner.isEmpty()) upsert(state.copy(owner = userId, erased = "", erasedWhy = ""))
  return state.owner.isEmpty() || state.owner == userId
}

/**
 * Erases what the database holds of a user, every table named one by one, keeping only the
 * device's own id and clock: it is no one's after, until the next user claims it
 * (spec/sync-protocol.md, Sockets).
 */
internal suspend fun SyncDao.eraseUserData() {
  deleteOutbox()
  deleteAllEditorOutbox()
  resetOwn()
  deleteGroups()
  deleteProfile()
  deleteAllMembers()
  deleteAllMemberDays()
  deleteAllMemberPatterns()
  deleteAllMemberPatternOrders()
  deleteAllMemberOrders()
  deleteAllMemberCalendars()
  deleteGroupCursors()
  deleteGroupEnds()
  eraseChats()
  upsert(state().copy(cursor = 0, owner = ""))
}

/** What the device holds of the user that the person entered, of every calendar, counted as the server counts an account's. */
internal suspend fun SyncDao.holdings() = Holdings(shiftDayCount(), repeats(), coworkerCount(), groupCount())

/** Welcome: the device's time is corrected by the server's from now on (HLC). */
internal suspend fun SyncDao.welcome(sentMs: Long, receivedMs: Long, serverMs: Long) {
  upsert(state().copy(offsetMs = clockOffset(sentMs, receivedMs, serverMs)))
}

/**
 * Changes, in cursor order: each is the server's value from now on, the device's clock goes past
 * each, so its next edit orders after them, and the cursor moves to the last.
 */
internal suspend fun SyncDao.take(changes: List<Change>) {
  val state = state()
  var last = state.last
  var cursor = state.cursor
  val floors = waitingFloors()
  for (change in changes) {
    takeOwn(change, floors)
    takeMembership(change)
    takeUserChat(change)
    change.hlc?.let { last = last.receiving(HlcTime.of(it)) }
    cursor = maxOf(cursor, change.cursor)
  }
  upsert(state.withLast(last).copy(cursor = cursor))
}

/** Reset: the server's values go, the outbox stays, and the cursor goes back for what follows. */
internal suspend fun SyncDao.reset() {
  resetOwn()
  resetMemberships()
  resetUserChats()
  upsert(state().copy(cursor = 0))
}

/** The clock of a local edit, from the device's last one at its corrected [now], kept as its new last one. */
internal suspend fun SyncDao.nextClock(now: Long): Hlc {
  val state = state()
  val clock = state.last.tick(state.corrected(now))
  upsert(state.withLast(clock))
  return clock.stamped(state.deviceId)
}

/** The outbox's edits after [id], in order, as frames, and the last edit's id. */
internal suspend fun SyncDao.frames(after: Long): Pair<List<ClientFrame>, Long> {
  val edits = outboxAfter(after)
  return framesOf(edits) to (edits.lastOrNull()?.id ?: after)
}

/**
 * After CODE_CLOCK_AHEAD, once Welcome has corrected the device's time (HLC): the clock starts
 * again from the latest among the changes taken, dropping the device's own far-ahead one, and every
 * waiting edit, those of others' calendars after the user's own, takes a new clock from it, in
 * outbox order, so they keep their order and come after everything taken.
 */
internal suspend fun SyncDao.restamp(now: Long) {
  val state = state()
  var last = HlcTime.start
  for (value in serverValues()) Change.parseFrom(value.change).hlc?.let { last = last.receiving(HlcTime.of(it)) }
  fun restamped(change: ByteArray): ByteArray {
    last = last.tick(state.corrected(now))
    return Change.parseFrom(change).withHlc(last.stamped(state.deviceId)).toByteArray()
  }
  val edits = outbox()
  for (edit in edits) restamp(edit.id, restamped(edit.change))
  for (edit in allEditorOutbox()) restampEditorEdit(edit.id, restamped(edit.change))
  upsert(state.withLast(last))
  // A waiting new job's order with its new clock may take back more.
  showDays(edits)
}

/**
 * The edits as frames: a run of edits of one kind goes in one frame, up to `editsPerFrame`, each
 * with its `op_id` and its clock (spec/sync-protocol.md, Outbox).
 */
internal fun framesOf(edits: List<OutboxEdit>): List<ClientFrame> {
  val runs = mutableListOf<Pair<ClientFrame.KindCase, MutableList<Pair<OutboxEdit, Change>>>>()
  for (edit in edits) {
    val change = Change.parseFrom(edit.change)
    val kind = change.frameKind ?: continue
    val run = runs.lastOrNull()
    // A finish of entering goes alone, as its frame carries one.
    if (run != null && run.first == kind && kind != ClientFrame.KindCase.ENTRY_FINISHED && run.second.size < SyncLimits.editsPerFrame) {
      run.second += edit to change
    } else {
      runs += kind to mutableListOf(edit to change)
    }
  }
  return runs.map { (kind, run) -> frameOf(kind, run) }
}

/** The frame kind that carries an edit of the change's value, null for what the device never edits. */
private val Change.frameKind: ClientFrame.KindCase?
  get() =
    when (kindCase) {
      KindCase.DAY -> ClientFrame.KindCase.DAY_EDITS
      KindCase.PATTERN,
      KindCase.PATTERN_ORDER -> ClientFrame.KindCase.PATTERN_EDITS
      KindCase.REPEAT_ORDERS -> ClientFrame.KindCase.REPEAT_ORDERS_EDITS
      KindCase.COWORKER,
      KindCase.COWORKER_ORDER -> ClientFrame.KindCase.COWORKER_EDITS
      KindCase.PREFERENCE -> ClientFrame.KindCase.PREFERENCE_EDITS
      KindCase.ENTRY_FINISHED -> ClientFrame.KindCase.ENTRY_FINISHED
      KindCase.CALENDAR,
      KindCase.CALENDAR_ORDER,
      KindCase.CALENDAR_SHARES,
      KindCase.HIDDEN_CALENDARS -> ClientFrame.KindCase.CALENDAR_EDITS
      else -> null
    }

private fun frameOf(kind: ClientFrame.KindCase, changes: List<Pair<OutboxEdit, Change>>): ClientFrame {
  val frame = ClientFrame.newBuilder()
  when (kind) {
    ClientFrame.KindCase.DAY_EDITS ->
      frame.setDayEdits(
        DayEdits.newBuilder().addAllEdits(changes.map { (edit, change) ->
          DayEdit.newBuilder().setOpId(edit.opId).setValue(change.day).build()
        })
      )
    ClientFrame.KindCase.PATTERN_EDITS ->
      frame.setPatternEdits(
        PatternEdits.newBuilder().addAllEdits(changes.map { (edit, change) ->
          PatternEdit.newBuilder().setOpId(edit.opId).apply {
            if (change.kindCase == KindCase.PATTERN) setPattern(change.pattern) else setOrder(change.patternOrder)
          }.build()
        })
      )
    ClientFrame.KindCase.REPEAT_ORDERS_EDITS ->
      frame.setRepeatOrdersEdits(
        RepeatOrdersEdits.newBuilder().addAllEdits(changes.map { (edit, change) ->
          RepeatOrdersEdit.newBuilder().setOpId(edit.opId).setOrders(change.repeatOrders).apply {
            edit.clearFrom?.let(::setClearFrom)
          }.build()
        })
      )
    ClientFrame.KindCase.COWORKER_EDITS ->
      frame.setCoworkerEdits(
        CoworkerEdits.newBuilder().addAllEdits(changes.map { (edit, change) ->
          CoworkerEdit.newBuilder().setOpId(edit.opId).apply {
            if (change.kindCase == KindCase.COWORKER) setCoworker(change.coworker) else setOrder(change.coworkerOrder)
          }.build()
        })
      )
    ClientFrame.KindCase.PREFERENCE_EDITS ->
      frame.setPreferenceEdits(
        PreferenceEdits.newBuilder().addAllEdits(changes.map { (edit, change) ->
          PreferenceEdit.newBuilder().setOpId(edit.opId).setValue(change.preference).build()
        })
      )
    ClientFrame.KindCase.CALENDAR_EDITS ->
      frame.setCalendarEdits(
        CalendarEdits.newBuilder().addAllEdits(changes.map { (edit, change) ->
          CalendarEdit.newBuilder().setOpId(edit.opId).apply {
            when (change.kindCase) {
              KindCase.CALENDAR -> setCalendar(change.calendar)
              KindCase.CALENDAR_ORDER -> setOrder(change.calendarOrder)
              KindCase.HIDDEN_CALENDARS -> setHidden(change.hiddenCalendars)
              else -> setShares(change.calendarShares)
            }
          }.build()
        })
      )
    ClientFrame.KindCase.ENTRY_FINISHED -> {
      val (edit, change) = changes.single()
      frame.setEntryFinished(EntryFinishedEdit.newBuilder().setOpId(edit.opId).setFinished(change.entryFinished))
    }
    else -> error("No edits go in a $kind frame")
  }
  return frame.build()
}
