import Foundation
import PochicalProto
import SQLiteData

/// A chat whose notifications the user turned off (spec/chat.md,
/// Notifications), as their User DO sends it.
@Table("chatMutes")
struct ChatMuteRow: Hashable, Sendable {
  var groupID: String
  var threadID: String
}

/// メンションはいつも通知 and シフトの変更はいつも通知, once the user has set
/// them; the second none until set, as on.
@Table("chatNotificationSettings")
struct ChatNotificationSettingsRow: Hashable, Sendable {
  @Column(primaryKey: true)
  var id = 1
  var mentionsWhenMuted: Bool
  var shiftsWhenMuted: Bool?
}

extension DatabaseMigrator {
  mutating func registerChatNotifications() {
    registerMigration("Keep the chats turned off") { db in
      try #sql(
        """
        CREATE TABLE "chatMutes" (
          "groupID" TEXT NOT NULL,
          "threadID" TEXT NOT NULL,
          PRIMARY KEY ("groupID", "threadID")
        ) STRICT
        """
      )
      .execute(db)
      try #sql(
        """
        CREATE TABLE "chatNotificationSettings" (
          "id" INTEGER PRIMARY KEY NOT NULL CHECK ("id" = 1),
          "mentionsWhenMuted" INTEGER NOT NULL
        ) STRICT
        """
      )
      .execute(db)
    }
  }

  /// シフトの変更はいつも通知 beside メンションはいつも通知, none as on, and
  /// how many of a chat's unread lines are shifts changed beside how many
  /// mention the user (spec/chat.md, Shifts changed).
  mutating func registerShiftsWhenMuted() {
    registerMigration("Keep shifts changed notifying in chats turned off") { db in
      try #sql(
        """
        ALTER TABLE "chatNotificationSettings" ADD COLUMN "shiftsWhenMuted" INTEGER
        """
      )
      .execute(db)
      try #sql(
        """
        ALTER TABLE "unreadCounts" ADD COLUMN "shifts" INTEGER NOT NULL DEFAULT 0
        """
      )
      .execute(db)
    }
  }
}

/// A chat, by its group (or place) and thread.
public struct ChatKey: Hashable, Sendable {
  public var groupID: String
  public var threadID: String

  public init(groupID: String, threadID: String) {
    self.groupID = groupID
    self.threadID = threadID
  }
}

/// The user's chat notifications: the chats turned off, and whether
/// mentions and members' shifts changed notify in them.
public struct ChatNotificationState: Hashable, Sendable {
  /// Each chat turned off.
  public internal(set) var muted: Set<ChatKey> = []
  /// メンションはいつも通知: on until the user turns it off.
  public var mentionsWhenMuted = true
  /// シフトの変更はいつも通知: on until the user turns it off.
  public var shiftsWhenMuted = true

  public init() {}

  public func isMuted(_ threadID: String, in groupID: String) -> Bool {
    muted.contains(ChatKey(groupID: groupID, threadID: threadID))
  }
}

public enum ChatNotifications {
  /// A chat turned off or on again, from the user's socket.
  static func take(_ mute: Pochical_V1_ChatMute, in db: Database) throws {
    let chat = ChatMuteRow.where { $0.groupID.eq(mute.groupID) && $0.threadID.eq(mute.threadID) }
    if mute.muted {
      try chat.delete().execute(db)
      try ChatMuteRow.insert { ChatMuteRow(groupID: mute.groupID, threadID: mute.threadID) }
        .execute(db)
    } else {
      try chat.delete().execute(db)
    }
  }

  /// メンションはいつも通知 and シフトの変更はいつも通知, from the user's
  /// socket; the second unset is on.
  static func take(_ settings: Pochical_V1_ChatNotifications, in db: Database) throws {
    try ChatNotificationSettingsRow.upsert {
      ChatNotificationSettingsRow(
        mentionsWhenMuted: settings.mentionsWhenMuted,
        shiftsWhenMuted: settings.hasShiftsWhenMuted ? settings.shiftsWhenMuted : nil)
    }
    .execute(db)
  }

  public static func state(in db: Database) throws -> ChatNotificationState {
    var state = ChatNotificationState()
    state.muted = Set(
      try ChatMuteRow.fetchAll(db).map { ChatKey(groupID: $0.groupID, threadID: $0.threadID) })
    let settings = try ChatNotificationSettingsRow.fetchOne(db)
    state.mentionsWhenMuted = settings?.mentionsWhenMuted ?? true
    state.shiftsWhenMuted = settings?.shiftsWhenMuted ?? true
    return state
  }

  /// A Reset: they come again with everything else.
  static func reset(in db: Database) throws {
    try ChatMuteRow.delete().execute(db)
    try ChatNotificationSettingsRow.delete().execute(db)
  }
}

/// The user's chat notifications, read again as they change.
public struct ChatNotificationsRequest: FetchKeyRequest, Hashable {
  public init() {}

  public func fetch(_ db: Database) throws -> ChatNotificationState {
    try ChatNotifications.state(in: db)
  }
}

/// 設定 › 通知 › チャット's value, for the user's groups `groupIDs`: オン while
/// every group's chat notifies, オフ while none does or notifications are
/// not allowed, else how many do (spec/vectors/unread.json,
/// notificationsSummary).
public func chatNotificationsSummary(
  groupIDs: [String], notifications: ChatNotificationState, allowed: Bool
) -> String {
  let heard = groupIDs.count { !notifications.isMuted(groupThread, in: $0) }
  if !allowed || heard == 0 { return "オフ" }
  return heard == groupIDs.count ? "オン" : "\(heard)グループ"
}

extension ChatNotificationState {
  /// The note under a group chat's switch: what still notifies with it
  /// off, none when nothing does (spec/chat.md, Notifications).
  public var mutedNote: String? {
    let heard = [mentionsWhenMuted ? "自分へのメンション" : nil, shiftsWhenMuted ? "シフトの変更" : nil]
      .compactMap(\.self)
    return heard.isEmpty ? nil : "オフにしても、\(heard.joined(separator: "と"))は通知されます。"
  }
}

/// How many of a chat's unread lines count, as what notifies, from the
/// count of them, of their mentions of the reader and of the members'
/// shifts changed among them: all of them in a chat that is on; in one
/// turned off only the mentions, while mentions always notify, and the
/// shifts changed, while those always notify (spec/chat.md, Unread lines).
func notifyingCount(
  count: Int, mentions: Int, shifts: Int, muted: Bool, notifications: ChatNotificationState
) -> Int {
  guard muted else { return count }
  return (notifications.mentionsWhenMuted ? mentions : 0)
    + (notifications.shiftsWhenMuted ? shifts : 0)
}

extension GroupCalls {
  /// Turns a chat's notifications off or on again; the device hears of it
  /// from the user's socket.
  public func setChatMuted(_ threadID: String, in groupID: String, muted: Bool) async throws {
    var request = Pochical_V1_SetChatMutedRequest()
    request.groupID = groupID
    request.threadID = threadID
    request.muted = muted
    _ = try await users.setChatMuted(request: request, headers: headers()).result.get()
  }

  /// Sets メンションはいつも通知 and シフトの変更はいつも通知 for the
  /// account.
  public func setChatNotifications(mentionsWhenMuted: Bool, shiftsWhenMuted: Bool) async throws {
    var request = Pochical_V1_SetChatNotificationsRequest()
    request.mentionsWhenMuted = mentionsWhenMuted
    request.shiftsWhenMuted = shiftsWhenMuted
    _ = try await users.setChatNotifications(request: request, headers: headers())
      .result.get()
  }
}
