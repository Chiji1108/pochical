import PochicalDesign
import PochicalKit
import SQLiteData
import SwiftUI

// What a group is shown of one of the person's calendars (spec/calendar.md,
// グループに見せる): a row for the two in カレンダーの設定 and in グループの設定
// alike, each opening the two's own page.

/// A calendar or a group by its name, with what the two are to each other
/// under it: 見せない, or 見せる and whether its changes are told.
struct CalendarShareName: View {
  let name: String
  let share: CalendarShare

  var body: some View {
    NotedName(name: name, note: words)
  }

  private var words: String {
    switch share {
    case .hidden: "見せない"
    case .shown(tellsChanges: true): "見せる・変更を知らせる"
    case .shown(tellsChanges: false): "見せる・知らせない"
    }
  }
}

/// The page of a calendar and a group, titled with the other of the two
/// than the settings it opened from: 見せる, and while it is on
/// 変更を知らせる, each saved as it is turned.
struct CalendarSharePage: View {
  let calendarID: CalendarID
  let groupID: String
  let title: String

  var body: some View {
    CalendarBound(BoundCalendar(calendarID)) {
      CalendarShareSwitches(bound: $0, groupID: groupID)
    }
    .navigationTitle(title)
    .navigationBarTitleDisplayMode(.inline)
  }
}

private struct CalendarShareSwitches: View {
  @Environment(\.write) private var write
  @Fetch(CalendarSharingRequest()) private var sharing = CalendarSharing.unread
  /// The calendar the page opened on, which it goes with.
  let bound: BoundCalendar
  let groupID: String

  var body: some View {
    List {
      if let calendar = bound.kept {
        let share = sharing.share(of: calendar, with: groupID)
        Section {
          Toggle(
            "見せる",
            isOn: Binding(
              get: { share != .hidden },
              set: { on in
                write {
                  try OwnValues.setShown(
                    on, calendar: calendar.id, to: groupID, now: nowMs(), in: $0)
                }
              }))
        }
        .settingsRows()
        if case .shown(let tellsChanges) = share {
          Section {
            Toggle(
              "変更を知らせる",
              isOn: Binding(
                get: { tellsChanges },
                set: { on in
                  write {
                    try OwnValues.setTellsChanges(
                      on, calendar: calendar.id, in: groupID, now: nowMs(), in: $0)
                  }
                }))
          } footer: {
            Text("オフでも、表には出ます")
          }
          .settingsRows()
        }
      }
    }
    .settingsList()
    .bound(to: bound)
  }
}

private func nowMs() -> Int64 {
  Int64(Date.now.timeIntervalSince1970 * 1000)
}
