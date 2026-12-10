/// A calendar's id, and whose it is: one of the person's own, or one of a
/// group member's that they may edit (spec/sync-protocol.md, Editors).
/// Whatever reads or enters a calendar takes one, and whose it is says
/// only which tables hold it (CalendarRows.swift) and which outbox its
/// edits wait in (`OwnValues.edit(_:of:)`).
public struct CalendarID: Hashable, Sendable {
  /// Whose it is, and the group they let the person edit it in.
  public struct Owner: Hashable, Sendable {
    public let groupID: String
    public let userID: String

    public init(groupID: String, userID: String) {
      self.groupID = groupID
      self.userID = userID
    }
  }

  /// Its owner's id for it, as the wire carries it: `""` for the one there
  /// was before calendars, a UUID for one made since.
  public let id: String
  /// Nil for the person's own.
  public let owner: Owner?

  public init(_ id: String, of owner: Owner? = nil) {
    self.id = id
    self.owner = owner
  }

  /// The calendar whichever group it is reached by, as `HiddenCalendars`
  /// names it.
  var key: CalendarKey { CalendarKey(ownerID: owner?.userID, id: id) }
}

/// A calendar and whose it is, nil for the person's own.
struct CalendarKey: Hashable, Sendable {
  let ownerID: String?
  let id: String
}

/// As the device keeps it in its settings and links: the person's own by
/// its id alone, as before there were others, and someone else's as
/// "{group}/{owner}/{id}".
extension CalendarID: RawRepresentable, Codable, CodingKeyRepresentable {
  public init(rawValue: String) {
    let parts = rawValue.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    if parts.count == 3 {
      self.init(parts[2], of: Owner(groupID: parts[0], userID: parts[1]))
    } else {
      self.init(rawValue)
    }
  }

  public var rawValue: String {
    owner.map { "\($0.groupID)/\($0.userID)/\(id)" } ?? id
  }
}

/// A literal is one of the person's own.
extension CalendarID: ExpressibleByStringLiteral {
  public init(stringLiteral id: String) {
    self.init(id)
  }
}
