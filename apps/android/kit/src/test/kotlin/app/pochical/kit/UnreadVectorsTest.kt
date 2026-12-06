package app.pochical.kit

import kotlinx.serialization.Serializable
import org.junit.Test

/** spec/vectors/unread.json: what notifies, and how 設定 › 通知 › チャット says so. */
class UnreadVectorsTest {
  @Serializable
  data class UnreadVectors(val notifying: List<Notifying>, val notificationsSummary: List<Summary>) {
    @Serializable data class Chat(val muted: Boolean, val read: List<String>, val unread: List<String>)

    @Serializable data class Group(val chats: List<Chat>)

    @Serializable
    data class Notifying(override val name: String, val mentionsWhenMuted: Boolean, val groups: List<Group>, val expected: Int) : VectorCase

    @Serializable data class SummaryGroup(val muted: Boolean, val directMuted: Boolean)

    @Serializable
    data class Summary(override val name: String, val allowed: Boolean, val groups: List<SummaryGroup>, val expected: String) :
      VectorCase
  }

  private val unread = vectors<UnreadVectors>("unread")

  @Test
  fun unreadLinesNotifyAsTheVectorsSay() =
    unread.notifying.checkEach({ it.expected }) { case ->
      case.groups.flatMap { it.chats }.sumOf { chat -> notifyingUnread(chat.unread.map { LineContent.Words(it) }, chat.muted, ChatNotificationState(mentionsWhenMuted = case.mentionsWhenMuted), "me") }
    }

  @Test
  fun theChatNotificationsRowSaysWhatTheVectorsSay() =
    unread.notificationsSummary.checkEach({ it.expected }) { case ->
      val muted =
        case.groups.withIndex().flatMap { (index, group) ->
          listOfNotNull(
            ChatKey("g$index", GROUP_THREAD).takeIf { group.muted },
            ChatKey("g$index", "direct:a:b").takeIf { group.directMuted },
          )
        }
      val summary = chatNotificationsSummary(case.groups.indices.map { "g$it" }, ChatNotificationState(muted.toSet()), case.allowed)
      // As the app words it.
      when (summary) {
        ChatNotificationsSummary.On -> "オン"
        ChatNotificationsSummary.Off -> "オフ"
        is ChatNotificationsSummary.Groups -> "${summary.count}グループ"
      }
    }
}
