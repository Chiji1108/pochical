import GRDB
import PochicalKit
import SQLiteData
import SwiftUI
import WidgetKit

/// Asks the widgets for new entries, and the controls for their values,
/// at once as what they show changes on the device: the person's days,
/// patterns or repeating orders, their calendars and their order (a widget
/// with none picked reads the first), what their blank days mean, their groups,
/// who is in them and what those members' blank days mean, or the settings they are drawn in (spec/widgets.md,
/// When an entry is made).
struct WidgetReloads: ViewModifier {
  @Environment(Settings.self) private var settings
  @Dependency(\.defaultDatabase) private var database

  func body(content: Content) -> some View {
    content
      .task {
        // Once as the app starts, for widgets made before its database
        // was there, or while it could not be read.
        reloadWidgets()
        // The tables a widget's entry is read from: the person's own, and
        // their groups' for the widgets set to someone.
        let observation = DatabaseRegionObservation(
          tracking: [
            "days", "patterns", "patternOrder", "repeatOrders", "calendars", "calendarOrder", "groups",
            "groupMembers",
            "memberDays", "memberPatterns", "memberOrders", "memberCalendars",
          ].map {
            GRDB.Table<GRDB.Row>($0)
          })
        let watching = observation.start(in: database) { _ in
        } onChange: { _ in
          reloadWidgets()
        }
        // Kept while the screen is, let go as the task ends.
        while !Task.isCancelled {
          try? await Task.sleep(for: .seconds(3600))
        }
        watching.cancel()
      }
      .onChange(of: settings.device) { _, _ in
        reloadWidgets()
      }
  }
}

/// Asks every widget for new entries, and every control for its value.
func reloadWidgets() {
  WidgetCenter.shared.reloadAllTimelines()
  ControlCenter.shared.reloadAllControls()
}
