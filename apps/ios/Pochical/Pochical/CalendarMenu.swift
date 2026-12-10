import PochicalDesign
import PochicalKit
import SQLiteData
import SwiftUI

// The person's calendars on the calendar's page (spec/calendar.md,
// Calendars): the heading's trailing group, its calendar menu, and what
// that opens, カレンダーを追加 and カレンダー, the calendars' page, with each
// calendar's カレンダーの設定 over it; 設定 › カレンダー opens the same page.

private func nowMs() -> Int64 {
  Int64(Date.now.timeIntervalSince1970 * 1000)
}

/// The heading's trailing group, one piece of glass as a bar's group of
/// buttons: 今月 while another month is shown, the save menu (/design's),
/// and the calendar button, its icon alone, which opens the calendar menu.
/// Several calendars side by side are only looked over, so nothing is
/// saved from them.
struct CalendarActions: View {
  @Environment(ShownCalendars.self) private var calendars
  @Environment(Settings.self) private var settings
  let position: PagerPosition
  /// The page 今月 goes back to.
  let todayPage: Int
  let period: ShiftPeriod
  let onToday: () -> Void
  let onPicture: () -> Void
  let onAddToCalendar: () -> Void
  /// カレンダーを追加 and カレンダーを編集….
  let onAddCalendar: () -> Void
  let onEditCalendars: () -> Void

  var body: some View {
    HStack(spacing: 0) {
      TodayFade(position: position, todayPage: todayPage, grouped: true) {
        // A period's page is no month: its way back is to today's.
        TodayButton(unit: period.byPeriod ? "日" : "月", grouped: true, action: onToday)
      }
      if !calendars.sideBySide {
        Menu {
          Button("画像で保存", systemImage: "photo", action: onPicture)
          // Someone else's shifts are not the person's device's to hold.
          if calendars.shown?.owner == nil {
            Button("端末カレンダーに追加", systemImage: "calendar.badge.plus", action: onAddToCalendar)
          }
        } label: {
          icon(
            period.byPeriod ? "この期間のシフトを保存" : "この月のシフトを保存",
            systemImage: "square.and.arrow.down")
        }
      }
      Menu {
        menu
      } label: {
        icon(calendars.name.map { "カレンダー、\($0)" } ?? "カレンダー", systemImage: "calendar")
      }
    }
    .padding(.horizontal, 4)
    .glassEffect(.regular.interactive(), in: .capsule)
  }

  private func icon(_ name: String, systemImage: String) -> some View {
    Label(name, systemImage: systemImage)
      .labelStyle(.iconOnly)
      .padding(.horizontal, 10)
      .frame(minWidth: Metrics.touch, minHeight: Metrics.touch)
      .contentShape(.rect)
  }

  /// The calendars to check those shown among, once there are two, then
  /// adding one and the calendars' page.
  @ViewBuilder private var menu: some View {
    if calendars.home.count > 1 {
      Section("表示するカレンダー") {
        ForEach(calendars.home) { calendar in
          Toggle(
            isOn: Binding(
              get: { calendars.together.contains { $0.id == calendar.id } },
              set: { _ in settings.device.shownCalendars = calendars.checking(calendar.id) })
          ) {
            Text(calendar.name)
            // Under it, as a menu's item has a subtitle.
            if let owner = calendar.ownerNote { Text(owner) }
          }
        }
      }
      // The menu's own, not the app's switch, which a menu cannot hold.
      .toggleStyle(.automatic)
      // Open on a tap, for several to be checked one after another.
      .menuActionDismissBehavior(.disabled)
    }
    Section {
      if calendars.own.count < SyncLimits.calendars {
        Button("カレンダーを追加", systemImage: "plus", action: onAddCalendar)
      }
      Button("カレンダーを編集…", systemImage: "pencil", action: onEditCalendars)
    }
  }
}

extension KeptCalendar {
  /// 持ち主 さくら, under the name of someone else's; nil for the person's
  /// own.
  fileprivate var ownerNote: String? { owner.map { "持ち主 \($0.name)" } }
}

/// カレンダー from the calendar menu: the page in a stack of its own.
struct CalendarsSheet: View {
  @Environment(\.dismiss) private var dismiss
  /// What its pages say, over the sheet, as the root's is under it.
  @State private var notice = Notice()

  var body: some View {
    NavigationStack {
      CalendarsPage()
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
          }
        }
    }
    .environment(\.say, SayAction(say: notice.say))
    .overlay(alignment: .top) {
      if let words = notice.words {
        NoticeCapsule(words: words)
          .comesAsNotice()
      }
    }
  }
}

/// カレンダー, the calendars' page (/design's CalendarsPage): every calendar
/// of the person's in their order, then those others let them edit, each
/// opening its カレンダーの設定, the person's own sorted by their handles
/// while there are two or more, and adding one. From the calendar menu in
/// a sheet (`CalendarsSheet`), and from 設定 pushed over it.
struct CalendarsPage: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.write) private var write
  @Environment(ShownCalendars.self) private var calendars
  /// Whether it is one of the navigator's pages (`PageLink`), rather than
  /// in a stack of its own.
  var onNavigator = false
  @State private var editMode = EditMode.inactive
  @State private var adding = false

  var body: some View {
    let own = calendars.own
    let sorting = editMode.isEditing
    List {
      Section {
        ForEach(own) { row(of: $0) }
          .onMove { from, to in
            var ids = own.map(\.id)
            ids.move(fromOffsets: from, toOffset: to)
            write { try OwnValues.orderCalendars(ids, now: nowMs(), in: $0) }
          }
        // Others' follow in their groups' order.
        ForEach(calendars.all.filter { $0.owner != nil }) { row(of: $0) }
      } footer: {
        if own.count > 1, own.contains(where: \.ofShifts) {
          Text("いちばん上のシフトのカレンダーを、Siri やショートカットが使います")
        }
      }
      .settingsRows()
      Section {
        if !sorting, own.count < SyncLimits.calendars {
          Button {
            adding = true
          } label: {
            Label("カレンダーを追加", systemImage: "plus")
              .foregroundStyle(colors.accentDefault)
          }
          .settingsRows()
        }
      } footer: {
        if sorting {
          Text("つまみを上下に動かして並べ替えます。カレンダーのメニューも、この順に並びます。")
        }
      }
    }
    .settingsList()
    .environment(\.editMode, $editMode)
    .navigationTitle("カレンダー")
    .toolbar {
      // While sorting too, should the others go meanwhile, so it can end.
      if own.count > 1 || sorting {
        ToolbarItem(placement: .primaryAction) {
          SortButton(editMode: $editMode)
        }
      }
    }
    .sheet(isPresented: $adding) {
      CalendarAddSheet()
    }
  }

  @ViewBuilder private func row(of calendar: KeptCalendar) -> some View {
    let notes = [calendar.ownerNote, calendars.isHidden(calendar.id) ? "非表示" : nil]
      .compactMap(\.self)
    let name = NotedName(
      name: calendar.name, note: notes.isEmpty ? nil : notes.joined(separator: "・"))
    if editMode.isEditing {
      name
    } else {
      CalendarsLink(onNavigator: onNavigator) {
        CalendarSettingsPage(id: calendar.id, onNavigator: onNavigator)
      } label: {
        name
      }
    }
  }
}

/// A link to a page over カレンダー, pushed as カレンダー itself is: by the
/// navigator (`PageLink`), or on the stack of its own it is in.
struct CalendarsLink<Label: View, Destination: View>: View {
  let onNavigator: Bool
  @ViewBuilder let destination: () -> Destination
  @ViewBuilder let label: () -> Label

  var body: some View {
    if onNavigator {
      PageLink(destination: destination, label: label)
    } else {
      NavigationLink(destination: destination, label: label)
    }
  }
}

/// カレンダーを追加: a name and what it holds, シフト or 予定. A calendar of
/// plans starts with a ready-made set picked here; one of shifts then asks
/// for its patterns as はじめの設定 does, from the same questions. Made only
/// as the sheet finishes, with what it starts with, so one closed partway
/// makes nothing; last in the order, and shown at once.
struct CalendarAddSheet: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.dismiss) private var dismiss
  @Environment(\.write) private var write
  @Environment(Settings.self) private var settings
  @State private var name = ""
  @State private var ofShifts = true
  @State private var plans = ReadyPatterns.planSets[0]
  @State private var path: [OnboardingStep] = []

  var body: some View {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
    NavigationStack(path: $path) {
      Form {
        Section {
          LimitedTextField(
            placeholder: "名前（推し活、けんた など）", text: $name, limit: TextLimits.calendarName)
        }
        .settingsRows()
        Section {
          Picker("入れるもの", selection: $ofShifts) {
            Text("シフト").tag(true)
            Text("予定").tag(false)
          }
          .pickerStyle(.segmented)
          .labelsHidden()
          .settingsOnPage()
        } footer: {
          Text(ofShifts ? "このあと、はじめの設定と同じように働き方を選びます。" : "入れる予定の種類を選んでください。あとで変えられます。")
        }
        if !ofShifts {
          Section {
            ForEach(ReadyPatterns.planSets) { set in
              Button {
                plans = set
              } label: {
                HStack(spacing: 12) {
                  Text(set.emoji)
                    .font(.title2)
                  VStack(alignment: .leading, spacing: 2) {
                    Text(set.title)
                      .foregroundStyle(colors.textPrimary)
                    Text(set.note)
                      .font(.footnote)
                      .foregroundStyle(colors.textTertiary)
                  }
                  Spacer()
                  if set == plans {
                    Image(systemName: "checkmark")
                      .foregroundStyle(colors.accentDefault)
                      .accessibilityHidden(true)
                  }
                }
                .contentShape(.rect)
              }
              .buttonStyle(.plain)
              .accessibilityAddTraits(set == plans ? .isSelected : [])
            }
          }
          .settingsRows()
        }
      }
      .settingsList()
      .navigationTitle("カレンダーを追加")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button(ofShifts ? "次へ" : "追加", systemImage: "checkmark", role: .confirm) {
            add(named: trimmed)
          }
          .disabled(trimmed.isEmpty || !fitsCalendarName(trimmed))
        }
      }
      .navigationDestination(for: OnboardingStep.self) { step in
        JobQuestions(
          path: $path, step: step, calendar: .new(named: trimmed), onBegun: show)
        .readableWidth()
      }
    }
  }

  /// A calendar of plans is made now, with its set; one of shifts goes on
  /// to its questions, which make it with its job.
  private func add(named name: String) {
    guard !ofShifts else {
      path = [.kind]
      return
    }
    var id: CalendarID?
    let kept = write { db in
      // A calendar of plans pages by the month.
      id = try OwnValues.makeCalendar(
        named: name, plans: plans, periodStart: 1, now: nowMs(), in: db)
    }
    if kept, let id { show(id) }
  }

  /// The calendar made is shown at once, alone.
  private func show(_ id: CalendarID) {
    settings.device.shownCalendars = [id]
    dismiss()
  }
}

/// カレンダーの設定, over カレンダー: bound to its calendar as it opens, so
/// nothing of a calendar is read for a row not opened.
private struct CalendarSettingsPage: View {
  let id: CalendarID
  let onNavigator: Bool

  var body: some View {
    CalendarBound(BoundCalendar(id)) { CalendarSettings(bound: $0, onNavigator: onNavigator) }
  }
}

/// A calendar's settings, titled with its name: the name, シフトの期間 and
/// 休みの日は入れない for a calendar of shifts, what each group is shown of it,
/// 持ち主を変える, its switches, ホームに表示しない, and deleting it, not
/// offered for the account's last. Someone else's has its 持ち主 first, with
/// 持ち主になりたい, what its group is shown of these dimmed, as its owner's
/// to change, and ホームに表示しない.
private struct CalendarSettings: View {
  @Environment(\.write) private var write
  @Environment(Settings.self) private var settings
  @Environment(ShownCalendars.self) private var calendars
  /// The calendar the page opened on, which it goes with, back to カレンダー,
  /// once it is gone.
  let bound: BoundCalendar
  let onNavigator: Bool
  @FetchAll(GroupRow.order(by: \.joinedAtMs)) private var groups
  @Fetch(CalendarSharingRequest()) private var sharing = CalendarSharing.unread
  @State private var name = ""
  @State private var deleting = false

  /// The calendar the page edits, while it is kept.
  private var calendar: KeptCalendar? { bound.kept }

  /// The groups shown one of the person's own.
  private var groupsShown: [String] {
    guard let calendar, calendar.owner == nil else { return [] }
    return groups.map(\.id).filter { sharing.share(of: calendar, with: $0) != .hidden }
  }

  var body: some View {
    List {
      if let calendar {
        if let owner = calendar.owner {
          Section {
            LabeledContent("持ち主") {
              Label {
                Text(owner.name).lineLimit(1)
              } icon: {
                MemberAvatar(
                  name: owner.name, photoID: owner.photoID, shelf: .group(owner.groupID),
                  size: 28, userID: owner.userID)
              }
            }
            // From the row's own words, not from the owner's name.
            .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
            AskToOwnButton(calendarID: calendar.id.id, owner: owner)
          } footer: {
            Text("名前と設定は、持ち主の\(owner.name)さんが変えられます")
          }
          .settingsRows()
        }
        Section {
          if calendar.owner == nil {
            LabeledContent("名前") {
              LimitedTextField(
                placeholder: calendar.unnamed, text: $name,
                limit: TextLimits.calendarName, onEndEditing: rename)
            }
          } else {
            LabeledContent("名前", value: calendar.name)
          }
        }
        .settingsRows()
        .disabled(calendar.owner != nil)
        // A calendar of shifts' alone: a calendar of plans pages by the
        // month, and its 何もない is chosen as it is made (spec/calendar.md,
        // The shift period, Days left blank).
        if calendar.ofShifts {
          // Most people's shifts come by the month, so it starts as the
          // month; a workplace closing on its own day picks the day its
          // shifts start.
          Section {
            Picker(
              "1ページの期間",
              selection: Binding(
                get: { calendar.period(account: settings.device.period).start },
                set: { start in
                  write { try OwnValues.setPeriod(start, of: calendar.id, now: nowMs(), in: $0) }
                })
            ) {
              ForEach(ShiftPeriod.starts, id: \.self) { start in
                Text(ShiftPeriod.name(of: start)).tag(start)
              }
            }
          } header: {
            Text("シフトの期間")
          } footer: {
            Text("シフトが15日から翌月14日の分で出るなら「15日〜翌月14日」に。このカレンダーの1ページ、お休みの数、画像と端末カレンダーへの保存が、この期間になります。")
          }
          .settingsRows()
          .disabled(calendar.owner != nil)
          Section {
            Toggle(
              "休みの日は入れない",
              isOn: Binding(
                get: { calendar.blanks == .off },
                set: { set($0 ? .off : .unentered, of: calendar.id) }))
          } footer: {
            Text("オンにすると、シフトの間の空いた日を休みとして数えます。")
          }
          .settingsRows()
          .disabled(calendar.owner != nil)
        }
        if calendar.owner == nil, !groups.isEmpty {
          Section("グループに見せる") {
            ForEach(groups) { group in
              CalendarsLink(onNavigator: onNavigator) {
                CalendarSharePage(
                  calendarID: calendar.id, groupID: group.id, title: group.name,
                  onNavigator: onNavigator)
              } label: {
                Label {
                  CalendarShareName(
                    name: group.name, share: sharing.share(of: calendar, with: group.id))
                } icon: {
                  GroupMarkBadge(mark: group.mark, shelf: .group(group.id))
                }
              }
            }
          }
          .settingsRows()
        }
        if calendar.owner == nil {
          OwnerChangeSection(calendar: calendar)
          switches(of: calendar)
        }
        // The last one on the home stays there.
        if calendars.isHidden(calendar.id) || calendars.home.count > 1 {
          Section {
            Toggle(
              "ホームに表示しない",
              isOn: Binding(
                get: { calendars.isHidden(calendar.id) },
                set: { hidden in
                  write { try OwnValues.setHidden(hidden, calendar.id, now: nowMs(), in: $0) }
                }))
          } footer: {
            Text("グループの表には、これまでどおり出ます")
          }
          .settingsRows()
        }
        if calendar.owner == nil, calendars.own.count > 1 {
          Section {
            Button("カレンダーを消す", role: .destructive) { deleting = true }
          }
          .settingsRows()
        }
      }
    }
    .settingsList()
    .navigationTitle(calendar?.name ?? "")
    .navigationBarTitleDisplayMode(.inline)
    // Who its owner may change to comes by the sockets of the groups shown
    // it.
    .holdsSockets(of: groupsShown)
    .bound(to: bound)
    .onChange(of: calendar?.id, initial: true) {
      name = calendar?.ownName ?? ""
    }
    .alert("「\(calendar?.name ?? "")」を消しますか？", isPresented: $deleting) {
      Button("消す", role: .destructive) { delete() }
      Button("キャンセル", role: .cancel) {}
    } message: {
      Text("入れた予定とシフトもすべて消えます。もとに戻せません。")
    }
  }

  /// リマインド and 端末カレンダーに追加, whether its shifts are the device's to
  /// say and keep.
  private func switches(of calendar: KeptCalendar) -> some View {
    Section {
      Toggle(
        "リマインド",
        isOn: Binding(
          get: { calendar.reminds },
          set: { on in write { try OwnValues.setReminds(on, of: calendar.id, now: nowMs(), in: $0) } }))
      Toggle(
        "端末カレンダーに追加",
        isOn: Binding(
          get: { calendar.addsToDeviceCalendar },
          set: { on in
            write {
              try OwnValues.setAddsToDeviceCalendar(on, of: calendar.id, now: nowMs(), in: $0)
            }
          }))
    } footer: {
      Text("リマインドはこのカレンダーの日も知らせます。端末カレンダーに追加は、自動で反映がオンのとき、このカレンダーの日も入れます。")
    }
    .settingsRows()
  }

  private func rename() {
    guard let calendar else { return }
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard trimmed != calendar.ownName else { return }
    if !write({ try OwnValues.renameCalendar(calendar.id, to: trimmed, now: nowMs(), in: $0) }) {
      name = calendar.ownName
    }
  }

  /// The calendar's value, sent whole; nothing on the days changes.
  private func set(_ blank: Blank, of id: CalendarID) {
    write { try OwnValues.setBlanks(blank, of: id, now: nowMs(), in: $0) }
  }

  /// Gone from every device with what it held, and from those shown
  /// (`ShownCalendars.together`); the page goes as it is gone.
  private func delete() {
    write { try OwnValues.deleteCalendar(bound.id, now: nowMs(), in: $0) }
  }
}
