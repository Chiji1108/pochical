package app.pochical.kit

import kotlinx.serialization.SerializationException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// What the server pushes to an Android phone through FCM (spec/sync-protocol.md, Push): data alone,
// which the app words and shows itself, and the notifications a read takes back (spec/chat.md,
// Notifications).

/**
 * Words the app puts together itself, from a key in its strings and the arguments; [calendar] the
 * name of the calendar a line of shifts changed is of, where it has one of its own, and [owner]
 * whose it is, where an editor changed it.
 */
@Serializable
data class Localized(val key: String, val args: List<String>, val calendar: String = "", val owner: Owner? = null) {
  @Serializable data class Owner(val id: String, val name: String)
}

/** The keys of a chat line's body: a group chat's, its writer's name its first argument, and a one-to-one chat's. */
const val GROUP_LINE_KEY = "CHAT_GROUP_"
const val LINE_KEY = "CHAT_"

/**
 * The body the app words: its own when the app has words for its key ([known]), and else what
 * stands in for it, by keys the server never sends: a chat line's of a kind added after the app as
 * a message, from its writer where their name came, and any other as asking to update
 * (spec/vectors/chat.json, pushBody).
 */
fun Localized.body(known: (String) -> Boolean): Localized =
  when {
    known(key) -> this
    key.startsWith(GROUP_LINE_KEY) && args.isNotEmpty() -> Localized("CHAT_GROUP_MESSAGE", args.take(1))
    key.startsWith(LINE_KEY) -> Localized("CHAT_MESSAGE", emptyList())
    else -> Localized("UPDATE_TO_SEE", emptyList())
  }

/** A notification as the server words it: `data.alert`. */
@Serializable
data class PushedAlert(
  val title: Localized,
  val body: Localized,
  /** The chat it opens, and stacks with: a group's, or the chat with Pochical's people. */
  val groupId: String,
  val threadId: String,
  /** The line, for its writer and for taking it back once read; an answer from Pochical's people's too. */
  val line: Line? = null,
  /** The user's unread lines as what notifies, in every group. */
  val badge: Int = 0,
  /** Whom it is for: the device shows it only while signed in as them. */
  val recipientId: String,
) {
  @Serializable data class Line(val authorId: String, val seq: Long)
}

/**
 * The key of the body of the alert that a group ends soon (spec/sync-protocol.md, A group's end):
 * the group's own, of no line, its one argument the end in ms since the epoch, which the device
 * words as a day by its own clock.
 */
const val GROUP_ENDS = "GROUP_ENDS"

/** When the group ends, as a [GROUP_ENDS] body's argument says it; null for anything but one moment after the epoch. */
fun groupEndOf(body: Localized): Long? = body.args.singleOrNull()?.toLongOrNull()?.takeIf { it > 0 }

/** A chat read up to [readTo] on another of the user's devices: `data.withdraw`. */
@Serializable data class ChatWithdrawal(val groupId: String, val threadId: String, val readTo: Long)

/** What a push from the server says. */
sealed interface Pushed {
  data class Alert(val alert: PushedAlert) : Pushed

  data class Withdraw(val withdrawal: ChatWithdrawal) : Pushed
}

private val pushJson = Json { ignoreUnknownKeys = true }

/** What an FCM message's [data] says; null for data the server does not send. */
fun pushedOf(data: Map<String, String>): Pushed? =
  try {
    data["alert"]?.let { Pushed.Alert(pushJson.decodeFromString(it)) }
      ?: data["withdraw"]?.let { Pushed.Withdraw(pushJson.decodeFromString(it)) }
  } catch (e: SerializationException) {
    null
  } catch (e: IllegalArgumentException) {
    null
  }

/** A chat line's notification the device has shown: which chat and line it is of. */
data class NotifiedLine(val id: String, val groupId: String, val threadId: String, val seq: Long)

/**
 * The ids of the notifications shown that a read of one chat takes back, in the order shown: that
 * chat's lines at or before [readTo], all of them when null, the chat having nothing unread left
 * (spec/vectors/chat.json, withdrawn).
 */
fun withdrawn(shown: List<NotifiedLine>, groupId: String, threadId: String, readTo: Long?): List<String> =
  shown.filter { it.groupId == groupId && it.threadId == threadId && it.seq <= (readTo ?: Long.MAX_VALUE) }.map { it.id }

/**
 * What the device knows is read in each chat, for taking back the notifications of lines read
 * elsewhere: the chats with nothing unread left ([cleared]), and how far the user read each
 * ([marks]), their own reads still waiting included.
 */
data class ReadState(val cleared: Set<ChatKey> = emptySet(), val marks: Map<ChatKey, Long> = emptyMap())

/**
 * The ids of the notifications shown whose lines [read] says are read: the user's own read mark in
 * the chat is at or past them, or the chat has nothing unread left, as another device's read says
 * (spec/vectors/chat.json, readNotified).
 */
fun readNotified(shown: List<NotifiedLine>, read: ReadState): List<String> =
  shown.map { ChatKey(it.groupId, it.threadId) }.distinct().flatMap { chat ->
    val cleared = chat in read.cleared
    val mark = read.marks[chat]
    if (!cleared && mark == null) emptyList() else withdrawn(shown, chat.groupId, chat.threadId, if (cleared) null else mark)
  }
