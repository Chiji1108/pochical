import Foundation
import PochicalProto
import SQLiteData

/// The user's own values on the device (spec/sync-protocol.md, Outbox):
/// for each value, the last change the server sent apart from the device's
/// own edits of it still waiting, and the tables of Tables.swift showing
/// the latest waiting edit's value, else the server's. The device never
/// compares clocks to choose: the server has, and its Changes come before
/// the Acked that ends a wait (spec/vectors/local-edits.json). A new job's
/// order waiting hides the days' shifts and times it takes back
/// (spec/vectors/order-clears.json), until its Acked.
public enum OwnValues {
  /// A local edit, stamped with its clock: it shows at once and waits in
  /// the outbox until the server acknowledges it. `clearFrom` is a
  /// repeating-orders edit's.
  public static func edit(
    _ change: Pochical_V1_Change, opID: String, clearFrom: Day? = nil, in db: Database
  ) throws {
    guard let key = change.valueKey else {
      return
    }
    if let calendar = change.ownCalendarID, try isGone(calendar, in: db) {
      throw CalendarGone()
    }
    let data = try change.serializedData()
    try OutboxEdit.insert {
      OutboxEdit.Draft(opID: opID, key: key, change: data, clearFrom: clearFrom?.key)
    }
    .execute(db)
    try show(change, floors: try waitingFloors(in: db), in: db)
    if let clearFrom, case .repeatOrders(let orders) = change.kind {
      try showDays(from: [(orders.calendarID, clearFrom.key)], in: db)
    }
  }

  /// A local edit of a value of `calendar`: the person's own as above, and
  /// one of someone else's, which they may edit, in its group's outbox
  /// (EditorEdits.swift).
  static func edit(
    _ change: Pochical_V1_Change, of calendar: CalendarID, clearFrom: Day? = nil, in db: Database
  ) throws {
    if let owner = calendar.owner {
      try EditorEdits.put(change, of: calendar, owner: owner, clearFrom: clearFrom, in: db)
    } else {
      try edit(change, opID: UUID().uuidString.lowercased(), clearFrom: clearFrom, in: db)
    }
  }

  /// A change from the server: the value's from now on, shown unless an
  /// edit of it still waits.
  public static func take(_ change: Pochical_V1_Change, in db: Database) throws {
    guard let key = change.valueKey else {
      return
    }
    let data = try change.serializedData()
    try ServerValue.upsert { ServerValue(key: key, change: data) }.execute(db)
    if try !isWaiting(key, in: db) {
      try show(change, floors: try waitingFloors(in: db), in: db)
    }
  }

  /// The edits an Acked names stop waiting, and a value with none left
  /// shows the server's: by then the edit's own, the correction for it, or
  /// the newer value it lost to.
  public static func acknowledge(_ opIDs: [String], in db: Database) throws {
    let acked = try OutboxEdit.where { $0.opID.in(opIDs) }.fetchAll(db)
    try OutboxEdit.where { $0.opID.in(opIDs) }.delete().execute(db)
    // Read once the acked edits are gone: an acked order hides nothing.
    let floors = try waitingFloors(in: db)
    var shown: Set<String> = []
    for edit in acked where shown.insert(edit.key).inserted {
      if try isWaiting(edit.key, in: db) {
        continue
      }
      let server = try ServerValue.find(edit.key).fetchOne(db)
      let change = try Pochical_V1_Change(serializedBytes: server?.change ?? edit.change)
      try show(server == nil ? change.cleared : change, floors: floors, in: db)
    }
    try showDays(from: try clearing(acked), in: db)
  }

  /// A Reset: the server's values go, and the outbox stays.
  public static func reset(in db: Database) throws {
    try ServerValue.delete().execute(db)
    try DayRow.delete().execute(db)
    try PatternRow.delete().execute(db)
    try PatternOrderRow.delete().execute(db)
    try RepeatOrderRow.delete().execute(db)
    try CalendarRow.delete().execute(db)
    try CalendarOrderRow.delete().execute(db)
    try CalendarShareRow.delete().execute(db)
    try HiddenCalendarRow.delete().execute(db)
    try CoworkerRow.delete().execute(db)
    try CoworkerOrderRow.delete().execute(db)
    try PreferenceRow.delete().execute(db)
    let floors = try waitingFloors(in: db)
    for edit in try OutboxEdit.order(by: \.id).fetchAll(db) {
      try show(Pochical_V1_Change(serializedBytes: edit.change), floors: floors, in: db)
    }
  }

  private static func isWaiting(_ key: String, in db: Database) throws -> Bool {
    try OutboxEdit.where { $0.key.eq(key) }.fetchCount(db) > 0
  }

  /// Where each of `edits` that is a new job's order takes the days back
  /// from: its calendar, and the day, "YYYY-MM-DD".
  static func clearing(_ edits: [OutboxEdit]) throws -> [(String, String)] {
    try edits.compactMap { edit in
      guard let from = edit.clearFrom,
        case .repeatOrders(let orders) = try Pochical_V1_Change(serializedBytes: edit.change).kind
      else { return nil }
      return (orders.calendarID, from)
    }
  }

  /// Shows again each of a calendar's day values from the earliest of its
  /// `starts`, "YYYY-MM-DD", the latest waiting edit's, else the server's:
  /// what a new job's order waiting takes back changes there as it starts
  /// or stops waiting, or as its clock moves (Sync.restamp).
  static func showDays(from starts: [(String, String)], in db: Database) throws {
    var earliest: [String: String] = [:]
    for (calendar, from) in starts {
      earliest[calendar] = min(earliest[calendar] ?? from, from)
    }
    guard !earliest.isEmpty else { return }
    let floors = try waitingFloors(in: db)
    for (calendar, from) in earliest {
      // Keys of day values run "day/YYYY-MM-DD/field" under the
      // calendar's; "0" comes after "/".
      let first = Pochical_V1_Change.key("day/\(from)", of: calendar)
      let end = Pochical_V1_Change.key("day0", of: calendar)
      var shown: [String: Data] = [:]
      for value in try ServerValue.where({ $0.key >= first && $0.key < end }).fetchAll(db) {
        shown[value.key] = value.change
      }
      // In outbox order, so each value ends at its latest waiting edit.
      for edit in try OutboxEdit.where({ $0.key >= first && $0.key < end }).order(by: \.id)
        .fetchAll(db)
      {
        shown[edit.key] = edit.change
      }
      for data in shown.values {
        try show(Pochical_V1_Change(serializedBytes: data), floors: floors, in: db)
      }
    }
  }

  /// The new job's orders waiting in the outbox, by calendar, each taking
  /// back the calendar's days from its start set before it (givesWay);
  /// read once for the values shown together.
  private static func waitingFloors(in db: Database) throws -> [String: [OrderFloor]] {
    var floors: [String: [OrderFloor]] = [:]
    for edit in try OutboxEdit.where({ $0.clearFrom.isNot(nil) }).fetchAll(db) {
      let change = try Pochical_V1_Change(serializedBytes: edit.change)
      guard let from = edit.clearFrom, case .repeatOrders(let orders) = change.kind,
        let hlc = change.hlc
      else { continue }
      floors[orders.calendarID, default: []].append(OrderFloor(from: from, clock: Clock(hlc)))
    }
    return floors
  }

  /// Writes a value into the tables that show it; a day's shift or time
  /// that gives way to one of `floors` shows cleared until the server
  /// settles it.
  private static func show(
    _ change: Pochical_V1_Change, floors: [String: [OrderFloor]], in db: Database
  ) throws {
    switch change.kind {
    case .day(let value):
      let match = DayRow.where { $0.calendarID.eq(value.calendarID) && $0.date.eq(value.date) }
      let empty = DayRow(date: value.date, calendarID: value.calendarID)
      var row = try match.fetchOne(db) ?? empty
      let takenBack =
        value.hasHlc
        && floors[value.calendarID, default: []].contains {
          givesWay(date: value.date, field: value.field, set: Clock(value.hlc), floor: $0)
        }
      let field = value.hasValue && !takenBack ? value.value : nil
      switch value.field {
      case .pattern: row.pattern = field
      case .start: row.start = field
      case .end: row.end = field
      case .note: row.note = field
      case .people: row.people = field
      case .unspecified, .UNRECOGNIZED: return
      }
      try match.delete().execute(db)
      if row != empty {
        try DayRow.insert { row }.execute(db)
      }
    case .pattern(let value):
      try PatternRow.where { $0.calendarID.eq(value.calendarID) && $0.id.eq(value.id) }
        .delete().execute(db)
      if value.hasPattern {
        let row = PatternRow(id: value.id, value.pattern, calendarID: value.calendarID)
        try PatternRow.insert { row }.execute(db)
      }
    case .patternOrder(let order):
      try PatternOrderRow.where { $0.calendarID.eq(order.calendarID) }.delete().execute(db)
      for (position, id) in order.ids.enumerated() {
        let row = PatternOrderRow(position: position, patternID: id, calendarID: order.calendarID)
        try PatternOrderRow.insert { row }.execute(db)
      }
    case .repeatOrders(let orders):
      try RepeatOrderRow.where { $0.calendarID.eq(orders.calendarID) }.delete().execute(db)
      for (position, order) in orders.orders.enumerated() {
        let row = RepeatOrderRow(position: position, order, of: orders.calendarID)
        try RepeatOrderRow.insert { row }.execute(db)
      }
    case .calendar(let value):
      try CalendarMoves.keep(value, of: "", in: db)
      try CalendarRow.find(value.id).delete().execute(db)
      if value.hasCalendar {
        let row = CalendarRow(id: value.id, calendar: try value.calendar.serializedData())
        try CalendarRow.insert { row }.execute(db)
      }
    case .calendarOrder(let order):
      try CalendarOrderRow.delete().execute(db)
      for (position, id) in order.ids.enumerated() {
        try CalendarOrderRow.insert { CalendarOrderRow(position: position, calendarID: id) }
          .execute(db)
      }
    case .calendarShares(let shares):
      let row = CalendarShareRow(
        groupID: shares.groupID, shares: try shares.serializedData())
      try CalendarShareRow.upsert { row }.execute(db)
    case .hiddenCalendars(let hidden):
      try HiddenCalendarRow.delete().execute(db)
      for calendar in hidden.calendars {
        let row = HiddenCalendarRow(ownerID: calendar.ownerID, calendarID: calendar.calendarID)
        try HiddenCalendarRow.insert { row }.execute(db)
      }
    case .coworker(let value):
      if value.hasName {
        let row = CoworkerRow(id: value.id, name: value.name)
        try CoworkerRow.upsert { row }.execute(db)
      } else {
        try CoworkerRow.find(value.id).delete().execute(db)
      }
    case .coworkerOrder(let order):
      try CoworkerOrderRow.delete().execute(db)
      for (position, id) in order.ids.enumerated() {
        try CoworkerOrderRow.insert { CoworkerOrderRow(position: position, coworkerID: id) }
          .execute(db)
      }
    case .preference(let value):
      if value.hasMessage {
        let row = PreferenceRow(key: value.key, value: value.message)
        try PreferenceRow.upsert { row }.execute(db)
      } else {
        try PreferenceRow.find(value.key).delete().execute(db)
      }
    case .memberDay, .memberPattern, .memberRepeatOrders, .membership, .unreadCount, .block, .chatMute, .chatNotifications, .profile,
      .groupProfile,
      .member,
      .chatLine, .readMark, .entryFinished, .memberCalendar, .memberPatternOrder, nil:
      return
    }
  }
}

extension Pochical_V1_Change {
  /// Which of the user's own values the change is of: one a day's field,
  /// a pattern, a coworker or a calendar, one each for the orders and the
  /// calendars kept off home, and one a group for the calendars it is shown. A calendar's days, patterns and
  /// orders are under `calendar/{id}/`, but the `""` calendar's, kept as
  /// before calendars. Nil for what is not the user's own.
  var valueKey: String? {
    switch kind {
    case .day(let value):
      switch value.field {
      case .unspecified, .UNRECOGNIZED: nil
      default: Self.key("day/\(value.date)/\(value.field.rawValue)", of: value.calendarID)
      }
    case .pattern(let value): Self.key("pattern/\(value.id)", of: value.calendarID)
    case .patternOrder(let order): Self.key("patternOrder", of: order.calendarID)
    case .repeatOrders(let orders): Self.key("repeatOrders", of: orders.calendarID)
    case .coworker(let value): "coworker/\(value.id)"
    case .coworkerOrder: "coworkerOrder"
    case .preference(let value): "preference/\(value.key)"
    case .calendar(let value): "calendars/\(value.id)"
    case .calendarOrder: "calendarOrder"
    case .hiddenCalendars: "hiddenCalendars"
    case .calendarShares(let shares): "calendarShares/\(shares.groupID)"
    case .memberDay, .memberPattern, .memberRepeatOrders, .membership, .unreadCount, .block, .chatMute, .chatNotifications, .profile,
      .groupProfile,
      .member,
      .chatLine, .readMark, .entryFinished, .memberCalendar, .memberPatternOrder, nil:
      nil
    }
  }

  /// The person's calendar the value is of, or is: nil for a value of
  /// no one calendar, a memo among them.
  var ownCalendarID: String? {
    switch kind {
    case .day(let value): value.field == .note ? nil : value.calendarID
    case .pattern(let value): value.calendarID
    case .patternOrder(let order): order.calendarID
    case .repeatOrders(let orders): orders.calendarID
    case .calendar(let value): value.id
    default: nil
    }
  }

  static func key(_ key: String, of calendarID: String) -> String {
    calendarID.isEmpty ? key : "calendar/\(calendarID)/\(key)"
  }

  /// The same value, cleared: what shows of it with no server value.
  var cleared: Pochical_V1_Change {
    var change = Pochical_V1_Change()
    switch kind {
    case .day(var value):
      value.clearValue()
      change.day = value
    case .pattern(var value):
      value.clearPattern()
      change.pattern = value
    case .patternOrder(let value):
      change.patternOrder.calendarID = value.calendarID
    case .repeatOrders(let value):
      change.repeatOrders.calendarID = value.calendarID
    case .coworker(var value):
      value.clearName()
      change.coworker = value
    case .coworkerOrder:
      change.coworkerOrder = Pochical_V1_CoworkerOrder()
    case .preference(var value):
      value.clearMessage()
      change.preference = value
    case .calendar(var value):
      value.clearCalendar()
      change.calendar = value
    case .calendarOrder:
      change.calendarOrder = Pochical_V1_CalendarOrder()
    case .hiddenCalendars:
      change.hiddenCalendars = Pochical_V1_HiddenCalendars()
    case .calendarShares(let shares):
      change.calendarShares = .unset(for: shares.groupID)
    // The device edits none of these, so none is ever shown without the
    // server's.
    case .memberDay, .memberPattern, .memberRepeatOrders, .membership, .unreadCount, .block, .chatMute, .chatNotifications, .profile,
      .groupProfile,
      .member,
      .chatLine, .readMark, .entryFinished, .memberCalendar, .memberPatternOrder, nil:
      break
    }
    return change
  }
}

extension DayRow {
  init(date: String, calendarID: String) {
    self.init(
      date: date, pattern: nil, start: nil, end: nil, note: nil, people: nil,
      calendarID: calendarID)
  }
}

extension PatternRow {
  init(id: String, _ pattern: Pochical_V1_Pattern, calendarID: String) {
    self.init(
      id: id, name: pattern.name, emoji: pattern.emoji, symbol: pattern.symbol,
      icon: pattern.icon, color: Int(pattern.color),
      start: pattern.hasStart ? pattern.start : nil, end: pattern.hasEnd ? pattern.end : nil,
      countsAsOff: pattern.countsAsOff, nextDay: pattern.hasNextDay ? pattern.nextDay : nil,
      archived: pattern.archived, calendarID: calendarID)
  }
}

extension RepeatOrderRow {
  init(position: Int, _ order: Pochical_V1_RepeatOrder, of calendarID: String) {
    self.init(
      position: position, start: order.start, anchor: order.hasAnchor ? order.anchor : nil,
      sequence: order.sequence.joined(separator: " "), holidaysOff: order.holidaysOff,
      holidayShift: order.hasHolidayShift ? order.holidayShift : nil,
      holidayCountry: order.holidayCountry, calendarID: calendarID)
  }
}
