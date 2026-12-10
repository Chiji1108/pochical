import AppIntents
import GRDB
import PochicalDesign
import PochicalKit
import SwiftUI
import WidgetKit

/// One moment of a widget: the person's entry, and the settings it is
/// drawn in (spec/widgets.md, When an entry is made).
struct DayEntryMoment: TimelineEntry {
  let date: Date
  let entry: WidgetEntry
  let settings: DeviceSettings
}

/// A widget's editing: the person's calendar it shows, and for some
/// kinds who it is set to beside them.
protocol ChoosesCalendar: WidgetConfigurationIntent {
  /// The calendar picked, nil for the first of the order.
  var calendarID: CalendarID? { get }
  /// WidgetChoice's id of who is picked, nil for nobody.
  var choiceID: String? { get }
}

/// カレンダー's, いまのシフト's and シンプル's editing: the calendar alone.
/// WidgetKit lists a parameter whatever the data holds, so it shows with
/// one calendar too, which it names.
struct CalendarIntent: WidgetConfigurationIntent, ChoosesCalendar {
  static let title: LocalizedStringResource = "カレンダー"
  static let description = IntentDescription("表示するカレンダーを選べます。")

  @Parameter(title: "カレンダー")
  var calendar: CalendarEntity?

  var calendarID: CalendarID? { calendar?.calendarID }
  var choiceID: String? { nil }
}

extension NextOffIntent: ChoosesCalendar {
  var calendarID: CalendarID? { calendar?.calendarID }
  var choiceID: String? { with?.id }
}

extension UpcomingIntent: ChoosesCalendar {
  var calendarID: CalendarID? { calendar?.calendarID }
  var choiceID: String? { with?.id }
}

/// The days of the calendar picked, beside those of who the widget is set
/// to, entries now and at their turn (midnight, or いまのシフト's).
struct ChosenTimeline<Intent: ChoosesCalendar>: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> DayEntryMoment {
    DayMoments.sample(at: .now, settings: DeviceSettings.kept())
  }

  func snapshot(for configuration: Intent, in context: Context) async -> DayEntryMoment {
    DayMoments.snapshot(
      calendar: configuration.calendarID,
      choice: configuration.choiceID.flatMap(WidgetChoice.init(id:)))
  }

  func timeline(for configuration: Intent, in context: Context) async -> Timeline<DayEntryMoment> {
    DayMoments.timeline(
      calendar: configuration.calendarID,
      choice: configuration.choiceID.flatMap(WidgetChoice.init(id:)))
  }
}

/// How each kind's moments are made from the database.
enum DayMoments {
  /// The person's own entry once they have entered days, else the sample
  /// week, as the gallery shows before a widget is placed.
  static func snapshot(calendar: CalendarID?, choice: WidgetChoice?) -> DayEntryMoment {
    let settings = DeviceSettings.kept()
    guard let read = readWidget(calendar: calendar, choice: choice),
      case let entry = read.entry(at: .now, settings), !entry.nothingEntered
    else { return sample(at: .now, settings: settings) }
    return DayEntryMoment(date: .now, entry: entry, settings: settings)
  }

  static func timeline(calendar: CalendarID?, choice: WidgetChoice?) -> Timeline<DayEntryMoment> {
    let now = Date.now
    let settings = DeviceSettings.kept()
    guard let read = readWidget(calendar: calendar, choice: choice) else {
      // No database yet: until the app makes one and asks again.
      let empty = WidgetEntry.nothingYet(at: now, week: settings.week)
      return Timeline(
        entries: [DayEntryMoment(date: now, entry: empty, settings: settings)], policy: .never)
    }
    // This entry, and the next at its turn, from one read of the days.
    let first = read.entry(at: now, settings)
    let refresh = first.now.refresh
    let next = read.entry(at: refresh, settings)
    return Timeline(
      entries: [
        DayEntryMoment(date: now, entry: first, settings: settings),
        DayEntryMoment(date: refresh, entry: next, settings: settings),
      ],
      // Asked again as the last entry's own turn comes.
      policy: .after(next.now.refresh))
  }

  static func sample(at date: Date, settings: DeviceSettings) -> DayEntryMoment {
    DayEntryMoment(date: date, entry: .sample(at: date, week: settings.week), settings: settings)
  }
}

/// A widget's view in the person's テーマ, in the light or dark 外観 picks
/// (the system's on 端末に合わせる, and where the system recolors it), their marks' shape and 月と曜日, which the
/// system's relative times (3時間12分, 3 hr, 12 min) follow too. On the
/// lock screen the system draws the ground.
struct WidgetLook<Content: View>: View {
  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.widgetFamily) private var family
  @Environment(\.widgetRenderingMode) private var renderingMode
  let settings: DeviceSettings
  @ViewBuilder let content: Content

  var body: some View {
    let theme = settings.theme
    // 外観 holds only a widget drawn in full color: where the system
    // recolors it (the lock screen, 色合い and クリア) it reads the
    // system's light or dark, and dark words there would fade.
    let held = renderingMode == .fullColor
    let scheme =
      held ? (theme.isAlwaysDark ? .dark : settings.appearance.scheme ?? colorScheme) : colorScheme
    let colors = theme.colors(theme.isAlwaysDark ? .dark : scheme)
    let english = settings.heading.english
    content
      .environment(\.colorScheme, scheme)
      .environment(\.themeColors, colors)
      .environment(\.look, settings.look)
      .environment(\.english, english)
      .environment(\.locale, Locale(identifier: english ? "en_US" : "ja_JP"))
      .containerBackground(for: .widget) {
        if !family.onLockScreen {
          colors.backgroundCard
        }
      }
  }
}

extension WidgetFamily {
  /// The lock screen's sizes, drawn by the system in one color.
  var onLockScreen: Bool {
    self == .accessoryCircular || self == .accessoryRectangular || self == .accessoryInline
  }
}
