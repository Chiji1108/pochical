import PochicalKit
import SQLiteData
import SwiftUI
import UserNotifications

/// The reminders' notifications, put in the system's queue ahead of time
/// (/design's RemindersPage; spec/calendar.md, Reminders). iOS keeps 64 an
/// app may have waiting, so the nearest ones go in, two weeks ahead, and
/// all of them are put in anew whenever the days, the patterns, the
/// reminders or the permission change, and each time the app comes back.
enum ReminderSchedule {
  /// The requests' ids start with it, so the chats' are never touched.
  static let prefix = "reminder."
  private static let daysAhead = 14
  /// Under iOS's 64, leaving room.
  private static let most = 60

  @MainActor static func update(calendar: RemindedDays, reminders: [Reminder], allowed: Bool) async {
    let center = UNUserNotificationCenter.current()
    let waiting = await center.pendingNotificationRequests().map(\.identifier)
      .filter { $0.hasPrefix(prefix) }
    // An update put aside by a newer one adds nothing after it: what it
    // would add may be what the newer one just took out.
    guard !Task.isCancelled else { return }
    center.removePendingNotificationRequests(withIdentifiers: waiting)
    guard allowed else { return }
    let today = Day.today
    let through = today.adding(days: daysAhead)
    let now = Date.now
    let firings = reminders.filter(\.on)
      .flatMap { calendar.firings(of: $0, from: today, through: through) }
      .map { ($0, date(of: $0.firing)) }
      .filter { $0.1 > now }
      .sorted { $0.1 < $1.1 }
      .prefix(most)
    for ((calendarID, firing), _) in firings {
      guard !Task.isCancelled else { return }
      let content = UNMutableNotificationContent()
      content.title = firing.title
      if let body = firing.body {
        content.body = body
      }
      content.sound = .default
      let trigger = UNCalendarNotificationTrigger(
        dateMatching: firing.day.components(at: firing.minute, in: .current), repeats: false)
      // A day of two calendars is reminded of for each.
      let id = "\(prefix)\(firing.reminderID).\(calendarID.rawValue).\(firing.shiftDay.key)"
      try? await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
  }

  /// When it arrives, on the device's clock.
  static func date(of firing: ReminderFiring) -> Date {
    firing.day.date(at: firing.minute, in: .current)
  }
}

/// Puts the reminders in the queue anew as anything they read changes:
/// the days and orders, the patterns, the calendars whose リマインド is on,
/// the reminders, the permission, and the day itself as the app comes
/// back.
struct ReminderUpdates: ViewModifier {
  @Environment(Settings.self) private var settings
  @Environment(\.scenePhase) private var scenePhase
  @Fetch(SwitchedCalendarsRequest(.remind)) private var reminded = SwitchedCalendarsRequest.Value.empty

  private struct Key: Hashable {
    let calendar: RemindedDays
    let reminders: [Reminder]
    let allowed: Bool
    let today: Day
    let active: Bool
  }

  func body(content: Content) -> some View {
    let allowed = Notifications.shared.permission == .allowed
    let calendar = RemindedDays(reminded.calendars)
    content.task(
      id: Key(
        calendar: calendar, reminders: settings.device.reminders, allowed: allowed, today: .today,
        active: scenePhase == .active)
    ) {
      guard scenePhase == .active else { return }
      await ReminderSchedule.update(
        calendar: calendar, reminders: settings.device.reminders, allowed: allowed)
    }
  }
}
