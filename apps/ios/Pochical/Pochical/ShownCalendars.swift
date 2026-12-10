import PochicalKit
import SQLiteData
import SwiftUI

/// The person's calendars and those others let them edit, and those
/// カレンダー shows (spec/calendar.md, Calendars): one its month, several
/// side by side, the first of them the calendar shown for every screen that
/// reads or enters one: the month, a day's detail, 設定's pages of its
/// patterns and work, the save menu's picture and 端末カレンダーに追加. Held by
/// the root, read again as the database or the device's pick changes, and
/// given to the screens UIKit hosts too. Each shown is a `BoundCalendar`, so
/// a screen that opens on one keeps that calendar (`CalendarBound`) as
/// another is shown.
@MainActor @Observable final class ShownCalendars {
  @ObservationIgnored @Fetch(CalendarsRequest()) private var listed = ListedCalendars.unread
  /// The device's pick, nil for none.
  private var picked: [CalendarID]?
  /// Those last shown, each made again only as it comes back.
  @ObservationIgnored private var last: [BoundCalendar] = []

  init() {
    picked = DeviceSettings.kept().shownCalendars
  }

  /// Every one, the person's own in their order first, those off their
  /// home among them: カレンダー's list.
  var all: [KeptCalendar] { listed.all }
  /// The person's own.
  var own: [KeptCalendar] { listed.own }
  /// Those on their home, which the menu lists and the page shows.
  var home: [KeptCalendar] { listed.home }
  func isHidden(_ id: CalendarID) -> Bool { listed.isHidden(id) }

  /// The calendars shown, in their order, never none: those picked that
  /// are on the home, whoever their owner has become since, else the first
  /// of it.
  var together: [BoundCalendar] {
    let shown = togetherCalendars(picked?.map(listed.followed), of: home.map(\.id))
    let ids = shown.isEmpty ? [""] : shown
    if ids != last.map(\.id) {
      last = ids.map { id in last.first { $0.id == id } ?? BoundCalendar(id) }
    }
    return last
  }

  /// Several are shown, side by side.
  var sideBySide: Bool { together.count > 1 }

  /// The calendar shown, the first of them, where one is read.
  var bound: BoundCalendar { together[0] }

  /// The calendar shown, its id and days, always one listed.
  var id: CalendarID { bound.id }
  var calendar: OwnCalendar { bound.calendar }
  /// The calendar shown as listed.
  var shown: KeptCalendar? { bound.kept }

  /// What is shown in words, 推し活 or 2個のカレンダー; nil while one
  /// calendar is on the home, which nothing needs to name.
  var name: String? {
    guard home.count > 1 else { return nil }
    return sideBySide ? "\(together.count)個のカレンダー" : shown?.name
  }

  /// Those shown once `id` is tapped in the calendar menu.
  func checking(_ id: CalendarID) -> [CalendarID] {
    checkedCalendars(together.map(\.id), tapping: id, of: home.map(\.id))
  }

  /// Shows the calendars `picked` from now on, else the first of the order.
  func show(_ picked: [CalendarID]?) {
    self.picked = picked
  }
}
