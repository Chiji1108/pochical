import Foundation
import Observation
import PochicalDesign
import SQLiteData

/// How a weekday's name, or a day's date, is colored as the カレンダー
/// settings have it (`DeviceSettings.Week.tone`).
public enum DayTone: String, Sendable {
  case holiday, saturday, plain
}

/// What the person set for their own screen, as /design's device settings
/// are (packages/prototype/src/lib/design-settings-store.ts). Kept in the App Group,
/// so the widgets draw the same week; the parts that are the person's own
/// liking are kept with the account too (Preferences.swift), and 外観,
/// the reminders and a picture's light or dark stay with the device.
///
/// The parts kept with the account hold only what the person chose, as an
/// editor's settings file does (spec/sync-protocol.md, Preferences): each
/// keeps its choices as optionals, nil where nothing was chosen, and reads
/// as the choice or else the app's default, which each property below
/// names once and nothing stores, so a better default reaches everyone who
/// never chose.
public struct DeviceSettings: Codable, Equatable, Sendable {
  /// The calendar's week: the day it starts on, and which days take a
  /// color of their own (/design's カレンダー page).
  public struct Week: Codable, Equatable, Sendable {
    var chosenStart: Int?
    var chosenSunday: Bool?
    var chosenSaturday: Bool?
    var chosenHoliday: Bool?

    private enum CodingKeys: String, CodingKey {
      case chosenStart = "start", chosenSunday = "sunday", chosenSaturday = "saturday"
      case chosenHoliday = "holiday"
    }

    public init() {}

    /// 0 for Sunday, to 6 for Saturday; Sunday until chosen.
    public var start: Int {
      get { chosenStart ?? 0 }
      set { chosenStart = newValue }
    }

    /// Sundays and Saturdays color the weekdays' heading; holidays color
    /// their date, in Sunday's red. Each on until chosen.
    public var sunday: Bool {
      get { chosenSunday ?? true }
      set { chosenSunday = newValue }
    }

    public var saturday: Bool {
      get { chosenSaturday ?? true }
      set { chosenSaturday = newValue }
    }

    public var holiday: Bool {
      get { chosenHoliday ?? true }
      set { chosenHoliday = newValue }
    }

    /// The weekday of the week's `column`, 0 its first, counted from the
    /// day it starts on (spec/vectors/month.json, columns).
    public func weekday(atColumn column: Int) -> Int {
      (start + column) % 7
    }

    /// How `weekday` is colored, a national `holiday` when the day is one:
    /// Sundays and holidays in Sunday's color, Saturdays in theirs, each
    /// unless turned off (spec/vectors/month.json, tones).
    public func tone(_ weekday: Int, holiday isHoliday: Bool = false) -> DayTone {
      if (isHoliday && holiday) || (weekday == 0 && sunday) { return .holiday }
      return weekday == 6 && saturday ? .saturday : .plain
    }
  }

  /// The calendar's month heading: 月と曜日 in Japanese or English, and
  /// what a tap on the month's name does, with おたのしみ's sky
  /// (/design's monthName, monthTap and sky).
  public struct Heading: Codable, Equatable, Sendable {
    var chosenEnglish: Bool?
    var chosenSurprise: Bool?
    /// Which sky is up, kept until the next tap; none until the name is
    /// first tapped.
    public var sky: String?

    private enum CodingKeys: String, CodingKey {
      case chosenEnglish = "english", chosenSurprise = "surprise", sky
    }

    public init() {}

    /// 月と曜日 set to English: months as Sep, weekdays as Thu. Japanese
    /// until chosen.
    public var english: Bool {
      get { chosenEnglish ?? false }
      set { chosenEnglish = newValue }
    }

    /// A tap on the month's name lights おたのしみ's sky rather than
    /// picking a month. Off until chosen.
    public var surprise: Bool {
      get { chosenSurprise ?? false }
      set { chosenSurprise = newValue }
    }
  }

  public var week = Week()
  /// The シフトの期間 every calendar had before each kept its own
  /// (period.v2): read for a calendar with none of its own
  /// (`KeptCalendar.period(account:)`), as the account keeps it, and never
  /// written again (spec/calendar.md, The shift period).
  public internal(set) var period = ShiftPeriod()
  public var heading = Heading()
  public var look = Look()
  /// The テーマ's id chosen, as /design's preset; kept as it is even when
  /// this app does not know it, as a newer app may.
  var chosenThemeID: String?
  /// 外観: light or dark as the phone is, or one of them always.
  public var appearance = Appearance.system
  /// How a month saved as a picture looks, apart from the app's own look.
  public var picture = PictureLook()
  /// Reminders of the person's shifts, sent by this device on its own.
  public var reminders = Reminder.defaults
  /// What 端末カレンダーに追加 puts in besides the shifts, as last left.
  public var calendarAdd = CalendarAdd()
  /// The device's calendar 端末カレンダーに追加 put events in last, picked
  /// first next time, and the one 自動で反映 writes to; the device's own,
  /// as its calendars are.
  public var deviceCalendar: String?
  /// 自動で反映 (spec/calendar.md, Reflecting automatically): the days
  /// ahead are kept in `deviceCalendar` as they change. The device's own.
  public var calendarReflects = false
  /// これからも自動で反映しますか？ was asked, or its switch used: never
  /// asked again.
  public var calendarReflectAsked = false
  /// The user whose days 自動で反映 last kept in the calendar: once the
  /// device is another's, theirs are taken out of the days kept.
  public var calendarReflectedBy: String?
  /// The calendars of the person's カレンダー shows, checked in its calendar
  /// menu and kept on the device, as a view is (spec/calendar.md,
  /// Calendars): one its month, several side by side; nil, or with all of
  /// them deleted, the first of their order (`togetherCalendars`).
  public var shownCalendars: [CalendarID]?

  /// The テーマ: the one chosen, else, or when no longer known, the app's
  /// own.
  public var theme: Theme {
    get { chosenThemeID.flatMap(Theme.init(rawValue:)) ?? .pochical }
    set { chosenThemeID = newValue.rawValue }
  }

  private enum CodingKeys: String, CodingKey {
    case week, period, heading, look, chosenThemeID = "themeID", appearance, picture, reminders
    case calendarAdd, deviceCalendar, calendarReflects, calendarReflectAsked, calendarReflectedBy
    case shownCalendars
  }

  /// What is read as it was kept before, and kept under its new name.
  private enum KeptBefore: String, CodingKey {
    /// The one calendar shown, before several were side by side.
    case shownCalendar
  }

  public init() {}

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    week = try container.decodeIfPresent(Week.self, forKey: .week) ?? Week()
    period = try container.decodeIfPresent(ShiftPeriod.self, forKey: .period) ?? ShiftPeriod()
    heading = try container.decodeIfPresent(Heading.self, forKey: .heading) ?? Heading()
    look = try container.decodeIfPresent(Look.self, forKey: .look) ?? Look()
    chosenThemeID = try container.decodeIfPresent(String.self, forKey: .chosenThemeID)
    appearance = try container.decodeIfPresent(Appearance.self, forKey: .appearance) ?? .system
    picture = try container.decodeIfPresent(PictureLook.self, forKey: .picture) ?? PictureLook()
    reminders = try container.decodeIfPresent([Reminder].self, forKey: .reminders) ?? Reminder.defaults
    calendarAdd = try container.decodeIfPresent(CalendarAdd.self, forKey: .calendarAdd) ?? CalendarAdd()
    deviceCalendar = try container.decodeIfPresent(String.self, forKey: .deviceCalendar)
    calendarReflects = try container.decodeIfPresent(Bool.self, forKey: .calendarReflects) ?? false
    calendarReflectAsked =
      try container.decodeIfPresent(Bool.self, forKey: .calendarReflectAsked) ?? false
    calendarReflectedBy = try container.decodeIfPresent(String.self, forKey: .calendarReflectedBy)
    shownCalendars =
      try container.decodeIfPresent([CalendarID].self, forKey: .shownCalendars)
      ?? decoder.container(keyedBy: KeptBefore.self)
      .decodeIfPresent(CalendarID.self, forKey: .shownCalendar).map { [$0] }
  }
}

/// How a month saved as a picture looks (/design's ImageOptions): it goes
/// to people who do not know the marks, so names and the days off's tint
/// start on, and days off are shown, since they could not tell an empty day
/// from one not entered; each day off can be set apart, as on the style
/// page, so 有休 may show while 休み is left blank. Light or dark is the
/// screen's until picked.
public struct PictureLook: Codable, Equatable, Sendable {
  public var options = MarkOptions(.picture)
  /// Dark, light, or none to follow the screen.
  public var dark: Bool?

  public init() {}

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    options = try container.decodeIfPresent(MarkOptions.self, forKey: .options) ?? MarkOptions()
    options.defaults = .picture
    dark = try container.decodeIfPresent(Bool.self, forKey: .dark)
  }
}

/// What 端末カレンダーに追加 puts in (spec/calendar.md): the patterns
/// picked under 入れるシフト, the day's memo and those on it, the last
/// two off until turned on, as a calendar may be shared with family.
public struct CalendarAdd: Codable, Equatable, Sendable {
  /// The patterns picked otherwise than `ShiftEvents.shownAtFirst` has
  /// them, put in or left out, of each calendar by its id: a calendar's
  /// patterns are its own, and two may each have one of the same id.
  public var calendars: [CalendarID: [PatternID: Bool]] = [:]
  var chosenNotes: Bool?
  var chosenPeople: Bool?

  private enum CodingKeys: String, CodingKey {
    case calendars, chosenNotes = "notes", chosenPeople = "people"
    /// The picks kept before calendars, those of the "" calendar.
    case chosen
  }

  public init() {}

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    calendars =
      try container.decodeIfPresent([CalendarID: [PatternID: Bool]].self, forKey: .calendars) ?? [:]
    if calendars[""] == nil,
      let chosen = try container.decodeIfPresent([PatternID: Bool].self, forKey: .chosen),
      !chosen.isEmpty
    {
      calendars[""] = chosen
    }
    chosenNotes = try container.decodeIfPresent(Bool.self, forKey: .chosenNotes)
    chosenPeople = try container.decodeIfPresent(Bool.self, forKey: .chosenPeople)
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)
    try container.encode(calendars, forKey: .calendars)
    try container.encodeIfPresent(chosenNotes, forKey: .chosenNotes)
    try container.encodeIfPresent(chosenPeople, forKey: .chosenPeople)
  }

  /// メモも入れる; off until chosen.
  public var notes: Bool {
    get { chosenNotes ?? false }
    set { chosenNotes = newValue }
  }

  /// 一緒に働く人も入れる; off until chosen.
  public var people: Bool {
    get { chosenPeople ?? false }
    set { chosenPeople = newValue }
  }

  /// The patterns put in of the calendar `calendar`, whose patterns are
  /// `patterns`.
  public func shown(of patterns: [Pattern], in calendar: CalendarID) -> Set<PatternID> {
    let atFirst = ShiftEvents.shownAtFirst(patterns)
    let chosen = calendars[calendar] ?? [:]
    return Set(patterns.map(\.id).filter { chosen[$0] ?? atFirst.contains($0) })
  }

  /// Picks a pattern of the calendar `calendar` in or out, keeping only
  /// what differs from the first pick (spec/vectors/device-calendar.json,
  /// picks), of its patterns still there, so a deleted one's leaves too.
  public mutating func pick(
    _ id: PatternID, _ on: Bool, of patterns: [Pattern], in calendar: CalendarID
  ) {
    let atFirst = ShiftEvents.shownAtFirst(patterns)
    let ids = Set(patterns.map(\.id))
    var chosen = (calendars[calendar] ?? [:]).filter { ids.contains($0.key) && $0.key != id }
    if on != atFirst.contains(id) {
      chosen[id] = on
    }
    calendars[calendar] = chosen.isEmpty ? nil : chosen
  }
}

/// 外観 (/design's Appearance): following the phone, or always light or
/// dark. A テーマ drawn dark whatever it says wins over it.
public enum Appearance: String, Codable, CaseIterable, Sendable {
  case system
  case light
  case dark

  public var name: String {
    switch self {
    case .system: "端末に合わせる"
    case .light: "ライト"
    case .dark: "ダーク"
    }
  }
}

/// How a pattern's mark is drawn: its icon, its emoji or its letter on a
/// tile.
public enum MarkStyle: String, Codable, CaseIterable, Sendable {
  case icon
  case emoji
  case badge
}

/// How a day off shows: on a tint of its color (強調), as a mark alone
/// (印だけ), or left blank (空白), faint again while entering and in a
/// day's week.
public enum OffLook: String, Codable, CaseIterable, Sendable {
  case highlight
  case mark
  case blank

  public var name: String {
    switch self {
    case .highlight: "強調"
    case .mark: "印だけ"
    case .blank: "空白"
    }
  }
}

/// How the person's own month draws days in one shape, or a picture does
/// (/design's CalendarOptions): the shift's name under its mark, and how
/// each pattern that counts as off shows, so 休み can be left blank while
/// 有休 is tinted.
public struct MarkOptions: Codable, Equatable, Sendable {
  /// How the options show where nothing was chosen: the app's own, never
  /// kept.
  public struct Defaults: Equatable, Sendable {
    public var names: Bool
    /// How a day off shows until one is chosen for its pattern.
    public var off: OffLook

    public init(names: Bool, off: OffLook) {
      self.names = names
      self.off = off
    }

    /// Every shape: no names, and days off as their mark alone (印だけ), so
    /// the month's color is the days at work; 強調 is chosen in スタイル.
    public static let shape = Defaults(names: false, off: .mark)
    /// A picture: named, days off tinted (強調), as PictureLook says why.
    public static let picture = Defaults(names: true, off: .highlight)
  }

  public var defaults = Defaults.shape
  var chosenNames: Bool?
  /// 休みの見せ方 by pattern id, each one the person chose.
  public var offs: [PatternID: OffLook] = [:]

  private enum CodingKeys: String, CodingKey {
    case chosenNames = "names", offs
  }

  public init(_ defaults: Defaults = .shape) {
    self.defaults = defaults
  }

  /// What was kept; the defaults are the shape's until its owner says.
  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    chosenNames = try container.decodeIfPresent(Bool.self, forKey: .chosenNames)
    offs = try container.decodeIfPresent([PatternID: OffLook].self, forKey: .offs) ?? [:]
  }

  /// シフト名: the shift's name under its mark.
  public var names: Bool {
    get { chosenNames ?? defaults.names }
    set { chosenNames = newValue }
  }

  /// How the days of the pattern `id` show, when it counts as off.
  public func offLook(of id: PatternID) -> OffLook {
    offs[id] ?? defaults.off
  }

  /// Sets how the days of the pattern `id` show, kept as chosen, and drops
  /// the patterns no longer among `offPatterns`, so what is kept with the
  /// account does not grow with each pattern ever deleted past what one
  /// value may hold.
  public mutating func setOffLook(
    _ offLook: OffLook, of id: PatternID, offPatterns: some Collection<PatternID>
  ) {
    let kept = Set(offPatterns)
    offs = offs.filter { kept.contains($0.key) }
    offs[id] = offLook
  }
}

/// The marks' look (/design's スタイル): the shape, an icon's fill, and the
/// options kept for each shape, so each finds its own as it was left.
public struct Look: Codable, Equatable, Sendable {
  var chosenStyle: MarkStyle?
  var chosenFill: Bool?
  var chosenColored: Bool?
  public var icon = MarkOptions()
  public var emoji = MarkOptions()
  public var badge = MarkOptions()

  private enum CodingKeys: String, CodingKey {
    case chosenStyle = "style", chosenFill = "fill", chosenColored = "colored", icon, emoji, badge
  }

  public init() {}

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    chosenStyle = try container.decodeIfPresent(MarkStyle.self, forKey: .chosenStyle)
    chosenFill = try container.decodeIfPresent(Bool.self, forKey: .chosenFill)
    chosenColored = try container.decodeIfPresent(Bool.self, forKey: .chosenColored)
    icon = try container.decodeIfPresent(MarkOptions.self, forKey: .icon) ?? MarkOptions()
    emoji = try container.decodeIfPresent(MarkOptions.self, forKey: .emoji) ?? MarkOptions()
    badge = try container.decodeIfPresent(MarkOptions.self, forKey: .badge) ?? MarkOptions()
  }

  /// The shape; icons until chosen.
  public var style: MarkStyle {
    get { chosenStyle ?? .icon }
    set { chosenStyle = newValue }
  }

  /// Filled (塗り) or outlined (線); icons alone have the choice. Filled
  /// until chosen.
  public var fill: Bool {
    get { chosenFill ?? true }
    set { chosenFill = newValue }
  }

  /// シフトの色: each shift in its own color (色分け), or all of them in
  /// the テーマ's, the palette's first. Each its own until chosen.
  public var colored: Bool {
    get { chosenColored ?? true }
    set { chosenColored = newValue }
  }

  /// Sets how the days of the pattern `id` show in the shape in use, and
  /// drops from every shape the patterns no longer among `offPatterns`.
  public mutating func setOffLook(
    _ offLook: OffLook, of id: PatternID, offPatterns: some Collection<PatternID>
  ) {
    let kept = Set(offPatterns)
    icon.offs = icon.offs.filter { kept.contains($0.key) }
    emoji.offs = emoji.offs.filter { kept.contains($0.key) }
    badge.offs = badge.offs.filter { kept.contains($0.key) }
    options.setOffLook(offLook, of: id, offPatterns: kept)
  }

  /// The options of the shape in use.
  public var options: MarkOptions {
    get {
      switch style {
      case .icon: icon
      case .emoji: emoji
      case .badge: badge
      }
    }
    set {
      switch style {
      case .icon: icon = newValue
      case .emoji: emoji = newValue
      case .badge: badge = newValue
      }
    }
  }
}

/// The device settings as the screens read and change them, kept as each
/// change is made.
@MainActor @Observable public final class Settings {
  public var device: DeviceSettings {
    didSet {
      keep()
      send(changedFrom: oldValue)
    }
  }

  /// Where the preferences go as edits, once the app syncs them.
  @ObservationIgnored var database: (any DatabaseWriter)?
  /// Taking the account's preferences, which go nowhere again.
  @ObservationIgnored var adopting = false
  @ObservationIgnored var watching: Task<Void, Never>?

  private let store: UserDefaults
  /// Where the settings are kept, holding only what was chosen.
  nonisolated static let storeKey = "deviceSettings.v2"
  /// Where apps before 1.7.0 kept them, every field written: read while
  /// `storeKey` holds none, and left as it is.
  nonisolated static let storeKeyV1 = "deviceSettings"

  public init(store: UserDefaults = UserDefaults(suiteName: appGroup) ?? .standard) {
    self.store = store
    device = DeviceSettings.kept(store: store)
  }

  private func keep() {
    if let data = try? JSONEncoder().encode(device) {
      store.set(data, forKey: Self.storeKey)
    }
  }
}

extension DeviceSettings {
  /// The settings as the app last kept them, its defaults before then.
  /// Those an app before 1.7.0 kept are read by the rule its preferences
  /// are (`unchooseV1Defaults`): its shape is this one with every field
  /// written and each shape's `off` besides, which is not read.
  public static func kept(
    store: UserDefaults = UserDefaults(suiteName: appGroup) ?? .standard
  ) -> DeviceSettings {
    let decode = { (data: Data) in try? JSONDecoder().decode(DeviceSettings.self, from: data) }
    if let data = store.data(forKey: Settings.storeKey) {
      return decode(data) ?? DeviceSettings()
    }
    guard var kept = store.data(forKey: Settings.storeKeyV1).flatMap(decode) else {
      return DeviceSettings()
    }
    kept.unchooseV1Defaults()
    return kept
  }
}
