import PochicalDesign
import PochicalKit
import SwiftUI

// The person's calendars on the calendar's page (spec/calendar.md,
// Calendars): the heading's trailing group, its calendar menu, and what
// that opens, カレンダーを追加 and カレンダー, the calendars' page, with each
// calendar's カレンダーの設定 over it; 設定 › カレンダー opens the same page.

private func nowMs() -> Int64 {
  Int64(Date.now.timeIntervalSince1970 * 1000)
}

/// The heading's trailing group, one piece of glass as a bar's group of
/// buttons: the save menu (/design's), and the calendar button, which says
/// the calendar shown, its icon alone while the person keeps one, and
/// opens the calendar menu; not there while entering.
struct CalendarActions: View {
  @Environment(ShownCalendars.self) private var calendars
  @Environment(Settings.self) private var settings
  let period: ShiftPeriod
  /// The calendar button is offered: not while entering, whose days are
  /// of the calendar it began on.
  let choosesCalendar: Bool
  let onPicture: () -> Void
  let onAddToCalendar: () -> Void
  /// カレンダーを追加 and カレンダーを編集….
  let onAddCalendar: () -> Void
  let onEditCalendars: () -> Void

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
      if choosesCalendar {
        Menu {
          menu
        } label: {
          label
            .padding(.horizontal, 10)
            .frame(minWidth: Metrics.touch, minHeight: Metrics.touch)
            .contentShape(.rect)
        }
      }
    }
    .padding(.horizontal, 4)
    .glassEffect(.regular.interactive(), in: .capsule)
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

  /// The calendars to pick the one shown from, once there are two, then
  /// adding one and the calendars' page.
  @ViewBuilder private var menu: some View {
    if calendars.all.count > 1 {
      // Checked items rather than a Picker: the system leaves out an inline
      // Picker's title in a menu, and that of a section around it.
      Section("表示するカレンダー") {
        ForEach(calendars.all) { calendar in
          Toggle(
            calendar.name,
            isOn: Binding(
              get: { calendar.id == calendars.id },
              set: { _ in settings.device.shownCalendar = calendar.id }))
        }
      }
      // The menu's own, not the app's switch, which a menu cannot hold.
      .toggleStyle(.automatic)
    }
    Section {
      if calendars.all.count < SyncLimits.calendars {
        Button("カレンダーを追加", systemImage: "plus", action: onAddCalendar)
      }
      Button("カレンダーを編集…", systemImage: "pencil", action: onEditCalendars)
    }
  }
}

/// カレンダー from the calendar menu: the page in a stack of its own.
struct CalendarsSheet: View {
  @Environment(\.dismiss) private var dismiss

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
  }
}

/// カレンダー, the calendars' page (/design's CalendarsPage): every calendar
/// in their order, each opening its カレンダーの設定, sorted by their handles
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
    let all = calendars.all
    let sorting = editMode.isEditing
    List {
      Section {
        ForEach(all) { calendar in
          if sorting {
            name(of: calendar)
          } else if onNavigator {
            PageLink { CalendarSettingsPage(id: calendar.id) } label: { name(of: calendar) }
          } else {
            NavigationLink { CalendarSettingsPage(id: calendar.id) } label: { name(of: calendar) }
          }
        }
        .onMove { from, to in
          var ids = all.map(\.id)
          ids.move(fromOffsets: from, toOffset: to)
          write { try OwnValues.orderCalendars(ids, now: nowMs(), in: $0) }
        }
      } footer: {
        if all.count > 1, all.contains(where: \.ofShifts) {
          Text("いちばん上のシフトのカレンダーを、Siri やショートカットが使います")
        }
      }
      .settingsRows()
      Section {
        if !sorting, all.count < SyncLimits.calendars {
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
      if all.count > 1 || sorting {
        ToolbarItem(placement: .primaryAction) {
          SortButton(editMode: $editMode)
        }
      }
    }
    .sheet(isPresented: $adding) {
      CalendarAddSheet()
    }
  }

  private func name(of calendar: KeptCalendar) -> some View {
    Text(calendar.name).lineLimit(1)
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

  /// The calendar made is shown at once.
  private func show(_ id: CalendarID) {
    settings.device.shownCalendar = id
    dismiss()
  }
}

/// カレンダーの設定, over カレンダー: bound to its calendar as it opens, so
/// nothing of a calendar is read for a row not opened.
private struct CalendarSettingsPage: View {
  let id: CalendarID

  var body: some View {
    CalendarBound(BoundCalendar(id)) { CalendarSettings(bound: $0) }
  }
}

/// A calendar's settings, titled with its name: the name, シフトの期間 and
/// 入れていない日 for a calendar of shifts, its switches, and deleting it, not
/// offered for the account's last.
private struct CalendarSettings: View {
  @Environment(\.write) private var write
  @Environment(Settings.self) private var settings
  @Environment(ShownCalendars.self) private var calendars
  /// The calendar the page opened on, which it goes with, back to カレンダー,
  /// once it is gone.
  let bound: BoundCalendar
  @State private var name = ""
  @State private var deleting = false

  /// The calendar the page edits, while it is kept.
  private var calendar: KeptCalendar? { bound.kept }

  var body: some View {
    List {
      if let calendar {
        Section {
          LabeledContent("名前") {
            LimitedTextField(
              placeholder: calendar.ofShifts ? "シフト" : "予定", text: $name,
              limit: TextLimits.calendarName, onEndEditing: rename)
          }
        }
        .settingsRows()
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
          Section {
            Picker(
              "入れていない日",
              selection: Binding(get: { calendar.blanks }, set: { set($0, of: calendar.id) })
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
        if calendars.all.count > 1 {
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

  /// Gone from every device with what it held; the first of the order is
  /// shown in its place while it was the one shown, and the page goes as
  /// it is gone.
  private func delete() {
    let id = bound.id
    guard write({ try OwnValues.deleteCalendar(id, now: nowMs(), in: $0) }) else { return }
    if settings.device.shownCalendar == id {
      settings.device.shownCalendar = nil
    }
  }
}
