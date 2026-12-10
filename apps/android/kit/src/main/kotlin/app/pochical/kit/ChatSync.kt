package app.pochical.kit

import app.pochical.design.Chat
import app.pochical.design.SyncLimits
import app.pochical.v1.Change
import app.pochical.v1.Change.KindCase
import app.pochical.v1.ChatContent
import app.pochical.v1.ChatEdit
import app.pochical.v1.ChatPage
import app.pochical.v1.ChatShifts
import app.pochical.v1.ClientFrame
import app.pochical.v1.chatEdits
import app.pochical.v1.clientFrame
import app.pochical.v1.ChatLine as WireLine
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.transformLatest

// What the sockets bring of the chats into the device's database, and what the group's socket
// sends from its chat outbox (spec/sync-protocol.md, Chat; Unread summary; Chat notifications;
// Reports and blocks), each in the transaction of the frame it came in or goes out with.

/** A line or a read mark from the group's socket; false for any other change. */
internal suspend fun SyncDao.takeChat(change: Change, groupId: String): Boolean {
  when (change.kindCase) {
    KindCase.CHAT_LINE -> take(change.chatLine, groupId)
    KindCase.READ_MARK -> {
      val mark = change.readMark
      upsert(ReadMarkRow(groupId, mark.threadId, mark.userId, mark.lastReadSeq))
    }
    else -> return false
  }
  return true
}

/**
 * A line as the group holds it now. A line of the member's that waited stops waiting, as the
 * group's line from then on: one whose answer is still to come or was lost, and one not sent that
 * the group took after all.
 */
private suspend fun SyncDao.take(line: WireLine, groupId: String) {
  val kind = LineContent.of(line.content).kind
  upsert(ChatLineRow(groupId, line.threadId, line.seq, line.authorId, line.sentAtMs, line.opId, kind.key, line.pinnedOrder, line.toByteArray()))
  if (line.opId.isNotEmpty()) deleteChatEdits(listOf(line.opId))
}

/** A page of a chat's lines, answering the device's request, and the lines its replies answer from before it. */
internal suspend fun SyncDao.take(page: ChatPage, groupId: String) {
  for (line in page.quotedList + page.linesList) take(line, groupId)
}

/** A page of 全体チャット's lines of shifts changed, answering シフトの変更's request, kept with the chat's other lines as the lines quotes answer are. */
internal suspend fun SyncDao.take(page: ChatShifts, groupId: String) {
  for (line in page.linesList) take(line, groupId)
}

/** A Reset of the group: its lines and read marks come again; the outbox and drafts stay. */
internal suspend fun SyncDao.resetChats(groupId: String) {
  deleteChatLines(groupId)
  deleteReadMarks(groupId)
}

/** A group left takes the member's waiting edits, drafts and counts with it, so none is sent should they join again. */
internal suspend fun SyncDao.dropChats(groupId: String) {
  deleteChatOutbox(groupId)
  deleteChatDrafts(groupId)
  deleteUnreadCounts(groupId)
}

/** What the user's own socket says of their chats; false for any other change. */
internal suspend fun SyncDao.takeUserChat(change: Change): Boolean {
  when (change.kindCase) {
    KindCase.UNREAD_COUNT -> {
      val unread = change.unreadCount
      upsert(UnreadCountRow(unread.groupId, unread.threadId, unread.count, unread.mentions, unread.shifts))
    }
    KindCase.BLOCK -> if (change.block.on) upsert(BlockRow(change.block.userId)) else deleteBlock(change.block.userId)
    KindCase.CHAT_MUTE -> {
      val mute = change.chatMute
      if (mute.muted) upsert(ChatMuteRow(mute.groupId, mute.threadId)) else deleteChatMute(mute.groupId, mute.threadId)
    }
    KindCase.CHAT_NOTIFICATIONS -> {
      val settings = change.chatNotifications
      // シフトの変更はいつも通知 unset is on, as before the user sets it.
      upsert(ChatNotificationSettingsRow(mentionsWhenMuted = settings.mentionsWhenMuted, shiftsWhenMuted = !settings.hasShiftsWhenMuted() || settings.shiftsWhenMuted))
    }
    else -> return false
  }
  return true
}

/** A Reset of the user's socket: what it says of the chats comes again with everything else. */
internal suspend fun SyncDao.resetUserChats() {
  deleteAllUnreadCounts()
  deleteBlocks()
  deleteChatMutes()
  deleteChatNotificationSettings()
}

/** Erases every chat the database holds, with the user's data (`eraseUserData`). */
internal suspend fun SyncDao.eraseChats() {
  deleteAllChatLines()
  deleteAllReadMarks()
  deleteAllChatOutbox()
  deleteAllChatDrafts()
  resetUserChats()
}

/** Puts the member's [edit] in the group's chat outbox, made at the device's corrected [now]; its op_id. */
internal suspend fun SyncDao.chatEdit(groupId: String, now: Long, edit: ChatEdit.Builder.() -> Unit): String {
  val made = ChatEdit.newBuilder().setOpId(newId()).apply(edit).build()
  insert(ChatOutboxRow(groupId = groupId, opId = made.opId, edit = made.toByteArray(), madeAtMs = state().corrected(now)))
  return made.opId
}

/** When the line [edit] sends stops going by itself, by the server's time; null for an edit that sends no line. */
internal fun ChatOutboxRow.failsAt(edit: ChatEdit): Long? =
  if (edit.kindCase == ChatEdit.KindCase.SEND) madeAtMs + Chat.unsentAfterMs else null

/** Not sent at the server's time [now]: marked so, or a line whose wait is over, from that moment whatever runs then. */
internal fun ChatOutboxRow.notSent(edit: ChatEdit, now: Long): Boolean = failed || (failsAt(edit)?.let { it <= now } ?: false)

/** The row's edit. */
internal val ChatOutboxRow.chatEdit: ChatEdit
  get() = ChatEdit.parseFrom(edit)

/**
 * The group's edits after [after] still to send at the device's [now], in the order made, and the
 * last one's id, past those not sent, which wait for the member instead.
 */
internal suspend fun SyncDao.toSend(groupId: String, after: Long, now: Long): Pair<List<ChatEdit>, Long> {
  val corrected = state().corrected(now)
  val rows = chatOutbox(groupId, after)
  val going = rows.map { it.chatEdit to it }.filter { (edit, row) -> !row.notSent(edit, corrected) }.map { it.first }
  return going to (rows.lastOrNull()?.id ?: after)
}

/** The group's edits after [after] still to send at [now], as frames of up to `editsPerFrame`, and the last one's id. */
internal suspend fun SyncDao.chatFrames(groupId: String, after: Long, now: Long): Pair<List<ClientFrame>, Long> {
  val (edits, last) = toSend(groupId, after, now)
  val frames = edits.chunked(SyncLimits.editsPerFrame).map { chunk -> clientFrame { chatEdits = chatEdits { this.edits += chunk } } }
  return frames to last
}

/**
 * Of a frame's [edits] about to go out on a socket at [now], those still going (not taken back nor
 * not sent since the frame was made), each marked as gone out before it goes, so one taken back
 * from then on is taken back from the group too (`takeBack`).
 */
internal suspend fun SyncDao.goOut(edits: List<ChatEdit>, now: Long): List<ChatEdit> {
  val corrected = state().corrected(now)
  val going = chatEdits(edits.map { it.opId }).filter { !it.notSent(it.chatEdit, corrected) }.map { it.opId }.toSet()
  wentOut(going.toList())
  return edits.filter { it.opId in going }
}

/** The line [opId]'s photos to upload at the device's [now] (`PhotosUp.toUpload`), in its order. */
internal suspend fun SyncDao.photosToUpload(opId: String, now: Long): List<String> {
  val row = chatEdit(opId) ?: return emptyList()
  val edit = row.chatEdit
  if (edit.kindCase != ChatEdit.KindCase.SEND) return emptyList()
  return row.up.toUpload(edit.send.content.photoIds, state().corrected(now))
}

/** The line [opId]'s photo [photoId] went up, its upload begun at the device's time [began]. */
internal suspend fun SyncDao.photoUp(opId: String, photoId: String, began: Long) {
  val row = chatEdit(opId) ?: return
  val up = row.up.adding(photoId, state().corrected(began))
  photosUp(opId, up.ids.joinToString(","), up.atMs)
}

/** The line [opId] still goes at the device's [now]: in the outbox, and neither stopped nor waited too long. */
internal suspend fun SyncDao.stillGoing(opId: String, now: Long): Boolean {
  val row = chatEdit(opId) ?: return false
  return !row.notSent(row.chatEdit, state().corrected(now))
}

/**
 * The line [opId]'s photos are all up: it goes now if still going (not stopped with ×, taken back
 * or waited too long), and is from then on past ×; true for it to be sent.
 */
internal suspend fun SyncDao.sendOnceUp(opId: String, now: Long): Boolean {
  if (!stillGoing(opId, now)) return false
  markSending(opId)
  return true
}

/**
 * The photos of the lines [changes] take back, as the device held them before: let go of from the
 * device as the group takes the line back (spec/chat.md, Photos). Read in the transaction the
 * changes are taken in, before them.
 */
internal suspend fun SyncDao.photosLetGo(changes: List<Change>, groupId: String): List<String> =
  changes
    .filter { it.kindCase == KindCase.CHAT_LINE && it.chatLine.content.kindCase == ChatContent.KindCase.UNSENT }
    .flatMap { change ->
      val held = line(groupId, change.chatLine.threadId, change.chatLine.seq) ?: return@flatMap emptyList()
      WireLine.parseFrom(held.line).content.photoIds
    }

/**
 * The photos of the group's lines the device holds, let go of with them as they are reset (the
 * lines taken back while away come again only as lines taken back) or the group is left
 * (spec/chat.md, Photos). Read in the transaction that lets go of the lines, before it does.
 */
internal suspend fun SyncDao.photosHeld(groupId: String): List<String> =
  listOf(LineKind.Photos, LineKind.Sticker).flatMap { kind -> linesOf(groupId, kind.key).flatMap { WireLine.parseFrom(it).content.photoIds } }

/**
 * The groups [changes] say the user left (or was taken out of), each with the photos the device
 * holds of it: its lines', its members' faces and its mark's. Read in the transaction the changes
 * are taken in, before them.
 */
internal suspend fun SyncDao.placesLeft(changes: List<Change>): Map<String, List<String>> =
  changes
    .filter { it.kindCase == KindCase.MEMBERSHIP && it.membership.left }
    .associate { it.membership.groupId.let { groupId -> groupId to photosHeld(groupId) + groupFaces(groupId) } }

/**
 * The edits an Acked names stop waiting, but for the sends the group [refused]: those stay as lines
 * not sent (spec/chat.md, Lines on their way), which the group does not have.
 */
internal suspend fun SyncDao.acknowledgeChat(opIds: List<String>, refused: List<String>) {
  failChatEdits(refused)
  deleteChatEdits(opIds - refused.toSet())
}

/**
 * The groups with edits still to send at the device's [now], of their chats or of their members'
 * calendars (Editors), and when the next of the chats' stops going by itself, by the device's clock.
 */
internal suspend fun SyncDao.groupsToSend(now: Long): Timed<Set<String>> {
  val state = state()
  val corrected = state.corrected(now)
  val going = chatOutbox().map { it.chatEdit to it }.filter { (edit, row) -> !row.notSent(edit, corrected) }
  val next = going.mapNotNull { (edit, row) -> row.failsAt(edit) }.minOrNull()
  return Timed(going.map { it.second.groupId }.toSet() + editorOutboxGroups(), next?.let { it - state.offsetMs })
}

/** A value read now, and when, by the device's clock, it may change by time alone; null for never. */
internal data class Timed<T>(val value: T, val changesAt: Long?)

/**
 * What [read] gives at the device's time, now, and again as [tables] change and at the time it
 * says it changes by time alone (a line's wait running out), whatever else runs then.
 */
@OptIn(ExperimentalCoroutinesApi::class)
internal fun <T> AppDatabase.observe(vararg tables: String, now: () -> Long, read: suspend SyncDao.(now: Long) -> Timed<T>): Flow<T> =
  // The device's time is corrected by each Welcome (HLC): a line judged to have waited too long by
  // the clock before may not have, and the other way about.
  combine(invalidationTracker.createFlow(*tables), sync().offsetMs().distinctUntilChanged()) { _, _ -> }
    .transformLatest {
      while (true) {
        val timed = read { read(now()) }
        emit(timed.value)
        val at = timed.changesAt ?: break
        delay(maxOf(at - now(), 0))
      }
    }
    .distinctUntilChanged()
