import PochicalKit
import SQLiteData
import SwiftUI

/// The person's calendars and the one カレンダー shows (spec/calendar.md,
/// Calendars), for every screen that reads or enters it: the month, a
/// day's detail, 設定's pages of its patterns and work, the save menu's
/// picture and 端末カレンダーに追加. Held by the root, read again as the
/// database or the device's pick changes, and given to the screens UIKit
/// hosts too.
@MainActor @Observable final class ShownCalendars {
  @ObservationIgnored @Fetch private var value: ShownCalendarRequest.Value

  init() {
    _value = Fetch(
      wrappedValue: .empty, ShownCalendarRequest(picked: DeviceSettings.kept().shownCalendar))
  }

  /// The person's calendars in their order.
  var all: [KeptCalendar] { value.calendars }
  /// The calendar shown, its id and days, always one listed.
  var id: CalendarID { value.id }
  var calendar: OwnCalendar { value.calendar }
  /// The calendar shown as listed.
  var shown: KeptCalendar? { value.shown }

  /// Reads the calendar `picked` from now on, else the first of the order.
  func show(_ picked: CalendarID?) async {
    _ = try? await $value.load(ShownCalendarRequest(picked: picked))
  }
}
