import PochicalKit
import SQLiteData
import SwiftUI

/// One of the person's calendars a screen is bound to as it opens, the one
/// shown then: the screen and every page it opens read and write that
/// calendar alone, whichever is shown meanwhile, and go once it is gone,
/// deleted here or on another device, so an edit never lands in the
/// calendar shown in its place (spec/calendar.md, Calendars). The one
/// shown is `ShownCalendars.bound`; a screen keeps it with
/// `CalendarBound` and hands it on to the pages it opens as it is.
@MainActor @Observable final class BoundCalendar {
  let id: CalendarID
  @ObservationIgnored @Fetch private var value: BoundCalendarRequest.Value

  init(_ id: CalendarID) {
    self.id = id
    _value = Fetch(wrappedValue: .unread, BoundCalendarRequest(id))
  }

  /// The calendar as listed, nil once it is gone.
  var kept: KeptCalendar? { value.kept }
  /// Its days, patterns and orders.
  var calendar: OwnCalendar { value.calendar }
  /// Deleted since the screen opened.
  var isGone: Bool { value.read && value.kept == nil }

  /// Its シフトの期間, which its pages hold (`KeptCalendar.period`):
  /// `account` is the account's of before, read for a calendar with none
  /// of its own, and for one not read yet.
  func period(account: ShiftPeriod) -> ShiftPeriod {
    kept?.period(account: account) ?? account
  }
}

/// Binds `content` to the calendar shown as it first draws
/// (`ShownCalendars.bound` then), kept however often it is drawn again:
/// the way into every screen that reads or writes one calendar.
struct CalendarBound<Content: View>: View {
  @State private var calendar: BoundCalendar
  @ViewBuilder let content: (BoundCalendar) -> Content

  init(_ shown: BoundCalendar, @ViewBuilder content: @escaping (BoundCalendar) -> Content) {
    _calendar = State(wrappedValue: shown)
    self.content = content
  }

  var body: some View {
    content(calendar)
  }
}

extension View {
  /// Goes, as its close or back does, once `calendar` is gone: each page
  /// bound to it, as UIKit hosts the pages a link opens apart.
  func bound(to calendar: BoundCalendar) -> some View {
    modifier(LeavesWhenGone(calendar: calendar))
  }
}

private struct LeavesWhenGone: ViewModifier {
  @Environment(\.dismiss) private var dismiss
  let calendar: BoundCalendar

  func body(content: Content) -> some View {
    content.onChange(of: calendar.isGone, initial: true) { _, gone in
      if gone { dismiss() }
    }
  }
}
