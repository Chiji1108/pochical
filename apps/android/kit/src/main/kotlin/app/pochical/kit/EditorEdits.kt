package app.pochical.kit

import app.pochical.v1.Acked
import app.pochical.v1.Change
import app.pochical.v1.Change.KindCase
import app.pochical.v1.ClientFrame
import app.pochical.v1.EditorEdits
import app.pochical.v1.Hlc
import app.pochical.v1.RefusedSend
import app.pochical.v1.clientFrame

// The user's edits of other members' calendars (spec/sync-protocol.md, Editors): each is its
// owner's own change of the value, shown at once in what the device holds of the group and waiting
// in the group's editor outbox until the group acknowledges it. The device keeps no copy of the
// group's value apart, so what the group says of a value is left out while a newer edit of it
// waits: the edit comes back from the group once its owner's User DO took it.

/** A member's value as its group says it: [change] as [ownerId]'s own change of it. */
internal class MemberValue(val ownerId: String, val change: Change)

/** The member's value the group's change carries, null for any other change. */
internal val Change.memberValue: MemberValue?
  get() =
    when (kindCase) {
      KindCase.MEMBER_DAY -> MemberValue(memberDay.userId, Change.newBuilder().setDay(memberDay.day).build())
      KindCase.MEMBER_PATTERN -> MemberValue(memberPattern.userId, Change.newBuilder().setPattern(memberPattern.pattern).build())
      KindCase.MEMBER_PATTERN_ORDER ->
        MemberValue(memberPatternOrder.userId, Change.newBuilder().setPatternOrder(memberPatternOrder.order).build())
      KindCase.MEMBER_REPEAT_ORDERS ->
        MemberValue(memberRepeatOrders.userId, Change.newBuilder().setRepeatOrders(memberRepeatOrders.orders).build())
      KindCase.MEMBER_CALENDAR -> MemberValue(memberCalendar.userId, Change.newBuilder().setCalendar(memberCalendar.calendar).build())
      else -> null
    }

/** The edits of one member's calendars still waiting, which what the group says of them is read against. */
internal class WaitingValues(edits: List<OutboxEdit>) {
  private val clocks =
    edits
      .mapNotNull { edit -> Change.parseFrom(edit.change).hlc?.let { edit.key to Clock.of(it) } }
      .groupBy({ it.first }, { it.second })
      .mapValues { it.value.max() }
  private val floors = floorsOf(edits)

  /** Whether the group's value gives way to one waiting: a newer edit of it, or a new job's order taking its day back. */
  fun isNewer(change: Change): Boolean {
    val waiting = clocks[change.valueKey]
    return (waiting != null && Clock.of(change.hlc ?: Hlc.getDefaultInstance()) < waiting) ||
      (change.kindCase == KindCase.DAY && floors.takesBack(change.day))
  }
}

/** The edits waiting in the group [groupId], by the member whose calendars they are of. */
internal suspend fun SyncDao.waitingValues(groupId: String): Map<String, WaitingValues> =
  editorOutbox(groupId).groupBy({ it.ownerId }, { it.edit }).mapValues { WaitingValues(it.value) }

/** The user's edit of someone else's calendar, [change] as its owner's own and [clearFrom] a new job's order's, as [edit] of their own. */
internal suspend fun SyncDao.edit(calendar: CalendarId.Others, change: Change, opId: String, clearFrom: String? = null) {
  val key = change.valueKey ?: return
  val edit = editorEdit(calendar, opId, key, change, clearFrom)
  insert(edit)
  show(edit)
}

/** A finish of entering [calendar], sent after the edits before it. */
internal suspend fun SyncDao.finish(calendar: CalendarId.Others, change: Change, opId: String) =
  insert(editorEdit(calendar, opId, "$ENTRY_FINISHED/$opId", change, clearFrom = null))

private fun editorEdit(calendar: CalendarId.Others, opId: String, key: String, change: Change, clearFrom: String?) =
  EditorOutboxRow(
    groupId = calendar.groupId,
    ownerId = calendar.ownerId,
    calendarId = calendar.id,
    opId = opId,
    key = key,
    change = change.toByteArray(),
    clearFrom = clearFrom,
  )

/** Puts a waiting edit into what the device holds of the group, a new job's order taking back the days from its start as the server will. */
private suspend fun SyncDao.show(edit: EditorOutboxRow) {
  showMember(edit.groupId, MemberValue(edit.ownerId, Change.parseFrom(edit.change)))
  edit.clearFrom?.let { deleteMemberDaysFrom(edit.groupId, edit.ownerId, edit.calendarId, it) }
}

/** The group's values went, to come again from the start: its edits still waiting show again, in their order. */
internal suspend fun SyncDao.showEditorEdits(groupId: String) {
  for (edit in editorOutbox(groupId)) show(edit)
}

/** What an Acked came to: the calendars edited no more, and whether the group's values are to come again from the start. */
internal data class EditorAcked(val ended: Set<CalendarId.Others>, val takenAgain: Boolean)

/**
 * The edits an Acked names stop waiting. One refused as not an editor's ends the editing of its
 * calendar: every edit waiting for it goes, and the group's values are taken again from the start,
 * which undoes them. So are they after a new job's order: the days the device took back for it are
 * still the owner's where a newer order of theirs stood.
 */
internal suspend fun SyncDao.acknowledgeEditor(acked: Acked, groupId: String): EditorAcked {
  val refused = acked.refusedList.filter { it.reason == RefusedSend.Reason.REASON_NOT_AN_EDITOR }.map { it.opId }
  val ended = editorEdits(refused).mapTo(LinkedHashSet()) { CalendarId.Others(it.groupId, it.ownerId, it.calendarId) }
  val takenAgain = ended.isNotEmpty() || editorEdits(acked.opIdsList).any { it.clearFrom != null }
  deleteEditorEdits(acked.opIdsList)
  for (calendar in ended) deleteEditorEdits(calendar.groupId, calendar.ownerId, calendar.id)
  if (takenAgain) deleteGroupCursor(groupId)
  return EditorAcked(ended, takenAgain)
}

/** The group's editor edits after [id], in order, as frames, and the last edit's id. */
internal suspend fun SyncDao.editorFrames(groupId: String, after: Long): Pair<List<ClientFrame>, Long> {
  val edits = editorOutbox(groupId, after)
  return editorFramesOf(edits) to (edits.lastOrNull()?.id ?: after)
}

/** The edits as frames: each run of one calendar's is the frames its owner's device would send ([framesOf]), saying whose it is. */
internal fun editorFramesOf(edits: List<EditorOutboxRow>): List<ClientFrame> {
  val runs = mutableListOf<MutableList<EditorOutboxRow>>()
  for (edit in edits) {
    val run = runs.lastOrNull()
    if (run != null && run.last().ownerId == edit.ownerId && run.last().calendarId == edit.calendarId) run += edit else runs += mutableListOf(edit)
  }
  return runs.flatMap { run ->
    framesOf(run.map { it.edit }).map { frame ->
      val edits = EditorEdits.newBuilder().setOwnerId(run.first().ownerId).setCalendarId(run.first().calendarId)
      when (frame.kindCase) {
        ClientFrame.KindCase.DAY_EDITS -> edits.setDayEdits(frame.dayEdits)
        ClientFrame.KindCase.PATTERN_EDITS -> edits.setPatternEdits(frame.patternEdits)
        ClientFrame.KindCase.REPEAT_ORDERS_EDITS -> edits.setRepeatOrdersEdits(frame.repeatOrdersEdits)
        ClientFrame.KindCase.ENTRY_FINISHED -> edits.setEntryFinished(frame.entryFinished)
        else -> error("An editor sends no ${frame.kindCase}")
      }
      clientFrame { editorEdits = edits.build() }
    }
  }
}
