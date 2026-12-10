import PochicalDesign
import PochicalKit
import SwiftUI

/// A day opened from the month: its shift, its own hours, the people on
/// it and a memo (spec/calendar.md, A day's detail): in the day's sheet on
/// a phone, or in the pane beside the month on a wide screen, which has no
/// × (spec/calendar.md, On a wide screen).
struct DayDetail: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.dismiss) private var dismiss
  /// The detail is on screen: its navigation is, whatever list is pushed
  /// over the day (DayNavigation).
  @Environment(\.dayDetailPresent) private var present
  let day: Day
  let entry: DayEntry?
  /// The day's memo, its own whether it has a shift or not.
  let note: String?
  let patterns: [Pattern]
  /// Nil in a calendar of someone else's, whose people are its owner's
  /// alone.
  let coworkers: [Coworker]?
  let onChange: (DayEntry?) -> Void
  /// "" clears the memo; true when kept.
  let onNoteChange: (String) -> Bool
  let onAddCoworker: (String) -> Bool
  /// Opens the day before (-1) or after (1).
  let onStep: (Int) -> Void
  /// Whether its bar holds ×: a sheet's does; the pane beside the month,
  /// always there, has none.
  var closes = true
  /// While ポチポチ入力 enters the day, in the pane beside the month: the
  /// shift is the tray's to change, so シフト shows it without opening
  /// its list, and この日のシフトを消す is the tray's 消す.
  var entering = false
  /// Where it says what it is in the middle of, and takes it from as it
  /// comes in place of the detail of the same day moved.
  let handover: DayDetailHandover
  /// The lists pushed over the day, in the navigation around it
  /// (DayNavigation), which outlives the day.
  @Binding var lists: [DayList]
  /// The memo as it is written, kept when the field is left, the detail
  /// closes or the app goes to the background (spec/calendar.md, Text
  /// fields).
  @State private var draft = ""
  @State private var caret: TextSelection?
  /// The caret of the detail this one took the place of, put back once
  /// the memo has the focus.
  @State private var movedCaret: TextSelection?
  /// The memo was being written in the detail this one took the place of:
  /// it takes the focus as its row is laid out.
  @State private var movedWriting = false
  /// On screen: a detail kept while its calendar is not shown says
  /// nothing, as the memo it follows changes in the one that is.
  @State private var shown = false
  /// The memo's row, scrolled to.
  private static var memoRow: String { "memo" }
  @FocusState private var writingNote: Bool
  @State private var clearing = false
  @State private var addingCoworker = false
  @State private var newCoworker = ""
  /// 人を追加 past coworkersMax.
  @State private var coworkersAreFull = false

  /// The sheet's own bar, as the app's other sheets have: the date, ×,
  /// and ‹ › to the day before and after; シフト and 一緒に働く人 push
  /// their lists within it.
  var body: some View {
    Group {
      ScrollViewReader { rows in
        form
          // A memo moved here while written is scrolled to, for its row
          // to be laid out and take the focus.
          .onChange(of: movedWriting, initial: true) {
            if movedWriting { rows.scrollTo(Self.memoRow) }
          }
      }
      .navigationDestination(for: DayList.self) { list in
        switch list {
        case .shift: shiftChoices
        case .people: peopleChecklist
        }
      }
      .navigationTitle(day.fullText)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        if closes {
          ToolbarItem(placement: .cancellationAction) {
            Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
          }
        }
        // The day before and after, a week's end no stop.
        ToolbarItemGroup(placement: .primaryAction) {
          Button("前の日", systemImage: "chevron.left") { onStep(-1) }
          Button("次の日", systemImage: "chevron.right") { onStep(1) }
        }
      }
    }
    // As the detail comes and goes, not as a list is pushed over the day
    // and gone back from, which the day's own appearing would follow (and
    // `initial` with it, run again as the day shows again under the list).
    .onChange(of: present, initial: true) { _, present in
      if present, !shown {
        comeIn()
      } else if !present, shown {
        shown = false
        keepNote()
      }
    }
    .onChange(of: draft) { tellHandover() }
    .onChange(of: caret) { tellHandover() }
    .onChange(of: writingNote) { _, writing in
      if writing, let moved = movedCaret {
        caret = moved
        movedCaret = nil
      }
      tellHandover()
    }
    .onChange(of: lists) { tellHandover() }
    // The memo changed elsewhere, from another device or as the day's data
    // comes, shows while it is not being written, so the pane, open as long
    // as the calendar is, never keeps an older one to write back.
    .onChange(of: note) {
      if !writingNote { draft = note ?? "" }
    }
    // A day that no longer takes people, its shift gone or off, has no
    // list of them to stay open on.
    .onChange(of: takesPeople) {
      if !takesPeople { lists.removeAll { $0 == .people } }
    }
    // Entering starting on the day shown makes its shift the tray's: シフト's
    // list open on it goes, as its row no longer opens it.
    .onChange(of: entering) {
      if entering { lists.removeAll { $0 == .shift } }
    }
    // Moved, it is kept as its screen closes (above), and again once the
    // field is left in the detail that took its place; and as the day
    // goes for another's, or under a list pushed over it.
    .onDisappear { keepNote() }
    .onChange(of: scenePhase) { _, phase in
      if phase != .active {
        keepNote()
      }
    }
  }

  private var form: some View {
    Form {
      // Rows on a quiet ground on the page's own, as /design's lists.
      Section {
        shiftRow
        if let entry, let pattern, let time = pattern.time {
          timeRow(entry, time)
          if entry.start != nil || entry.end != nil {
            Button("標準（\(hours(time.start, time.end))）に戻す") {
              var reset = entry
              reset.start = nil
              reset.end = nil
              onChange(reset)
            }
          }
        }
        if takesPeople, let entry {
          peopleRows(entry)
        }
      }
      .listRowBackground(colors.fillQuaternary)
      Section {
        memoField
          .id(Self.memoRow)
          .onAppear { takeMovedFocus() }
          // The sheet going takes the focus with it as it ends.
          .onChange(of: handover.sheetGoing) { takeMovedFocus() }
      }
      .listRowBackground(colors.fillQuaternary)
      if let entry, !entering {
        Section {
          Button("この日のシフトを消す", role: .destructive) {
            if lost(entry).isEmpty {
              onChange(nil)
            } else {
              clearing = true
            }
          }
          .frame(maxWidth: .infinity)
          .confirmationDialog(
            "この日のシフトを消しますか？", isPresented: $clearing, titleVisibility: .visible
          ) {
            Button("消す", role: .destructive) { onChange(nil) }
          } message: {
            Text("\(lost(entry).joined(separator: "、"))も消えます。")
          }
        }
        .listRowBackground(colors.fillQuaternary)
      }
    }
    .listSectionSpacing(.compact)
    .scrollContentBackground(.hidden)
    .background(colors.backgroundBase)
    .tint(colors.accentDefault)
  }

  /// Someone works alongside on any shift but a day off.
  private var takesPeople: Bool {
    coworkers != nil && entry != nil && pattern.map { !$0.countsAsOff } ?? false
  }

  private var pattern: Pattern? {
    entry.flatMap { entry in patterns.first { $0.id == entry.shift } }
  }

  /// The shift, picked from the person's patterns in a list of its own,
  /// as iOS picks one of many (a ringtone, an event's calendar): a menu
  /// runs long past a few, and the list shows each one's hours too.
  /// Picking another keeps the day's memo and people, as entering does.
  private var shiftRow: some View {
    Group {
      if entering {
        shiftLabel
      } else {
        NavigationLink(value: DayList.shift) { shiftLabel }
      }
    }
    // The line under it from where its words start, not the mark's.
    .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
  }

  private var shiftLabel: some View {
    LabeledContent("シフト") {
      if let pattern {
        Label {
          Text(pattern.name).lineLimit(1)
        } icon: {
          ShiftMark(pattern: pattern, size: 16)
        }
      } else {
        Text("なし")
      }
    }
  }

  /// シフト's list, pushed from its row.
  private var shiftChoices: some View {
    // Patterns no longer used are not offered, though a day may show one.
    ShiftChoices(patterns: patterns.inUse, picked: entry?.shift) { shift in
      if shift != entry?.shift {
        onChange(DayEntry(shift: shift, people: entry?.people))
      }
    }
  }

  /// The day's own hours, a change from the pattern's said in words: 早出
  /// and 残業, else 変更済み.
  private func timeRow(_ entry: DayEntry, _ time: ShiftTime) -> some View {
    let change = timeChange(start: entry.start, end: entry.end, standard: time)
    let moves = [change?.early == true ? "早出" : nil, change?.late == true ? "残業" : nil]
      .compactMap(\.self).joined(separator: "・")
    return HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text("時間")
        if change != nil {
          Text(moves.isEmpty ? "変更済み" : moves)
            .font(.caption)
            .foregroundStyle(colors.textTertiary)
        }
      }
      Spacer()
      clock("開始時刻", entry.start ?? time.start) { setTime(entry, start: $0, standard: time) }
      Text("–").foregroundStyle(colors.textTertiary)
      clock("終了時刻", entry.end ?? time.end) { setTime(entry, end: $0, standard: time) }
    }
  }

  private func clock(_ label: String, _ time: String, set: @escaping (String) -> Void) -> some View {
    DatePicker(
      label, selection: Binding(get: { Self.date(time) }, set: { set(Self.time($0)) }),
      displayedComponents: .hourAndMinute
    )
    .labelsHidden()
  }

  /// A time kept only where it differs from the pattern's standard one.
  private func setTime(_ entry: DayEntry, start: String? = nil, end: String? = nil, standard: ShiftTime) {
    var changed = entry
    if let start {
      changed.start = start == standard.start ? nil : start
    }
    if let end {
      changed.end = end == standard.end ? nil : end
    }
    onChange(changed)
  }

  /// 一緒に働く人 in a row, those on the day by name; a tap opens the list
  /// to check them in, as the Clock app's 繰り返し picks days (Android
  /// keeps /design's filter chips; spec/calendar.md, A day's detail).
  private func peopleRows(_ entry: DayEntry) -> some View {
    NavigationLink(value: DayList.people) {
      LabeledContent("一緒に働く人") {
        Text(names(entry.people ?? []))
          .lineLimit(1)
      }
    }
  }

  /// The coworkers to check in on the day, pushed from its row.
  @ViewBuilder private var peopleChecklist: some View {
    if let entry, let coworkers {
      PeopleChecklist(
        // Only those still listed, as `toggle` writes them.
        coworkers: coworkers,
        picked: (entry.people ?? []).filter { id in coworkers.contains { $0.id == id } },
        onToggle: { coworker in toggle(coworker, in: entry) },
        onAdd: {
          if coworkers.count >= coworkersMax {
            coworkersAreFull = true
          } else {
            addingCoworker = true
          }
        })
      .alert("一緒に働く人を追加", isPresented: $addingCoworker) {
        TextField("名前", text: $newCoworker)
        Button("追加") {
          let name = String(newCoworker.trimmingCharacters(in: .whitespacesAndNewlines)
            .prefix(TextLimits.personName))
          // A name not kept stays for 追加 to be tried again.
          if !fitsCoworkerName(name) || onAddCoworker(name) {
            newCoworker = ""
          }
        }
        Button("キャンセル", role: .cancel) { newCoworker = "" }
      }
      .alert(coworkersFull, isPresented: $coworkersAreFull) {
        Button("OK", role: .cancel) {}
      }
    }
  }

  /// Puts someone on the day, or takes them off it.
  private func toggle(_ coworker: Coworker, in entry: DayEntry) {
    // Someone deleted from 一緒に働く人 goes as the day's people are
    // written (spec/sync-protocol.md, Coworkers).
    var people = (entry.people ?? []).filter { coworkerNames[$0] != nil }
    if people.contains(coworker.id) {
      people.removeAll { $0 == coworker.id }
    } else {
      people.append(coworker.id)
    }
    var changed = entry
    changed.people = people
    onChange(changed)
  }

  /// Those still listed, by id.
  private var coworkerNames: [String: String] {
    Dictionary(
      (coworkers ?? []).map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
  }

  private func names(_ ids: [String]) -> String {
    let names = ids.compactMap { coworkerNames[$0] }
    return names.isEmpty ? "なし" : names.joined(separator: "、")
  }

  /// What would go with the shift; the memo stays, as it is the day's. A
  /// day with nothing more is cleared at once, as one tap brings it back;
  /// with more it is asked first.
  private func lost(_ entry: DayEntry) -> [String] {
    [
      entry.start != nil || entry.end != nil ? "時間の変更" : nil,
      (entry.people ?? []).contains { coworkerNames[$0] != nil } ? "一緒に働く人" : nil,
    ].compactMap(\.self)
  }

  /// The memo moved here while written takes the focus, once its row is
  /// laid out and no sheet it moved from is still going.
  private func takeMovedFocus() {
    guard movedWriting, !handover.sheetGoing else { return }
    movedWriting = false
    writingNote = true
  }

  /// Says what it is in the middle of, for the detail that takes its place
  /// as it moves; nothing from the sheet or the pane the width has left,
  /// as it is going.
  private func tellHandover() {
    guard shown, handover.inPane == !closes else { return }
    handover.day = day
    handover.memo = draft
    // A memo taken from the detail before, its focus yet to come, is being
    // written all the same.
    handover.caret = movedCaret ?? caret
    handover.writing = writingNote || movedWriting
    handover.lists = lists
  }

  /// The detail come on screen: moved, or shown again, it goes on with the
  /// memo, its caret and the list open as they were; it says nothing until
  /// it has, as the focus comes after.
  private func comeIn() {
    shown = true
    if handover.day == day {
      // A memo not being written was kept as it was left: the day's own,
      // which may have changed since, is shown.
      draft = handover.writing ? handover.memo : note ?? ""
      lists = handover.lists
      // The field puts its caret at its start as it takes the focus: the
      // caret moved goes back once it has.
      movedCaret = handover.writing ? handover.caret : nil
      movedWriting = handover.writing
    } else {
      draft = note ?? ""
      // Another day's lists go with it.
      lists = []
      tellHandover()
    }
  }

  /// "" clears the memo; an entry without one keeps the day's.
  private func keepNote() {
    if draft != (note ?? "") {
      _ = onNoteChange(draft)
    }
  }

  /// The memo, on any day, with a button that clears it at once while it
  /// holds words, as a one-line field's does.
  private var memoField: some View {
    // Beside the first line, one line or many.
    HStack(alignment: .firstTextBaseline) {
      TextField("メモ", text: $draft, selection: $caret, axis: .vertical)
        .focused($writingNote)
        .onChange(of: draft) { _, text in
          if text.count > TextLimits.dayNote {
            draft = String(text.prefix(TextLimits.dayNote))
          }
        }
        .onChange(of: writingNote) { _, writing in
          if !writing {
            keepNote()
          }
        }
      if !draft.isEmpty {
        Button("メモを消す", systemImage: "xmark.circle.fill") {
          if onNoteChange("") { draft = "" }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .foregroundStyle(colors.textTertiary)
      }
    }
  }

  private func hours(_ start: String, _ end: String) -> String {
    hoursText(start, end)
  }

  // "HH:MM" and the date pickers' dates, on any one day.
  private static func date(_ time: String) -> Date {
    let parts = time.split(separator: ":").compactMap { Int($0) }
    return Calendar.current.date(
      bySettingHour: parts.first ?? 0, minute: parts.dropFirst().first ?? 0, second: 0, of: .now)
      ?? .now
  }

  private static func time(_ date: Date) -> String {
    let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
    return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
  }
}

/// A list a day's detail pushes over the day.
enum DayList: Hashable {
  case shift, people
}

/// What a day's detail is in the middle of, said by the detail shown, for
/// the one that takes its place when the width changes, the detail moving
/// between a phone's sheet and a wide screen's pane (spec/calendar.md, On
/// a wide screen): the memo being written with its caret, and the list
/// open.
@MainActor @Observable final class DayDetailHandover {
  var day: Day?
  var memo = ""
  var caret: TextSelection?
  var writing = false
  var lists: [DayList] = []
  /// Whether the detail shown is the wide screen's pane rather than the
  /// phone's sheet: set by the root as the width changes, before either
  /// goes, so only the one coming is heard from.
  var inPane: Bool?
  /// The phone's sheet is going as the screen widens: the system takes the
  /// focus away as it ends, so the memo moved to the pane takes it after.
  var sheetGoing = false
}

/// 一緒に働く人 to check in on a day: a check by each one on it and 人を追加
/// at the foot, pushed in the day's sheet and left by going back.
private struct PeopleChecklist: View {
  @Environment(\.themeColors) private var colors
  let coworkers: [Coworker]
  let picked: [String]
  let onToggle: (Coworker) -> Void
  let onAdd: () -> Void

  var body: some View {
    List {
      if !coworkers.isEmpty {
        Section {
          ForEach(coworkers) { coworker in
            let isPicked = picked.contains(coworker.id)
            // A day with all the people it takes takes no one more
            // (spec/vectors/fits.json, dayField).
            let takes = isPicked || fitsDayPeople(picked + [coworker.id])
            Button {
              onToggle(coworker)
            } label: {
              HStack {
                Text(coworker.name).foregroundStyle(takes ? colors.textPrimary : colors.textTertiary)
                Spacer()
                Image(systemName: "checkmark")
                  .foregroundStyle(colors.accentDefault)
                  .opacity(isPicked ? 1 : 0)
              }
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(!takes)
            .accessibilityAddTraits(isPicked ? .isSelected : [])
          }
        }
        .settingsRows()
      }
      Section {
        Button(action: onAdd) {
          Label("人を追加…", systemImage: "plus")
            .foregroundStyle(colors.accentDefault)
        }
      } footer: {
        Text("同じシフトに入る人などを、この日にメモできます。名前や並び順は、設定の「一緒に働く人」で直せます。")
      }
      .settingsRows()
    }
    .settingsList()
    .navigationTitle("一緒に働く人")
    .navigationBarTitleDisplayMode(.inline)
  }
}

/// The day's shift picked from the person's patterns, in their order as
/// 設定's シフトパターン lists them, each with its hours, the day's with a
/// check. Picking one goes back to the day. Past a page of ポチポチ入力's
/// keys, a search narrows them by name.
private struct ShiftChoices: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.dismiss) private var dismiss
  let patterns: [Pattern]
  let picked: PatternID?
  let onPick: (PatternID) -> Void
  @State private var query = ""

  var body: some View {
    let searching = patterns.count > patternsPerPage
    let words = query.trimmingCharacters(in: .whitespaces)
    let shown = words.isEmpty ? patterns : patterns.filter { $0.name.localizedStandardContains(words) }
    List {
      Section {
        ForEach(shown) { pattern in
          let isPicked = pattern.id == picked
          Button {
            onPick(pattern.id)
            dismiss()
          } label: {
            HStack(spacing: 12) {
              LabeledContent {
                Text(patternTimeText(pattern.time))
              } label: {
                Label {
                  Text(pattern.name).lineLimit(1).foregroundStyle(colors.textPrimary)
                } icon: {
                  ShiftMark(pattern: pattern, size: 20)
                }
              }
              Image(systemName: "checkmark")
                .fontWeight(.semibold)
                .foregroundStyle(colors.accentDefault)
                .opacity(isPicked ? 1 : 0)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(isPicked ? .isSelected : [])
        }
      }
      .settingsRows()
    }
    .settingsList()
    .navigationTitle("シフト")
    .navigationBarTitleDisplayMode(.inline)
    .modifier(Searching(on: searching, query: $query))
  }
}

/// A search over a list, only when it is long enough to want one.
private struct Searching: ViewModifier {
  let on: Bool
  @Binding var query: String

  func body(content: Content) -> some View {
    if on {
      content.searchable(text: $query, prompt: "シフトを探す")
    } else {
      content
    }
  }
}

/// Hours as the day and the group's screens write them: 9:00 – 18:00, an
/// end past midnight as 翌9:30.
func hoursText(_ start: String, _ end: String) -> String {
  let trim = { (time: String) in time.hasPrefix("0") ? String(time.dropFirst()) : time }
  return "\(trim(start)) – \(end <= start ? "翌" : "")\(trim(end))"
}

/// The day's navigation, which its bar and the lists pushed over it are
/// in, kept as one day gives way to the next: put in anew with each day,
/// a navigation in the inspector has SwiftUI keep a toolbar's row over the
/// whole window, the month and the pane coming down by it (#1260).
struct DayNavigation<Content: View>: View {
  @State private var lists: [DayList] = []
  /// On screen: said to the day's detail, whose own appearing follows the
  /// lists pushed over it too.
  @State private var present = false
  @ViewBuilder let content: (Binding<[DayList]>) -> Content

  var body: some View {
    NavigationStack(path: $lists) {
      content($lists).environment(\.dayDetailPresent, present)
    }
    .onAppear { present = true }
    .onDisappear { present = false }
  }
}

extension EnvironmentValues {
  /// A day's detail is on screen (DayNavigation).
  @Entry var dayDetailPresent = false
}
