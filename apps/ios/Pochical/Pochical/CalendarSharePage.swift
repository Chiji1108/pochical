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
/// 変更を知らせる, each saved as it is turned, and 編集できる人.
struct CalendarSharePage: View {
  let calendarID: CalendarID
  let groupID: String
  let title: String
  /// Its links go by the navigator, as it came (CalendarsLink).
  let onNavigator: Bool

  var body: some View {
    CalendarBound(BoundCalendar(calendarID)) {
      CalendarShareSwitches(bound: $0, groupID: groupID, onNavigator: onNavigator)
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
  let onNavigator: Bool
  @FetchAll private var members: [GroupMemberRow]
  @Environment(\.meID) private var meID

  init(bound: BoundCalendar, groupID: String, onNavigator: Bool) {
    self.bound = bound
    self.groupID = groupID
    self.onNavigator = onNavigator
    _members = FetchAll(GroupMemberRow.inGroup(groupID))
  }

  /// 自分だけ, みんな, or the names of those picked who are in the group;
  /// nothing while who is in the group has not come.
  private func words(_ editors: CalendarEditors) -> String {
    if editors.isEveryone { return "みんな" }
    // The person is one of them, so none is a group whose socket has not
    // brought them yet.
    if members.isEmpty { return "" }
    let names = members.filter { $0.userID != meID && editors.contains($0) }.map(\.shownName)
    return names.isEmpty ? "自分だけ" : names.joined(separator: "、")
  }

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
          Section {
            CalendarsLink(onNavigator: onNavigator) {
              CalendarEditorsPage(bound: bound, groupID: groupID)
            } label: {
              LabeledContent("編集できる人") {
                Text(words(sharing.editors(of: calendar.id, in: groupID))).lineLimit(1)
              }
            }
          }
          .settingsRows()
        }
      }
    }
    .settingsList()
    .holdsSocket(of: groupID)
    .bound(to: bound)
  }
}

/// 編集できる人 of a calendar in a group: everyone in it, whoever comes and
/// goes, or the people checked, none being 自分だけ.
private struct CalendarEditorsPage: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.write) private var write
  @Environment(\.meID) private var meID
  @Fetch(CalendarSharingRequest()) private var sharing = CalendarSharing.unread
  @FetchAll private var members: [GroupMemberRow]
  let bound: BoundCalendar
  let groupID: String

  init(bound: BoundCalendar, groupID: String) {
    self.bound = bound
    self.groupID = groupID
    _members = FetchAll(GroupMemberRow.inGroup(groupID))
  }

  var body: some View {
    let editors = sharing.editors(of: bound.id, in: groupID)
    let others = members.filter { $0.userID != meID }
    List {
      Section {
        Picker(
          "編集できる人",
          selection: Binding(
            get: { editors.isEveryone }, set: { set($0 ? .everyone : .noOne) })
        ) {
          NotedName(
            name: "このグループのみんな",
            note: "あとからグループに入った人も編集できます。抜けた人は編集できなくなります。"
          )
          .tag(true)
          Text("人を選ぶ").tag(false)
        }
        .pickerStyle(.inline)
        .labelsHidden()
      }
      .settingsRows()
      if !editors.isEveryone, !others.isEmpty {
        Section {
          ForEach(others, id: \.userID) { member in
            let picked = editors.contains(member)
            Button {
              set(.people(others.filter { editors.contains($0) != ($0.userID == member.userID) }))
            } label: {
              HStack {
                Label {
                  Text(member.shownName).lineLimit(1).foregroundStyle(colors.textPrimary)
                } icon: {
                  MemberAvatar(
                    name: member.shownName, photoID: member.photoID, shelf: .group(groupID),
                    size: 28, userID: member.userID)
                }
                Spacer()
                Image(systemName: "checkmark")
                  .fontWeight(.semibold)
                  .foregroundStyle(colors.accentDefault)
                  .opacity(picked ? 1 : 0)
              }
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(picked ? .isSelected : [])
          }
        }
        .settingsRows()
      }
    }
    .settingsList()
    .navigationTitle("編集できる人")
    .navigationBarTitleDisplayMode(.inline)
    .holdsSocket(of: groupID)
    .bound(to: bound)
  }

  private func set(_ editors: CalendarEditors) {
    write { try OwnValues.setEditors(editors, of: bound.id, in: groupID, now: nowMs(), in: $0) }
  }
}

extension GroupMemberRow {
  /// Those in the group now, in the order they joined.
  fileprivate static func inGroup(_ groupID: String) -> some SelectStatementOf<GroupMemberRow> & Sendable {
    GroupMemberRow.where { $0.groupID.eq(groupID) && !$0.left }.order(by: \.joinedAtMs)
  }
}

private func nowMs() -> Int64 {
  Int64(Date.now.timeIntervalSince1970 * 1000)
}
