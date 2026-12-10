import Foundation
import PochicalDesign
import PochicalProto
import SQLiteData

extension OwnValues {
  /// Enters `shift` on `day` as ポチポチ入力 does (spec/shift-patterns.md,
  /// The next day), or clears the day for nil, keeping only what differs
  /// from the repeating orders as the person's own. `now` is the device's
  /// time in milliseconds. True when a day changed.
  @discardableResult
  public static func enter(
    _ shift: PatternID?, on day: Day, of id: CalendarID, now: Int64, in db: Database
  ) throws -> Bool {
    let next = day.adding(days: 1)
    let calendar = try OwnCalendar(db, of: id, days: day...next)
    let shown = calendar.shown(from: day, through: next)
    let entered = enteringShift(shift, on: day, in: shown, patterns: calendar.patternsByID)
    var edits: [Day: DayEntry?] = [:]
    for changed in [day, next] where entered[changed] != shown[changed] {
      edits[changed] = entered[changed]
    }
    return try setShown(edits, calendar: calendar, of: id, now: now, in: db)
  }

  /// Enters `shift` on `day` from a group's table and finishes with it
  /// (spec/calendar.md, From a group's table). The person's own days show
  /// in that table at once, as someone else's do, rather than once the
  /// group sends them back.
  public static func enter(
    _ shift: PatternID?, on day: Day, of id: CalendarID, fromTableOf groupID: String, today: Day,
    now: Int64, in db: Database
  ) throws {
    guard try enter(shift, on: day, of: id, now: now, in: db) else { return }
    try finishEntering(today: today, of: id, in: db)
    if id.owner == nil {
      try GroupSync.showOwn([day, day.adding(days: 1)], of: id, in: groupID, db: db)
    }
  }

  /// Puts `shift` on each of `days`, as filling the blanks 完了 asks about
  /// does (spec/shift-patterns.md, Blanks when entering ends). True when a
  /// day changed.
  @discardableResult
  public static func fill(
    _ days: [Day], with shift: PatternID, of id: CalendarID, now: Int64, in db: Database
  ) throws -> Bool {
    guard let first = days.min(), let last = days.max() else {
      return false
    }
    let calendar = try OwnCalendar(db, of: id, days: first...last)
    let edits = Dictionary(
      days.map { ($0, Optional(DayEntry(shift: shift))) }, uniquingKeysWith: { _, new in new })
    return try setShown(edits, calendar: calendar, of: id, now: now, in: db)
  }

  /// Sets a day to show `entry`, or nothing, as its detail changes it.
  /// True when it changed.
  @discardableResult
  public static func set(
    _ day: Day, to entry: DayEntry?, of id: CalendarID, now: Int64, in db: Database
  ) throws -> Bool {
    let calendar = try OwnCalendar(db, of: id, days: day...day)
    return try setShown([day: entry], calendar: calendar, of: id, now: now, in: db)
  }

  /// Sets a date's memo, whatever its calendars show; "" clears it
  /// (spec/shift-patterns.md, A day's memo). One the server would refuse
  /// is not kept (`Unfit`). True when it changed.
  @discardableResult
  public static func setNote(
    _ day: Day, to note: String, now: Int64, in db: Database
  ) throws -> Bool {
    let stored = try notes(in: db, days: day...day)[day]
    let kept = note.isEmpty ? nil : note
    guard kept != stored else { return false }
    guard fitsDayField(.note, kept) else { throw Unfit() }
    var dayValue = Pochical_V1_DayValue()
    // Kept as the "" calendar's, which a value names unset.
    dayValue.date = day.key
    dayValue.field = .note
    if let kept {
      dayValue.value = kept
    }
    dayValue.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.day = dayValue
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
    return true
  }

  /// Adds a person to 一緒に働く人, at the end of the list, and gives back
  /// their id. A name the server would refuse adds no one (`Unfit`).
  public static func addCoworker(named name: String, now: Int64, in db: Database) throws
    -> String
  {
    guard fitsCoworkerName(name) else { throw Unfit() }
    let id = UUID().uuidString.lowercased()
    var coworker = Pochical_V1_CoworkerValue()
    coworker.id = id
    coworker.name = name
    coworker.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.coworker = coworker
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)

    var order = Pochical_V1_CoworkerOrder()
    order.ids = try CoworkerOrderRow.order(by: \.position).fetchAll(db).map(\.coworkerID) + [id]
    order.hlc = try nextClock(now: now, in: db)
    change = Pochical_V1_Change()
    change.coworkerOrder = order
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
    return id
  }

  /// Makes the days in `edits` show what they say, as edits of the fields
  /// whose own values change. A field the server would refuse keeps
  /// every day as it was (`Unfit`). True when a day changed.
  private static func setShown(
    _ edits: [Day: DayEntry?], calendar: OwnCalendar, of id: CalendarID, now: Int64,
    in db: Database
  ) throws -> Bool {
    guard let first = edits.keys.min(), let last = edits.keys.max() else {
      return false
    }
    let own = calendar.own
    let planned = calendar.planned(from: first, through: last)
    let edited = editedOwnDays(own: own, planned: planned, edits: edits)
    let changes = edits.keys.sorted().flatMap { day in
      changedFields(from: own[day], to: edited[day]).map { (day, $0.0, $0.1) }
    }
    guard changes.allSatisfy({ fitsDayField($0.1, $0.2) }) else { throw Unfit() }
    for (day, field, value) in changes {
      var dayValue = Pochical_V1_DayValue()
      dayValue.calendarID = id.id
      dayValue.date = day.key
      dayValue.field = field
      if let value {
        dayValue.value = value
      }
      dayValue.hlc = try nextClock(now: now, in: db)
      var change = Pochical_V1_Change()
      change.day = dayValue
      try edit(change, of: id, in: db)
    }
    return !changes.isEmpty
  }

  /// The clock of a local edit (spec/sync-protocol.md, HLC), from the
  /// device's last one at its corrected now, kept as its new last one.
  public static func nextClock(now: Int64, in db: Database) throws -> Pochical_V1_Hlc {
    var state = try SyncState.current(in: db)
    let last = HlcTime(ms: state.lastMs, counter: UInt32(state.lastCounter))
    let clock = last.tick(now: state.corrected(now))
    state.lastMs = clock.ms
    state.lastCounter = Int64(clock.counter)
    try SyncState.upsert { state }.execute(db)
    var hlc = Pochical_V1_Hlc()
    hlc.physicalMs = clock.ms
    hlc.counter = clock.counter
    hlc.deviceID = state.deviceID
    return hlc
  }
}

/// The day fields whose own values differ between two own days, each with
/// its new value as the wire carries it (nil clears it).
func changedFields(from old: OwnDay?, to new: OwnDay?) -> [(Pochical_V1_DayField, String?)] {
  let fields: [(Pochical_V1_DayField, (OwnDay?) -> String?)] = [
    (.pattern, { $0?.shift }),
    (.start, { $0?.start }),
    (.end, { $0?.end }),
    (.people, { $0?.people?.joined(separator: " ") }),
  ]
  return fields.compactMap { field, value in
    value(old) == value(new) ? nil : (field, value(new))
  }
}
