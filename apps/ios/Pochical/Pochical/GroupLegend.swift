import PochicalDesign
import PochicalKit
import SwiftUI

// みんなのシフト's シフトパターン (/design's LegendSheet): what the marks of each
// of the members' rows mean.

/// Opens シフトパターン on a row, as a face in the table is pressed: an
/// action the environment carries as SwiftUI's own (OpenURLAction), not a
/// bare closure, which it cannot compare and would update on every change.
struct OpenLegendAction {
  let open: @MainActor (MemberRow.ID) -> Void

  @MainActor func callAsFunction(_ row: MemberRow.ID) {
    open(row)
  }
}

extension EnvironmentValues {
  /// Where the table offers シフトパターン from a face; none elsewhere.
  @Entry var openLegend: OpenLegendAction?
}

extension View {
  /// A row's face that opens its シフトパターン where the table offers it,
  /// else the face alone.
  func opensLegend(of row: MemberRow) -> some View {
    modifier(OpensLegend(row: row))
  }
}

private struct OpensLegend: ViewModifier {
  @Environment(\.openLegend) private var openLegend
  let row: MemberRow

  func body(content: Content) -> some View {
    if let openLegend {
      Button {
        openLegend(row.id)
      } label: {
        content
      }
      .buttonStyle(.plain)
      .accessibilityLabel(row.spokenName)
      .accessibilityHint("シフトパターンを見る")
    } else {
      content
    }
  }
}

/// What each mark means, one row at a time in its owner's shape, chosen
/// by the chips over the list as 1人ずつ chooses whom to show (/design's
/// LegendSheet). It opens on the face pressed, or from the menu on the
/// first of the others.
struct LegendSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.themeColors) private var colors
  let members: [GroupMember]
  let groupID: String
  @State var picked: MemberRow.ID
  /// The chip scrolled to as the sheet opens.
  @State private var chipInSight: MemberRow.ID?

  var body: some View {
    let rows = members.rows
    let shown = rows.first { $0.id == picked } ?? rows.first
    NavigationStack {
      List {
        Section {
          if let shown {
            ForEach(legendPatterns(of: shown.calendar)) { pattern in
              LabeledContent {
                Text(pattern.time.map { hoursText($0.start, $0.end) } ?? "")
              } label: {
                Label {
                  Text(pattern.name)
                } icon: {
                  ShiftMark(pattern: pattern, size: 20)
                }
              }
            }
            .marks(drawnAs: shown.member.markLook)
          }
        }
      }
      // The chips stay in reach over the list, on the bar's own ground,
      // however long one person's patterns run.
      .safeAreaBar(edge: .top) {
        ScrollView(.horizontal) {
          HStack(spacing: 8) {
            ForEach(rows) { row in
              MemberRowChip(row: row, groupID: groupID, picked: row.id == shown?.id) {
                picked = row.id
              }
              .id(row.id)
            }
          }
          // From the list's card's edge.
          .padding(.horizontal, 20)
          .scrollTargetLayout()
        }
        .scrollIndicators(.hidden)
        // Opened on someone far along the row, it starts with them in
        // sight.
        .defaultScrollAnchor(.leading)
        .scrollPosition(id: $chipInSight, anchor: .center)
        .onAppear { chipInSight = picked }
        .padding(.bottom, 8)
      }
      .overlay {
        if shown?.calendar.patternsByID.isEmpty == true {
          ContentUnavailableView("シフトパターンはまだありません", systemImage: "square.dashed")
        }
      }
      .navigationTitle("シフトパターン")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("閉じる", systemImage: "xmark") { dismiss() }
        }
      }
    }
  }
}

/// A chip that picks one of the members' rows: whose it is by their face,
/// and its name (/design's ChoiceChip).
struct MemberRowChip: View {
  let row: MemberRow
  let groupID: String
  let picked: Bool
  let action: () -> Void

  var body: some View {
    ChoiceChip(name: row.name, picked: picked, action: action) {
      MemberAvatar(
        name: row.member.name, photoID: row.member.photoID, shelf: .group(groupID), size: 24,
        userID: row.member.userID)
    }
    .accessibilityLabel(row.spokenName)
    // A voice says what the chip shows.
    .accessibilityInputLabels([row.name, row.spokenName])
  }
}

/// A calendar's patterns in a steady order: shifts by when they start, then
/// those without hours, then days off, each by name.
func legendPatterns(of calendar: MemberCalendar) -> [Pattern] {
  calendar.patternsByID.values.sorted { left, right in
    let rank = { (pattern: Pattern) in pattern.countsAsOff ? 2 : pattern.time == nil ? 1 : 0 }
    if rank(left) != rank(right) { return rank(left) < rank(right) }
    let starts = (left.time?.start ?? "", right.time?.start ?? "")
    if starts.0 != starts.1 { return starts.0 < starts.1 }
    return left.name < right.name
  }
}
