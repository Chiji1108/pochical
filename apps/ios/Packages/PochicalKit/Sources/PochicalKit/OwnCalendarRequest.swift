import SQLiteData

extension OwnCalendar {
  /// The person's own calendar as the database holds it, the base
  /// calendar's, with only the own days in `days` when it names some. Its
  /// blank days read as not entered then, as which are off is the whole
  /// calendar's to say.
  public init(_ db: Database, days: ClosedRange<Day>? = nil) throws {
    let rows =
      try days.map { days in
        try DayRow.base.where { $0.date >= days.lowerBound.key && $0.date <= days.upperBound.key }
          .fetchAll(db)
      } ?? DayRow.base.fetchAll(db)
    self.init(
      days: rows, patterns: try PatternRow.base.fetchAll(db),
      patternOrder: try PatternOrderRow.base.fetchAll(db),
      orders: try RepeatOrderRow.base.fetchAll(db), coworkers: try OwnValues.coworkers(in: db),
      blanks: days == nil ? try OwnValues.blanks(in: db) : .unentered)
  }
}

/// The person's own calendar, read again as its days, patterns, orders,
/// blank days or coworkers change: each one read whole in one transaction, so it never
/// shows new days beside the patterns or the coworkers before them.
public struct OwnCalendarRequest: FetchKeyRequest, Hashable {
  public init() {}

  public func fetch(_ db: Database) throws -> OwnCalendar {
    try OwnCalendar(db)
  }
}

/// The person's own calendar with the user it is of, read in one
/// transaction: what goes out of the device under a user's name, as the
/// events 自動で反映 marks (spec/calendar.md, Reflecting automatically),
/// is never one user's days under another's id while the account changes.
public struct OwnedCalendarRequest: FetchKeyRequest, Hashable {
  public struct Value: Hashable, Sendable {
    /// The user whose data the database holds, empty while it is no
    /// one's: a new install's, or once erased.
    public let owner: String
    public let calendar: OwnCalendar

    public static let empty = Value(owner: "", calendar: .empty)
  }

  public init() {}

  public func fetch(_ db: Database) throws -> Value {
    Value(owner: try SyncState.find(1).fetchOne(db)?.owner ?? "", calendar: try OwnCalendar(db))
  }
}
