import Foundation
import GRDB
import PochicalDesign
import PochicalProto
import SQLiteData
import SwiftProtobuf

/// The user's preferences, how they like their screens, kept with the
/// account so each of their devices shows the same (spec/sync-protocol.md,
/// Preferences): a key each, its value the part of DeviceSettings it names
/// as that key's message, encoded. What belongs to the device itself
/// (外観, the reminders, a picture's light or dark) is not among them.
@Table("preferences")
public struct PreferenceRow: Hashable, Sendable {
  @Column(primaryKey: true)
  public var key: String
  public var value: Data
}

extension DatabaseMigrator {
  mutating func registerPreferences() {
    registerMigration("Keep the user's preferences") { db in
      try #sql(
        """
        CREATE TABLE "preferences" (
          "key" TEXT PRIMARY KEY NOT NULL,
          "value" BLOB NOT NULL
        ) STRICT
        """
      )
      .execute(db)
    }
  }
}

extension OwnValues {
  /// Sets one of the user's preferences to `value`, its message encoded.
  static func setPreference(_ key: String, to value: Data, now: Int64, in db: Database) throws {
    var preference = Pochical_V1_PreferenceValue()
    preference.key = key
    preference.message = value
    preference.hlc = try nextClock(now: now, in: db)
    var change = Pochical_V1_Change()
    change.preference = preference
    try edit(change, opID: UUID().uuidString.lowercased(), in: db)
  }
}

/// One part of DeviceSettings kept with the account: its key, the message
/// its value is, and the key and message apps before 1.7.0 wrote it under,
/// read and written in one place so a key never goes as one message and is
/// read as another.
struct PreferencePart: Sendable {
  let key: String
  let message: any SwiftProtobuf.Message.Type
  let keyV1: String
  let messageV1: any SwiftProtobuf.Message.Type
  let encode: @Sendable (DeviceSettings) throws -> Data
  private let adopt: @Sendable (inout DeviceSettings, Data) throws -> Void
  private let adoptV1: @Sendable (inout DeviceSettings, Data) throws -> Void

  init<M: SwiftProtobuf.Message, V1: SwiftProtobuf.Message>(
    _ key: String,
    _ get: @escaping @Sendable (DeviceSettings) -> M,
    _ set: @escaping @Sendable (inout DeviceSettings, M) throws -> Void,
    v1 keyV1: String,
    _ setV1: @escaping @Sendable (inout DeviceSettings, V1) throws -> Void
  ) {
    self.key = key
    message = M.self
    self.keyV1 = keyV1
    messageV1 = V1.self
    // Maps in the same order each time, so a part unchanged encodes the same.
    var options = BinaryEncodingOptions()
    options.useDeterministicOrdering = true
    encode = { [options] in try get($0).serializedData(options: options) }
    adopt = { try set(&$0, M(serializedBytes: $1)) }
    adoptV1 = { try setV1(&$0, V1(serializedBytes: $1)) }
  }

  /// Takes this part from the account's `preferences`: its value, else
  /// while it has none the value an app before 1.7.0 wrote. False when the
  /// account holds neither; throws, leaving `settings` as it was, when
  /// this app cannot read the value.
  func take(from preferences: [String: Data], into settings: inout DeviceSettings) throws -> Bool {
    if let value = preferences[key] {
      try adopt(&settings, value)
    } else if let value = preferences[keyV1] {
      try adoptV1(&settings, value)
    } else {
      return false
    }
    return true
  }
}

extension DeviceSettings {
  /// The look, whose shape goes to the user's groups too (Profile).
  static let lookPart = PreferencePart(
    "look.v2", \.look.message, { $0.look = try Look($1) },
    v1: "look") { (settings, look: Pochical_V1_LookPreference) in settings.look = try Look(v1: look) }

  /// The parts kept with the account, by key.
  static let preferenceParts = [
    PreferencePart(
      "theme.v2", { settings in .with { if let id = settings.chosenThemeID { $0.id = id } } },
      { (settings, theme: Pochical_V1_ThemePreferenceV2) in
        settings.chosenThemeID = theme.hasID ? theme.id : nil
      },
      v1: "theme"
    ) { (settings, theme: Pochical_V1_ThemePreference) in
      settings.chosenThemeID = theme.id
      settings.unchooseV1Theme()
    },
    lookPart,
    PreferencePart("week.v2", \.week.message, { $0.week = try Week($1) }, v1: "week") {
      (settings, week: Pochical_V1_WeekPreference) in settings.week = try Week(v1: week)
    },
    PreferencePart("period.v2", \.period.message, { $0.period = try ShiftPeriod($1) }, v1: "period") {
      (settings, period: Pochical_V1_PeriodPreference) in settings.period = try ShiftPeriod(v1: period)
    },
    PreferencePart("heading.v2", \.heading.message, { $0.heading = Heading($1) }, v1: "heading") {
      (settings, heading: Pochical_V1_HeadingPreference) in settings.heading = Heading(v1: heading)
    },
    PreferencePart(
      "picture.v2", \.picture.options.message, { $0.picture.options = try MarkOptions($1, .picture) },
      v1: "picture"
    ) { (settings, picture: Pochical_V1_MarkOptions) in
      settings.picture.options = try MarkOptions(v1: picture, .picture)
      settings.picture.unchooseV1Defaults()
    },
    PreferencePart(
      "calendarAdd.v2", \.calendarAdd.message, { $0.calendarAdd = CalendarAdd($1) },
      v1: "calendarAdd"
    ) { (settings, calendarAdd: Pochical_V1_CalendarAddPreference) in
      settings.calendarAdd = CalendarAdd(v1: calendarAdd)
    },
  ]

  /// The parts kept with the account, each its key's message encoded.
  var preferences: [String: Data] {
    Dictionary(
      uniqueKeysWithValues: Self.preferenceParts.compactMap { part in
        (try? part.encode(self)).map { (part.key, $0) }
      })
  }

  /// Takes the parts the account keeps; a key it has none of, or one this
  /// app cannot read, leaves the device's own.
  mutating func adopt(_ preferences: [String: Data]) {
    for part in Self.preferenceParts {
      _ = try? part.take(from: preferences, into: &self)
    }
  }
}

/// A preference holding what this app has no name for, as an app newer
/// than it may write.
struct UnknownPreferenceValue: Error {
  let value: String
}

extension RawRepresentable<String> {
  fileprivate init(preference value: String) throws {
    guard let known = Self(rawValue: value) else { throw UnknownPreferenceValue(value: value) }
    self = known
  }
}

extension MarkStyle {
  init(_ message: Pochical_V1_MarkStyle) throws {
    switch message {
    case .icon: self = .icon
    case .emoji: self = .emoji
    case .badge: self = .badge
    case .unspecified, .UNRECOGNIZED: throw UnknownPreferenceValue(value: "\(message)")
    }
  }

  var message: Pochical_V1_MarkStyle {
    switch self {
    case .icon: .icon
    case .emoji: .emoji
    case .badge: .badge
    }
  }
}

extension OffLook {
  init(_ message: Pochical_V1_OffLook) throws {
    switch message {
    case .highlight: self = .highlight
    case .mark: self = .mark
    case .blank: self = .blank
    case .unspecified, .UNRECOGNIZED: throw UnknownPreferenceValue(value: "\(message)")
    }
  }

  var message: Pochical_V1_OffLook {
    switch self {
    case .highlight: .highlight
    case .mark: .mark
    case .blank: .blank
    }
  }
}

extension MarkOptions {
  init(_ message: Pochical_V1_MarkOptionsV2, _ defaults: Defaults) throws {
    self.init(defaults)
    chosenNames = message.hasNames ? message.names : nil
    offs = try message.offs.mapValues(OffLook.init)
  }

  var message: Pochical_V1_MarkOptionsV2 {
    .with {
      if let chosenNames { $0.names = chosenNames }
      $0.offs = offs.mapValues(\.message)
    }
  }
}

extension Look {
  init(_ message: Pochical_V1_LookPreferenceV2) throws {
    self.init()
    chosenStyle = message.hasStyle ? try MarkStyle(message.style) : nil
    chosenFill = message.hasFill ? message.fill : nil
    chosenColored = message.hasColored ? message.colored : nil
    icon = try MarkOptions(message.icon, .shape)
    emoji = try MarkOptions(message.emoji, .shape)
    badge = try MarkOptions(message.badge, .shape)
  }

  var message: Pochical_V1_LookPreferenceV2 {
    .with {
      if let chosenStyle { $0.style = chosenStyle.message }
      if let chosenFill { $0.fill = chosenFill }
      if let chosenColored { $0.colored = chosenColored }
      // A shape with nothing chosen is left out, as its fields are.
      if icon.message != .init() { $0.icon = icon.message }
      if emoji.message != .init() { $0.emoji = emoji.message }
      if badge.message != .init() { $0.badge = badge.message }
    }
  }
}

/// A week said to start on a day there is none of.
struct WeekStartOutOfRange: Error {
  let start: Int32
}

extension DeviceSettings.Week {
  init(_ message: Pochical_V1_WeekPreferenceV2) throws {
    self.init()
    if message.hasStart {
      guard (0...6).contains(message.start) else { throw WeekStartOutOfRange(start: message.start) }
      chosenStart = Int(message.start)
    }
    chosenSunday = message.hasSunday ? message.sunday : nil
    chosenSaturday = message.hasSaturday ? message.saturday : nil
    chosenHoliday = message.hasHoliday ? message.holiday : nil
  }

  var message: Pochical_V1_WeekPreferenceV2 {
    .with {
      if let chosenStart { $0.start = Int32(chosenStart) }
      if let chosenSunday { $0.sunday = chosenSunday }
      if let chosenSaturday { $0.saturday = chosenSaturday }
      if let chosenHoliday { $0.holiday = chosenHoliday }
    }
  }
}

/// A period said to start on a day it may not (spec/calendar.md, The
/// shift period).
struct PeriodStartOutOfRange: Error {
  let startDay: Int32
}

extension ShiftPeriod {
  init(_ message: Pochical_V1_PeriodPreferenceV2) throws {
    self.init()
    if message.hasStartDay {
      guard Self.starts.contains(Int(message.startDay)) else {
        throw PeriodStartOutOfRange(startDay: message.startDay)
      }
      chosenStart = Int(message.startDay)
    }
  }

  var message: Pochical_V1_PeriodPreferenceV2 {
    .with { if let chosenStart { $0.startDay = Int32(chosenStart) } }
  }
}

extension DeviceSettings.Heading {
  init(_ message: Pochical_V1_HeadingPreferenceV2) {
    self.init()
    chosenEnglish = message.hasEnglish ? message.english : nil
    chosenSurprise = message.hasSurprise ? message.surprise : nil
    sky = message.hasSky ? message.sky : nil
  }

  var message: Pochical_V1_HeadingPreferenceV2 {
    .with {
      if let chosenEnglish { $0.english = chosenEnglish }
      if let chosenSurprise { $0.surprise = chosenSurprise }
      if let sky { $0.sky = sky }
    }
  }
}

extension CalendarAdd {
  init(_ message: Pochical_V1_CalendarAddPreferenceV2) {
    self.init()
    // The person's own alone go into their device's calendar.
    calendars = Dictionary(
      uniqueKeysWithValues: message.calendars.map { (CalendarID($0.key), $0.value.chosen) })
    // The picks 1.7.0's test builds kept before calendars, never written
    // again: the "" calendar's while it has none of its own.
    if calendars[""] == nil, !message.chosen.isEmpty {
      calendars[""] = message.chosen
    }
    chosenNotes = message.hasNotes ? message.notes : nil
    chosenPeople = message.hasPeople ? message.people : nil
  }

  var message: Pochical_V1_CalendarAddPreferenceV2 {
    .with {
      $0.calendars = Dictionary(
        uniqueKeysWithValues: calendars.map { id, chosen in (id.id, .with { $0.chosen = chosen }) })
      if let chosenNotes { $0.notes = chosenNotes }
      if let chosenPeople { $0.people = chosenPeople }
    }
  }
}

// What apps before 1.7.0 wrote, under the keys without .v2 and in the
// settings they kept (spec/vectors/preferences.json, fromV1): every field,
// a zero left out, so a field the same as those apps' default was never
// chosen. Their defaults are written here as they were, apart from the
// app's own, which may change; a shape's or a picture's `off`, a copy of
// the default no one could choose, is never read.

/// Forgets `choice` when it is `v1Default`.
private func unchoose<T: Equatable>(_ choice: inout T?, ifV1Default v1Default: T) {
  if choice == v1Default { choice = nil }
}

extension DeviceSettings {
  /// Forgets each choice the same as the default of apps before 1.7.0.
  mutating func unchooseV1Defaults() {
    unchooseV1Theme()
    week.unchooseV1Defaults()
    period.unchooseV1Defaults()
    heading.unchooseV1Defaults()
    look.unchooseV1Defaults()
    picture.unchooseV1Defaults()
    calendarAdd.unchooseV1Defaults()
  }

  fileprivate mutating func unchooseV1Theme() {
    unchoose(&chosenThemeID, ifV1Default: Theme.pochical.rawValue)
  }
}

extension MarkOptions {
  /// Every field chosen; whoever holds it forgets its defaults.
  init(v1 message: Pochical_V1_MarkOptions, _ defaults: Defaults) throws {
    self.init(defaults)
    chosenNames = message.names
    offs = try message.offs.mapValues { try OffLook(preference: $0) }
  }

  fileprivate mutating func unchooseV1Defaults(names v1Names: Bool) {
    unchoose(&chosenNames, ifV1Default: v1Names)
  }
}

extension PictureLook {
  fileprivate mutating func unchooseV1Defaults() {
    options.unchooseV1Defaults(names: true)
  }
}

extension Look {
  init(v1 message: Pochical_V1_LookPreference) throws {
    self.init()
    chosenStyle = try MarkStyle(preference: message.style)
    chosenFill = message.fill
    chosenColored = message.colored
    icon = try MarkOptions(v1: message.icon, .shape)
    emoji = try MarkOptions(v1: message.emoji, .shape)
    badge = try MarkOptions(v1: message.badge, .shape)
    unchooseV1Defaults()
  }

  fileprivate mutating func unchooseV1Defaults() {
    unchoose(&chosenStyle, ifV1Default: .icon)
    unchoose(&chosenFill, ifV1Default: true)
    unchoose(&chosenColored, ifV1Default: true)
    icon.unchooseV1Defaults(names: false)
    emoji.unchooseV1Defaults(names: false)
    badge.unchooseV1Defaults(names: false)
  }
}

extension DeviceSettings.Week {
  init(v1 message: Pochical_V1_WeekPreference) throws {
    guard (0...6).contains(message.start) else { throw WeekStartOutOfRange(start: message.start) }
    self.init()
    chosenStart = Int(message.start)
    chosenSunday = message.sunday
    chosenSaturday = message.saturday
    chosenHoliday = message.holiday
    unchooseV1Defaults()
  }

  fileprivate mutating func unchooseV1Defaults() {
    unchoose(&chosenStart, ifV1Default: 0)
    unchoose(&chosenSunday, ifV1Default: true)
    unchoose(&chosenSaturday, ifV1Default: true)
    unchoose(&chosenHoliday, ifV1Default: true)
  }
}

extension ShiftPeriod {
  /// 0, the message's zero, is the month itself (1日〜末日).
  init(v1 message: Pochical_V1_PeriodPreference) throws {
    let start = message.startDay == 0 ? 1 : Int(message.startDay)
    guard start != 1 || message.startDay == 0, Self.starts.contains(start) else {
      throw PeriodStartOutOfRange(startDay: message.startDay)
    }
    self.init(start: start)
    unchooseV1Defaults()
  }

  fileprivate mutating func unchooseV1Defaults() {
    unchoose(&chosenStart, ifV1Default: 1)
  }
}

extension DeviceSettings.Heading {
  init(v1 message: Pochical_V1_HeadingPreference) {
    self.init()
    chosenEnglish = message.english
    chosenSurprise = message.surprise
    sky = message.hasSky ? message.sky : nil
    unchooseV1Defaults()
  }

  fileprivate mutating func unchooseV1Defaults() {
    unchoose(&chosenEnglish, ifV1Default: false)
    unchoose(&chosenSurprise, ifV1Default: false)
  }
}

extension CalendarAdd {
  /// Its picks held only what differed from the first pick: each chosen.
  init(v1 message: Pochical_V1_CalendarAddPreference) {
    self.init()
    // From before calendars: those of the "" calendar.
    if !message.chosen.isEmpty {
      calendars[""] = message.chosen
    }
    chosenNotes = message.notes
    chosenPeople = message.people
    unchooseV1Defaults()
  }

  fileprivate mutating func unchooseV1Defaults() {
    unchoose(&chosenNotes, ifV1Default: false)
    unchoose(&chosenPeople, ifV1Default: false)
  }
}

extension Settings {
  /// Keeps the preferences with the account from now on: each as the user
  /// changes it goes as an edit, and each the account holds, from this
  /// device or another, is taken as it comes.
  public func sync(with database: any DatabaseWriter) {
    self.database = database
    watching?.cancel()
    watching = Task { [weak self] in
      let rows = ValueObservation.tracking { try PreferenceRow.fetchAll($0) }
      do {
        for try await rows in rows.values(in: database) {
          self?.adopt(Dictionary(rows.map { ($0.key, $0.value) }, uniquingKeysWith: { _, new in new }))
        }
      } catch {
        // The database goes only as the app does.
      }
    }
  }

  private func adopt(_ preferences: [String: Data]) {
    var adopted = device
    adopted.adopt(preferences)
    guard adopted != device else { return }
    adopting = true
    device = adopted
    adopting = false
  }

  /// Sends the preferences that differ from `old` as edits, unless they
  /// came from the account.
  func send(changedFrom old: DeviceSettings) {
    guard !adopting, let database else { return }
    let before = old.preferences
    let changed = device.preferences.filter { before[$0.key] != $0.value }
    guard !changed.isEmpty else { return }
    let now = Int64(Date.now.timeIntervalSince1970 * 1000)
    try? database.write { db in
      for (key, value) in changed.sorted(by: { $0.key < $1.key }) {
        try OwnValues.setPreference(key, to: value, now: now, in: db)
      }
    }
  }
}
