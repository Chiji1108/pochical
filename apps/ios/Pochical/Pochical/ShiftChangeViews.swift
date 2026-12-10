import PochicalDesign
import PochicalKit
import SQLiteData
import SwiftUI

// A member's shifts changed, said in 全体チャット as their line
// (spec/chat.md, Shifts changed; /design's ShiftChangeCard and
// ShiftChangeList): the card the line is drawn as, the days it names shown
// in the shift table, and シフトの変更, the chat's lines of it alone.

/// A line of shifts changed in a line of words (a quote, the pin bar, the
/// chat list): 🗓️ and what was done.
func shiftsSummary(_ change: ShiftChange, me: String?, nameOf: (String) -> String) -> String {
  "🗓️ \(ShiftChangeWords(change, me: me, nameOf: nameOf).what)"
}

/// A member's shifts as they changed in one go (/design's
/// ShiftChangeCard), on the card shared days are on: what they did, then a
/// row a day changed, its date, its shift before in the tertiary color, →,
/// and its shift after with its mark; ほか{n}日 under them, or {n}日分 for
/// days only filled, left to シフト表で見る under it.
struct ShiftChangeCard: View {
  @Environment(\.english) private var english
  @Environment(\.themeColors) private var colors
  @Environment(Settings.self) private var settings
  @Environment(\.meID) private var meID
  let change: ShiftChange
  let nameOf: (String) -> String
  /// How its small type grows with the reader's text size, as far as
  /// shared days' card's (chatRules.cardsMostScale).
  @ScaledMetric(relativeTo: .caption2) private var scaled: CGFloat = 1
  private var k: CGFloat { min(scaled, CGFloat(Chat.cardsMostScale)) }

  var body: some View {
    let parts = ShiftChangeParts(change.days)
    VStack(alignment: .leading, spacing: 8) {
      Text(ShiftChangeWords(change, me: meID, nameOf: nameOf).what)
        .font(.caption.weight(.semibold))
        .foregroundStyle(colors.textPrimary)
      ForEach(parts.named, id: \.day) { change in
        row(change)
      }
      if parts.rest > 0 {
        Text(parts.named.isEmpty ? "\(parts.rest)日分" : "ほか\(parts.rest)日")
          .font(.caption2)
          .foregroundStyle(colors.textTertiary)
      }
    }
    .padding(12)
    // As wide as one shared day's card, so the cards stacked in a chat
    // line up.
    .frame(minWidth: 184 * k, alignment: .leading)
    .background(colors.backgroundCard, in: RoundedRectangle(cornerRadius: Radius.lg))
    .overlay(
      RoundedRectangle(cornerRadius: Radius.lg).strokeBorder(colors.borderDefault, lineWidth: 1))
  }

  private func row(_ change: ShiftChangeDay) -> some View {
    HStack(spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 2) {
        Text(change.day.slashText).font(.system(size: 11 * k, weight: .semibold))
        Text(change.day.weekdayName(english: english)).font(.system(size: 9 * k))
      }
      .foregroundStyle(dateTone(change.day, week: settings.device.week, colors: colors))
      .lineLimit(1)
      .fixedSize()
      .frame(width: 64 * k, alignment: .leading)
      HStack(spacing: 4) {
        Text("\(change.before?.name ?? "未入力") →")
          .foregroundStyle(colors.textTertiary)
        if let after = change.after {
          ShiftMark(pattern: after.pattern, size: 15 * k)
        }
        Text(change.after?.name ?? "未入力")
          .foregroundStyle(colors.textPrimary)
      }
      .font(.system(size: 13 * k))
      .lineLimit(1)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      "\(change.day.fullText)、\(change.before?.name ?? "未入力")から\(change.after?.name ?? "未入力")")
  }
}

/// The days a line of shifts changed names, shown in the shift table: the
/// row of the calendar they are of in 1人ずつ, the first day's month, each
/// day dotted in the accent until the table is left.
struct ChangedDays: Hashable {
  let row: MemberRow.ID
  let days: Set<Day>

  /// Its first day, the month the table opens on.
  var first: Day? { days.min() }
}

/// The chat's lines of shifts changed alone (/design's ShiftChangeList),
/// pushed from 全体チャット's ⋯ as 写真 is.
struct ShiftChangesOfChat: Hashable {
  let group: GroupRow
  /// Everyone who has been in the group by id, for the writers' names and
  /// faces.
  let names: [String: String]
  let faces: [String: String]
}

/// シフトの変更 (spec/chat.md, Shifts changed): the lines of shifts
/// changed the device holds of 全体チャット, the latest first, under the day
/// they were written as the chat parts its days; a row each as the chats
/// are listed, opening the chat on its line. Chips over them pick one
/// member's, as 1人ずつ picks whom it shows. The group's pages of them
/// come into the device's lines, the latest as it opens and the page
/// before as the list's end comes into sight (ShiftChangesPaging).
struct ShiftChangesScreen: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.rootNavigator) private var navigator
  @Environment(\.groupSockets) private var groupSockets
  @Environment(\.meID) private var meID
  @Fetch private var held: [ChatLineRow] = []
  /// Whom the user has blocked: their lines are left out, as the chat
  /// folds them and 写真 leaves out their photos.
  @Fetch(BlocksRequest()) private var blocked: Set<String> = []
  let changes: ShiftChangesOfChat
  /// The member picked by a chip; none for すべて.
  @State private var picked: String?
  @State private var paging = ShiftChangesPaging()

  init(changes: ShiftChangesOfChat) {
    self.changes = changes
    _held = Fetch(wrappedValue: [], ShiftChangeLinesRequest(groupID: changes.group.id))
  }

  private var lines: [ChatLineRow] { held.filter { !$0.folds(blocked: blocked) } }

  var body: some View {
    let writers = lines.reduce(into: [String]()) { writers, line in
      if !writers.contains(line.authorID) { writers.append(line.authorID) }
    }
    let shown = lines.filter { picked == nil || $0.authorID == picked }
    Group {
      if lines.isEmpty, paging.atStart {
        ContentUnavailableView("シフトの変更はまだありません", systemImage: "calendar.badge.clock")
      } else {
        List {
          if !lines.isEmpty {
            chips(writers)
              .listRowInsets(EdgeInsets())
              .listRowBackground(Color.clear)
              .listRowSeparator(.hidden)
          }
          ForEach(byDay(shown), id: \.day) { section in
            Section(ChatTime.day(section.day)) {
              ForEach(section.lines) { line in
                row(line)
              }
            }
          }
          if !paging.atStart {
            end
              .frame(maxWidth: .infinity)
              .listRowBackground(Color.clear)
              .listRowSeparator(.hidden)
          }
        }
        .listStyle(.plain)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(colors.backgroundBase)
    .navigationTitle("シフトの変更")
    .navigationBarTitleDisplayMode(.inline)
    .task {
      let pages = await client.shiftPages()
      // A page asked for before it was listened to is asked again.
      paging.dropped()
      ask()
      for await page in pages {
        paging.take(page)
        ask()
      }
    }
    .task {
      for await _ in await client.statuses().reopenings() {
        paging.dropped()
        ask()
      }
    }
  }

  /// The place's socket, the group chat's.
  private var client: SyncClient { groupSockets.client(changes.group.id) }

  /// The list's end, while the group has more: the system's spinner, the
  /// page before asked for while it is in sight.
  private var end: some View {
    ProgressView()
      .padding(.vertical, 16)
      .onAppear {
        paging.inSight = true
        ask()
      }
      .onDisappear { paging.inSight = false }
  }

  /// The page the list wants now, asked once until it comes.
  private func ask() {
    guard let before = paging.ask() else { return }
    Task {
      if await !client.requestShifts(before: before) { paging.unasked(before) }
    }
  }

  /// すべて, and each member who has a line here.
  private func chips(_ writers: [String]) -> some View {
    ScrollView(.horizontal) {
      HStack(spacing: 8) {
        ChoiceChip(name: "すべて", picked: picked == nil) { picked = nil }
        ForEach(writers, id: \.self) { id in
          let name = memberName(id, in: changes.names)
          ChoiceChip(name: name, picked: picked == id) {
            picked = id
          } leading: {
            MemberAvatar(
              name: name, photoID: changes.faces[id] ?? "", shelf: .group(changes.group.id),
              size: 24, userID: id)
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 8)
    }
    .scrollIndicators(.hidden)
    .accessibilityLabel("表示する人")
  }

  /// The writer's face and name, the time on the right, and under them
  /// the days it changed, a calendar of its own name or of someone else
  /// said before them, or what was entered.
  private func row(_ line: ChatLineRow) -> some View {
    let name = memberName(line.authorID, in: changes.names)
    return Button {
      navigator?.open(
        .group(.chat(changes.group, thread: groupThread, with: nil, at: line.seq)))
    } label: {
      HStack(alignment: .top, spacing: 12) {
        MemberAvatar(
          name: name, photoID: changes.faces[line.authorID] ?? "",
          shelf: .group(changes.group.id), size: 40, userID: line.authorID)
        VStack(alignment: .leading, spacing: 2) {
          HStack(alignment: .firstTextBaseline) {
            Text(name)
              .font(.body.weight(.semibold))
              .foregroundStyle(colors.textPrimary)
              .lineLimit(1)
            Spacer(minLength: 8)
            Text(ChatTime.clock(line.sentAtMs))
              .font(.caption)
              .foregroundStyle(colors.textTertiary)
          }
          ForEach(shiftsSaid(line), id: \.self) { said in
            Text(said)
              .font(.subheadline)
              .foregroundStyle(colors.textSecondary)
          }
        }
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
  }

  /// The lines under the day they were written, the latest first.
  private func byDay(_ lines: [ChatLineRow]) -> [(day: Day, lines: [ChatLineRow])] {
    var days: [(day: Day, lines: [ChatLineRow])] = []
    for line in lines {
      let day = Day(ChatTime.date(line.sentAtMs), in: .current)
      if days.last?.day == day {
        days[days.count - 1].lines.append(line)
      } else {
        days.append((day, [line]))
      }
    }
    return days
  }

  /// What it says of a line of shifts changed, a line each; nothing of a
  /// line of anything else.
  private func shiftsSaid(_ line: ChatLineRow) -> [String] {
    guard case .shifts(let change) = line.content else { return [] }
    let words = ShiftChangeWords(change, me: meID) { memberName($0, in: changes.names) }
    if words.lines.isEmpty { return [words.what] }
    return words.calendar.isEmpty ? words.lines : [words.calendar] + words.lines
  }
}

/// When a row's day last changed, from its calendar's latest line of
/// shifts changed naming it, for a day's sheet in the shift table: 今日
/// 22:00に変更（出勤から）, or 今日 22:00に入力 for a day filled.
func dayChangeText(of row: MemberRow.ID, on day: Day, in lines: [ChatLineRow]) -> String? {
  guard let latest = latestChange(of: row, on: day, in: lines) else { return nil }
  let written = Day(ChatTime.date(latest.sentAtMs), in: .current)
  let when = "\(ChatTime.day(written)) \(ChatTime.clock(latest.sentAtMs))"
  return latest.change.before.map { "\(when)に変更（\($0.name)から）" } ?? "\(when)に入力"
}
