import PochicalDesign
import PochicalKit
import SwiftUI

// The person's calendars on the calendar's page (spec/calendar.md,
// Calendars): the heading's trailing group, its calendar menu, and what
// that opens, カレンダーを追加 and カレンダーの設定.

private func nowMs() -> Int64 {
  Int64(Date.now.timeIntervalSince1970 * 1000)
}

/// The heading's trailing group, one piece of glass as a bar's group of
/// buttons: the save menu (/design's), and the calendar button, which says
/// the calendar shown, its icon alone while the person keeps one, and
/// opens the calendar menu.
struct CalendarActions: View {
  @Environment(ShownCalendars.self) private var calendars
  @Environment(Settings.self) private var settings
  let period: ShiftPeriod
  let onPicture: () -> Void
  let onAddToCalendar: () -> Void
  @State private var adding = false
  @State private var setting = false

  var body: some View {
    HStack(spacing: 0) {
      Menu {
        Button("画像で保存", systemImage: "photo", action: onPicture)
        Button("端末カレンダーに追加", systemImage: "calendar.badge.plus", action: onAddToCalendar)
      } label: {
        Label(
          period.byPeriod ? "この期間のシフトを保存" : "この月のシフトを保存",
          systemImage: "square.and.arrow.down")
          .labelStyle(.iconOnly)
          .padding(.horizontal, 10)
          .frame(minWidth: Metrics.touch, minHeight: Metrics.touch)
          .contentShape(.rect)
      }
      Menu {
        menu
      } label: {
        label
          .padding(.horizontal, 10)
          .frame(minWidth: Metrics.touch, minHeight: Metrics.touch)
          .contentShape(.rect)
      }
    }
    .padding(.horizontal, 4)
    .glassEffect(.regular.interactive(), in: .capsule)
    .sheet(isPresented: $adding) {
      CalendarAddSheet()
    }
    .sheet(isPresented: $setting) {
      NavigationStack {
        CalendarSettingsPage()
      }
    }
  }

  /// 〔📅 推し活 ▾〕, the name cut short past its room and whole in the menu.
  @ViewBuilder private var label: some View {
    if calendars.all.count > 1 {
      HStack(spacing: 4) {
        Image(systemName: "calendar")
        Text(calendars.shown?.name ?? "")
          .lineLimit(1)
          .truncationMode(.tail)
          .frame(maxWidth: 120)
          .fixedSize(horizontal: false, vertical: true)
        Image(systemName: "chevron.down")
          .font(.footnote.weight(.semibold))
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("カレンダー、\(calendars.shown?.name ?? "")")
    } else {
      Label("カレンダー", systemImage: "calendar")
        .labelStyle(.iconOnly)
    }
  }

  /// It only picks: the calendars to show, then the shown one's settings
  /// and adding one.
  @ViewBuilder private var menu: some View {
    Section("表示するカレンダー") {
      Picker(
        "表示するカレンダー",
        selection: Binding(
          get: { calendars.id },
          set: { settings.device.shownCalendar = $0 })
      ) {
        ForEach(calendars.all) { calendar in
          Text(calendar.name).tag(calendar.id)
        }
      }
      .pickerStyle(.inline)
    }
    Section {
      Button("カレンダーの設定", systemImage: "gearshape") { setting = true }
      if calendars.all.count < SyncLimits.calendars {
        Button("カレンダーを追加", systemImage: "plus") { adding = true }
      }
    }
  }
}

/// カレンダーを追加: a name and what it holds, シフト or 予定. A calendar of
/// plans starts with a ready-made set picked here; one of shifts, made
/// with no patterns, then asks for them as はじめの設定 does, from the same
/// questions. Made last in the order, and shown at once.
struct CalendarAddSheet: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.dismiss) private var dismiss
  @Environment(\.write) private var write
  @Environment(Settings.self) private var settings
  @State private var name = ""
  @State private var ofShifts = true
  @State private var plans = ReadyPatterns.planSets[0]
  /// The calendar of shifts made, whose questions follow.
  @State private var made: CalendarID?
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
          .disabled(made != nil)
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
          .disabled(!fitsCalendarName(trimmed))
        }
      }
      .navigationDestination(for: OnboardingStep.self) { step in
        JobQuestions(path: $path, step: step, calendar: made, asksPeriod: false) {
          dismiss()
        }
        .readableWidth()
      }
    }
  }

  /// Made once, then shown; a calendar of shifts goes on to its questions,
  /// coming back to them if the person goes back to the name.
  private func add(named name: String) {
    if made == nil {
      var id: CalendarID?
      let kept = write { db in
        id = try OwnValues.makeCalendar(
          named: name, plans: ofShifts ? nil : plans, now: nowMs(), in: db)
      }
      guard kept, let id else { return }
      settings.device.shownCalendar = id
      guard ofShifts else {
        dismiss()
        return
      }
      made = id
    } else if let made {
      write { try OwnValues.renameCalendar(made, to: name, now: nowMs(), in: $0) }
    }
    path = [.kind]
  }
}

/// カレンダーの設定, for the calendar shown: its name, 入れていない日 for a
/// calendar of shifts, its switches, the calendars' order while there are
/// two or more, and deleting it, not offered for the account's last.
struct CalendarSettingsPage: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.write) private var write
  @Environment(Settings.self) private var settings
  @Environment(ShownCalendars.self) private var calendars
  @State private var name = ""
  @State private var deleting = false

  var body: some View {
    let shown = calendars.shown
    List {
      if let shown {
        Section {
          LabeledContent("名前") {
            LimitedTextField(
              placeholder: shown.ofShifts ? "シフト" : "予定", text: $name,
              limit: TextLimits.calendarName, onEndEditing: rename)
          }
        }
        .settingsRows()
        // A calendar of shifts' alone: a calendar of plans' 何もない is
        // chosen as it is made (spec/calendar.md, Days left blank).
        if shown.ofShifts {
          Section {
            Picker(
              "入れていない日",
              selection: Binding(get: { shown.blanks }, set: { set($0, of: shown.id) })
            ) {
              Text("未入力として扱う").tag(Blank.unentered)
              Text("休みとして扱う").tag(Blank.off)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .settingsOnPage()
          } header: {
            Text("入れていない日")
          } footer: {
            Text("休みとして扱うと、最初に入れた日から最後に入れた日までの空いた日を休みとして数え、入力を終えたときに「お休みですか？」と聞きません。")
          }
          .settingsRows()
        }
        Section {
          Toggle(
            "リマインド",
            isOn: Binding(
              get: { shown.reminds },
              set: { on in write { try OwnValues.setReminds(on, of: shown.id, now: nowMs(), in: $0) } }))
          Toggle(
            "端末カレンダーに追加",
            isOn: Binding(
              get: { shown.addsToDeviceCalendar },
              set: { on in
                write {
                  try OwnValues.setAddsToDeviceCalendar(on, of: shown.id, now: nowMs(), in: $0)
                }
              }))
        } footer: {
          Text("リマインドはこのカレンダーの日も知らせます。端末カレンダーに追加は、自動で反映がオンのとき、このカレンダーの日も入れます。")
        }
        .settingsRows()
        if calendars.all.count > 1 {
          Section {
            PageLink {
              CalendarOrderPage()
            } label: {
              Text("並べ替え")
            }
          }
          .settingsRows()
          Section {
            Button("カレンダーを消す", role: .destructive) { deleting = true }
          }
          .settingsRows()
        }
      }
    }
    .settingsList()
    .navigationTitle("カレンダーの設定")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .cancellationAction) {
        Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
      }
    }
    .onChange(of: shown?.id, initial: true) {
      name = shown?.ownName ?? ""
    }
    .alert("「\(shown?.name ?? "")」を消しますか？", isPresented: $deleting) {
      Button("消す", role: .destructive) { delete() }
      Button("キャンセル", role: .cancel) {}
    } message: {
      Text("入れた予定とシフトもすべて消えます。もとに戻せません。")
    }
  }

  private func rename() {
    guard let shown = calendars.shown else { return }
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard trimmed != shown.ownName else { return }
    if !write({ try OwnValues.renameCalendar(shown.id, to: trimmed, now: nowMs(), in: $0) }) {
      name = shown.ownName
    }
  }

  /// The calendar's value, sent whole; nothing on the days changes.
  private func set(_ blank: Blank, of id: CalendarID) {
    write { try OwnValues.setBlanks(blank, of: id, now: nowMs(), in: $0) }
  }

  /// Gone from every device with what it held; the first of the order is
  /// shown in its place.
  private func delete() {
    guard let shown = calendars.shown else { return }
    if write({ try OwnValues.deleteCalendar(shown.id, now: nowMs(), in: $0) }) {
      settings.device.shownCalendar = nil
      dismiss()
    }
  }
}

/// 並べ替え: the calendars in their order, moved by their handles.
private struct CalendarOrderPage: View {
  @Environment(\.write) private var write
  @Environment(ShownCalendars.self) private var calendars

  var body: some View {
    List {
      ForEach(calendars.all) { calendar in
        Text(calendar.name)
      }
      .onMove { from, to in
        var ids = calendars.all.map(\.id)
        ids.move(fromOffsets: from, toOffset: to)
        write { try OwnValues.orderCalendars(ids, now: nowMs(), in: $0) }
      }
      .settingsRows()
    }
    .settingsList()
    .environment(\.editMode, .constant(.active))
    .navigationTitle("並べ替え")
    .navigationBarTitleDisplayMode(.inline)
  }
}
