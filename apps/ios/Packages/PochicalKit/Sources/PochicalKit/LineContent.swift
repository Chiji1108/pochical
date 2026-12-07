import Foundation
import PochicalProto
import SQLiteData

/// What a chat line is (spec/chat.md, What a line is): one thing to the
/// reader, so one kind of it.
public enum LineContent: Hashable, Sendable {
  case words(Words)
  /// The photos sent as the line, in the order sent: one, or several
  /// drawn as an album (spec/chat.md, Albums).
  case photos([LinePhoto])
  /// A sticker from the keyboard, alone (spec/chat.md, Stickers).
  case sticker(LineSticker)
  /// The days it shares with everyone's shifts, in order.
  case days([Day])
  case poll(Poll)
  /// A member's days as they changed in one go, in date order, which the
  /// group writes as theirs once they finish entering (spec/chat.md,
  /// Shifts changed).
  case shifts([ShiftChangeDay])
  /// A line from the app in 全体チャット (spec/chat.md, Notices).
  case notice(LineNotice)
  /// Taken back by its writer (送信取消): nothing of it is left.
  case unsent
  /// Sent in a one-to-one chat by someone the reader had blocked: shown as
  /// nothing.
  case hidden
  /// Of a kind this app does not know, from an app newer than itself:
  /// someone's message all the same, saying `unknownWords` in its place
  /// until the app is updated and takes its lines again.
  case unknown

  /// What a line of a kind this app does not know says in its place,
  /// wherever a line is drawn or named (`spec/vectors/chat.json`, content).
  public static let unknownWords = "このメッセージを見るには、アプリをアップデートしてください"

  public struct Words: Hashable, Sendable, Codable {
    public var text: String
    /// Changed after it was sent (編集済み).
    public var edited = false
    /// Its first link's page, under its words.
    public var preview: LinePreview?

    public init(text: String, edited: Bool = false, preview: LinePreview? = nil) {
      self.text = text
      self.edited = edited
      self.preview = preview
    }
  }

  /// Days put to the vote (spec/chat.md, Polls).
  public struct Poll: Hashable, Sendable, Codable {
    public var days: [Day]
    /// Who can come on each of its days, in the order they said so.
    public var votes: [DayVotes] = []
    /// The day it was settled on; none while open.
    public var decided: Day?

    public init(days: [Day], votes: [DayVotes] = [], decided: Day? = nil) {
      self.days = days
      self.votes = votes
      self.decided = decided
    }
  }

  public enum Kind: String, Codable, Sendable, QueryBindable {
    case words, photos, sticker, days, poll, shifts, notice, unsent, hidden, unknown
  }

  public var kind: Kind {
    switch self {
    case .words: .words
    case .photos: .photos
    case .sticker: .sticker
    case .days: .days
    case .poll: .poll
    case .shifts: .shifts
    case .notice: .notice
    case .unsent: .unsent
    case .hidden: .hidden
    case .unknown: .unknown
    }
  }

  /// The photos it carries, as the chat's photos have them: none for a
  /// line of anything else, a sticker's among them.
  public var photos: [LinePhoto] {
    if case .photos(let photos) = self { photos } else { [] }
  }

  /// Its sticker, none for a line of anything else.
  public var sticker: LineSticker? {
    if case .sticker(let sticker) = self { sticker } else { nil }
  }

  /// What it keeps among the group's photos, uploaded before it goes:
  /// its photos', or its sticker's; none for a line of anything else.
  public var photoIDs: [String] {
    switch self {
    case .photos(let photos): photos.map(\.id)
    case .sticker(let sticker): [sticker.id]
    case .words, .days, .poll, .shifts, .notice, .unsent, .hidden, .unknown: []
    }
  }

  /// Its words, none for a line of anything else.
  public var words: Words? {
    if case .words(let words) = self { words } else { nil }
  }

  /// The days it shares or puts to the vote, none for a line of anything
  /// else.
  public var days: [Day] {
    switch self {
    case .days(let days): days
    case .poll(let poll): poll.days
    case .words, .photos, .sticker, .shifts, .notice, .unsent, .hidden, .unknown: []
    }
  }

  /// The line's content as the group sent it. A kind this app does not
  /// know reaches it as none, the wire's field being one its content has
  /// not; a notice it cannot word is nothing to show.
  init(_ wire: Pochical_V1_ChatContent) {
    switch wire.kind {
    case .words(let words):
      self = .words(
        Words(
          text: words.text, edited: words.edited,
          preview: words.hasPreview ? LinePreview(words.preview) : nil))
    case .photos(let album): self = .photos(album.photos.map(LinePhoto.init))
    case .sticker(let sticker): self = .sticker(LineSticker(sticker))
    case .days(let days): self = .days(days.days.compactMap(Day.init))
    case .poll(let poll):
      self = .poll(
        Poll(
          days: poll.days.compactMap(Day.init),
          votes: poll.votes.compactMap { votes in
            Day(votes.day).map { DayVotes(day: $0, userIDs: votes.userIds) }
          },
          decided: Day(poll.decided)))
    case .shifts(let shifts): self = .shifts(shifts.days.compactMap(ShiftChangeDay.init))
    case .notice(let notice): self = LineNotice(notice).map(LineContent.notice) ?? .hidden
    case .unsent: self = .unsent
    case .hidden: self = .hidden
    case nil: self = .unknown
    }
  }

  /// The line a send makes, as the group will hold it: its words not
  /// changed yet, its poll open. Only this app writes its sends, each of a
  /// kind: one of none is nothing to show.
  init(_ wire: Pochical_V1_ChatSendContent) {
    var line = Pochical_V1_ChatContent()
    switch wire.kind {
    case .words(let words):
      line.words.text = words.text
      if words.hasPreview { line.words.preview = words.preview }
    case .photos(let album): line.photos = album
    case .sticker(let sticker): line.sticker = sticker
    case .days(let days): line.days = days
    case .poll(let poll): line.poll.days = poll.days
    case nil: line.hidden = Pochical_V1_ChatHidden()
    }
    self.init(line)
  }
}

extension Pochical_V1_ChatSendContent {
  /// What the send keeps among the group's photos, uploaded before it
  /// goes (`LineContent.photoIDs`).
  var photoIDs: [String] { LineContent(self).photoIDs }
}

/// Kept as JSON with its `kind`, the rest of a kind beside it.
extension LineContent: Codable {
  private enum Key: String, CodingKey {
    case kind, photos, sticker, days, shifts, notice
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    switch try container.decode(Kind.self, forKey: .kind) {
    case .words: self = .words(try Words(from: decoder))
    case .photos: self = .photos(try container.decode([LinePhoto].self, forKey: .photos))
    case .sticker: self = .sticker(try container.decode(LineSticker.self, forKey: .sticker))
    case .days: self = .days(try container.decode([Day].self, forKey: .days))
    case .poll: self = .poll(try Poll(from: decoder))
    case .shifts: self = .shifts(try container.decode([ShiftChangeDay].self, forKey: .shifts))
    case .notice: self = .notice(try container.decode(LineNotice.self, forKey: .notice))
    case .unsent: self = .unsent
    case .hidden: self = .hidden
    case .unknown: self = .unknown
    }
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(kind, forKey: .kind)
    switch self {
    case .words(let words): try words.encode(to: encoder)
    case .photos(let photos): try container.encode(photos, forKey: .photos)
    case .sticker(let sticker): try container.encode(sticker, forKey: .sticker)
    case .days(let days): try container.encode(days, forKey: .days)
    case .poll(let poll): try poll.encode(to: encoder)
    case .shifts(let days): try container.encode(days, forKey: .shifts)
    case .notice(let notice): try container.encode(notice, forKey: .notice)
    case .unsent, .hidden, .unknown: break
    }
  }
}

extension ChatLineRow.TableColumns {
  /// The line's kind, read from its content.
  var kind: some QueryExpression<LineContent.Kind> {
    #sql("json_extract(\(content), '$.kind')")
  }
}
