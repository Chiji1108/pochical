import AppIntents
import PochicalKit
import SwiftUI
import WidgetKit

// The controls for Control Center, the lock screen and the Action button
// (spec/widgets.md, Shortcuts and controls).

/// A control's editing: the calendar it reads, as a shortcut's.
struct CalendarControlIntent: ControlConfigurationIntent {
  static let title: LocalizedStringResource = "カレンダー"
  static let description = IntentDescription("使うカレンダーを選べます。")

  @Parameter(title: "カレンダー")
  var calendar: CalendarEntity?
}

/// 今日を開く: the calendar on today, as a widget's tap opens it.
struct TodayControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    AppIntentControlConfiguration(kind: "today", intent: CalendarControlIntent.self) { set in
      ControlWidgetButton(action: OpenPlaceIntent(.today, calendar: set.calendar)) {
        Label {
          Text("今日を開く")
          if let calendar = set.calendar { Text(calendar.name) }
        } icon: {
          Image(systemName: "calendar")
        }
      }
    }
    .displayName("今日を開く")
    .description("カレンダーを今日で開きます。")
  }
}

/// 次の休み: the date of the next day off, opening it in the calendar.
struct NextOffControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    AppIntentControlConfiguration(kind: "nextOff", provider: NextOffValue.Provider()) { value in
      // The day is worked out again as it is tapped, so a value shown
      // before it changed never opens a day gone by.
      ControlWidgetButton(action: OpenPlaceIntent(.nextOff, calendar: value.calendar)) {
        Label {
          Text(value.calendar.map { "\($0.name)の次の休み" } ?? "次の休み")
          Text(value.words)
        } icon: {
          Image(systemName: "moon.zzz")
        }
      }
    }
    .displayName("次の休み")
    .description("次の休みの日付。押すとその日を開きます。")
  }
}

/// What 次の休み shows: the date of the soonest day off, today's when it
/// is off, which stays true as days go by until that day has gone; or why
/// none is ahead.
struct NextOffValue {
  let words: String
  /// The calendar picked for the control, which its tap opens.
  let calendar: CalendarEntity?

  init(_ entry: WidgetEntry, calendar: CalendarEntity?, english: Bool) {
    self.calendar = calendar
    let words = WidgetWords(english: english)
    // The day it opens, the same function's.
    self.words =
      entry.soonestOff == nil
      ? noOffWords(entry.offs.none, words: words) : words.date(entry.nextOffDay)
  }

  struct Provider: AppIntentControlValueProvider {
    /// The gallery's, the sample week's as the widgets' gallery shows.
    func previewValue(configuration: CalendarControlIntent) -> NextOffValue {
      let settings = DeviceSettings.kept()
      return NextOffValue(
        .sample(at: .now, week: settings.week), calendar: configuration.calendar,
        english: settings.heading.english)
    }

    func currentValue(configuration: CalendarControlIntent) async throws -> NextOffValue {
      let settings = DeviceSettings.kept()
      return NextOffValue(
        currentWidgetEntry(calendar: configuration.calendar?.calendarID, settings),
        calendar: configuration.calendar, english: settings.heading.english)
    }
  }
}
