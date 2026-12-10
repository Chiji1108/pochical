import SQLiteData

extension OwnCalendar {
  /// One of the person's calendars as the database holds it, with only its
  /// own days and the memos in `days` when it names some. Its blank days
  /// read as not entered then, as which are off is the whole calendar's to
  /// say.
  public init(_ db: Database, of calendar: CalendarID, days: ClosedRange<Day>? = nil) throws {
    let rows =
      try days.map { days in
        try DayRow.of(calendar)
          .where { $0.date >= days.lowerBound.key && $0.date <= days.upperBound.key }
          .fetchAll(db)
      } ?? DayRow.of(calendar).fetchAll(db)
    self.init(
      days: rows, patterns: try PatternRow.of(calendar).fetchAll(db),
      patternOrder: try PatternOrderRow.of(calendar).fetchAll(db),
      orders: try RepeatOrderRow.of(calendar).fetchAll(db),
      coworkers: try OwnValues.coworkers(in: db),
      notes: try OwnValues.notes(in: db, days: days),
      blanks: days == nil ? try OwnValues.blanks(of: calendar, in: db) : .unentered)
  }
}

/// One of the person's calendars, read again as its days, patterns,
/// orders, blank days or coworkers change: each one read whole in one
/// transaction, so it never shows new days beside the patterns or the
/// coworkers before them.
public struct OwnCalendarRequest: FetchKeyRequest, Hashable {
  public let calendar: CalendarID

  public init(_ calendar: CalendarID) {
    self.calendar = calendar
  }

  public func fetch(_ db: Database) throws -> OwnCalendar {
    try OwnCalendar(db, of: calendar)
  }
}

/// What a calendar's switch is for (カレンダーの設定): the reminders, or
/// 自動で反映.
public enum CalendarSwitch: Hashable, Sendable {
  case remind, deviceCalendar
}

/// One of the person's calendars as listed, with its days.
public struct IdentifiedCalendar: Hashable, Sendable {
  public let kept: KeptCalendar
  public let calendar: OwnCalendar

  public init(_ kept: KeptCalendar, calendar: OwnCalendar) {
    self.kept = kept
    self.calendar = calendar
  }

  public var id: CalendarID { kept.id }
  /// Its name, as the person's calendars are listed.
  public var name: String { kept.name }
}

/// Every calendar of the person's whose switch is on, in their order, with
/// the user they are of, read in one transaction: what goes out of the
/// device under a user's name, as the events 自動で反映 marks
/// (spec/calendar.md, Reflecting automatically), is never one user's days
/// under another's id while the account changes.
public struct SwitchedCalendarsRequest: FetchKeyRequest, Hashable {
  public struct Value: Hashable, Sendable {
    /// The user whose data the database holds, empty while it is no
    /// one's: a new install's, or once erased.
    public let owner: String
    /// Each calendar the switch is on for, in their order.
    public let calendars: [IdentifiedCalendar]

    public static let empty = Value(owner: "", calendars: [])
  }

  public let reading: CalendarSwitch

  public init(_ reading: CalendarSwitch) {
    self.reading = reading
  }

  public func fetch(_ db: Database) throws -> Value {
    let calendars = try OwnValues.calendars(in: db).filter { kept in
      switch reading {
      case .remind: kept.reminds
      case .deviceCalendar: kept.addsToDeviceCalendar
      }
    }
    return Value(
      owner: try SyncState.find(1).fetchOne(db)?.owner ?? "",
      calendars: try calendars.map {
        IdentifiedCalendar($0, calendar: try OwnCalendar(db, of: $0.id))
      })
  }
}

/// One of the person's calendars as a screen reads it: as listed, nil
/// once it is gone, with its days, read in one transaction. The one
/// カレンダー shows, and each screen bound to the one shown as it opened,
/// which reads and writes that calendar alone whichever is shown
/// meanwhile.
public struct BoundCalendarRequest: FetchKeyRequest, Hashable {
  public struct Value: Hashable, Sendable {
    /// The calendar as listed, nil once it is gone.
    public let kept: KeptCalendar?
    public let calendar: OwnCalendar
    /// Read from the database at least once: before then the calendar is
    /// not known to be gone.
    public let read: Bool

    /// Before the first read.
    public static let unread = Value(kept: nil, calendar: .empty, read: false)
  }

  public let id: CalendarID

  public init(_ id: CalendarID) {
    self.id = id
  }

  public func fetch(_ db: Database) throws -> Value {
    Value(
      kept: try OwnValues.calendars(in: db).first { $0.id == id },
      calendar: try OwnCalendar(db, of: id), read: true)
  }
}
