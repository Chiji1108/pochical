import PochicalKit
import SQLiteData
import SwiftUI

/// The person's calendars and the one カレンダー shows (spec/calendar.md,
/// Calendars), for every screen that reads or enters it: the month, a
/// day's detail, 設定's pages of its patterns and work, the save menu's
/// picture and 端末カレンダーに追加. Held by the root, read again as the
/// database or the device's pick changes, and given to the screens UIKit
/// hosts too. The calendar shown is a `BoundCalendar`, so a screen that
/// opens on it keeps that calendar (`CalendarBound`) as another is shown.
@MainActor @Observable final class ShownCalendars {
  @ObservationIgnored @Fetch(CalendarsRequest()) private var listed: [KeptCalendar] = []
  /// The device's pick, nil for none.
  private var picked: CalendarID?
  /// The calendar last shown, made again only as another is.
  @ObservationIgnored private var last: BoundCalendar?

  init() {
    picked = DeviceSettings.kept().shownCalendar
  }

  /// The person's calendars in their order.
  var all: [KeptCalendar] { listed }

  /// The calendar shown: the pick while it is listed, else the first of
  /// the order.
  var bound: BoundCalendar {
    let id = pickedCalendar(picked, of: listed.map(\.id)) ?? ""
    if let last, last.id == id { return last }
    let bound = BoundCalendar(id)
    last = bound
    return bound
  }

  /// The calendar shown, its id and days, always one listed.
  var id: CalendarID { bound.id }
  var calendar: OwnCalendar { bound.calendar }
  /// The calendar shown as listed.
  var shown: KeptCalendar? { bound.kept }

  /// Shows the calendar `picked` from now on, else the first of the order.
  func show(_ picked: CalendarID?) {
    self.picked = picked
  }
}
