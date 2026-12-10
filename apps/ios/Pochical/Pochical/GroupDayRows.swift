import PochicalDesign
import PochicalKit
import SwiftUI

/// How much of a column fits across 一覧 (/design's densityOf): names up
/// to four, marks alone up to seven; more scroll sideways.
enum DayRowsDensity {
  case names, marks, scroll

  init(columns: Int) {
    if columns <= 4 {
      self = .names
    } else {
      self = columns <= 7 ? .marks : .scroll
    }
  }

  /// A column: shared out across the screen, or as wide as a
  /// mark when they scroll.
  var columnWidth: CGFloat? { self == .scroll ? 40 : nil }
}

/// The page's margin left of a big group's pinned dates.
let pinnedMargin: CGFloat = 16

/// A row of 一覧 across a big group: the date and every column.
func dayRowsWidth(columns: Int, english: Bool) -> CGFloat {
  (english ? englishDateWidth : dateWidth) + CGFloat(columns) * (DayRowsDensity.scroll.columnWidth ?? 0)
}

/// The width of a day's date at the start of its row.
private let dateWidth: CGFloat = 46
private let englishDateWidth: CGFloat = 56

/// Today's bar at a row's start, where every row keeps the room for it.
private let todayBar: CGFloat = 3

/// How far in a row's band and frame are: clear of today's bar, and of
/// the row's lines.
private let rowInset = EdgeInsets(top: 3, leading: todayBar + 3, bottom: 3, trailing: 3)

/// How a big group's 一覧 sits sideways: every column fits, or they scroll,
/// the date and the first, the viewer's own, pinned at the left, an edge
/// beside them while others pass under.
enum Sideways: Equatable {
  case fits
  case scrolls(edged: Bool)
}

extension View {
  /// While `pinned`, kept at the left of a sideways scroll view, its
  /// margin clear, as what is after it scrolls under; a view at the
  /// content's leading edge. Moved in drawing, as the scroll view's offset
  /// changes, so nothing is laid out again; at the left edge's bounce it
  /// goes with the rest.
  func pinnedSideways(_ pinned: Bool = true) -> some View {
    visualEffect { content, proxy in
      content.offset(
        x: pinned
          ? max(pinnedMargin - proxy.frame(in: .scrollView(axis: .horizontal)).minX, 0) : 0)
    }
  }

  /// A big group's 一覧 tells how far it is scrolled sideways from where it
  /// rests, read by the heads over it alone, so each frame of a scroll
  /// makes only them again; then what changes seldom: the safe area at its
  /// leading edge (in landscape), which the pinned columns cross before
  /// they stop, and whether they have stopped (`scrolled`).
  func tellsSideways(_ offset: SidewaysOffset, scrolled: Binding<Bool>) -> some View {
    onScrollGeometryChange(for: CGFloat.self) {
      $0.contentOffset.x + $0.contentInsets.leading
    } action: {
      offset.x = $1
    }
    .onScrollGeometryChange(for: CGFloat.self) { $0.contentInsets.leading } action: {
      offset.inset = $1
    }
    .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.x > 0 } action: {
      scrolled.wrappedValue = $1
    }
  }
}

/// How far a big group's 一覧 is scrolled sideways from where it rests,
/// and the safe area at its leading edge (in landscape), which the pinned
/// columns cross before they stop, read by its faces alone: they sit
/// over the scroll view, outside it, so they follow it as it moves, and
/// nothing else is made again with each frame of a scroll.
@Observable final class SidewaysOffset {
  var x: CGFloat = 0
  var inset: CGFloat = 0
}

/// What stands over each of 一覧's columns.
enum DayRowHeads {
  /// Whose the column is, their face as the group `groupID` shows it,
  /// opening its シフトパターン where the table offers it, and its name while
  /// few, over theirs where it is a calendar's; with no room for names, a
  /// calendar's own small under the face.
  case faces(groupID: String)
  /// The person's own calendars side by side (spec/calendar.md,
  /// Calendars): a calendar's name alone, its tap given the calendar's id.
  case names(onTap: (CalendarID) -> Void)
}

/// 一覧's heading (/design's DayRowsTable): a column for each of the
/// members' rows under its head. A big group's follows the rows under it as
/// they scroll sideways: the viewer's head kept over their pinned column,
/// the others moving with theirs, past either edge too.
struct GroupDayHeader: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.english) private var english
  let members: [GroupMember]
  let heads: DayRowHeads
  /// How far the rows are scrolled sideways; nil while everyone fits.
  var offset: SidewaysOffset?
  /// An edge beside the viewer's head while others pass under, as beside
  /// the rows' pinned columns.
  var edged = false

  var body: some View {
    let columns = members.rows
    let density = DayRowsDensity(columns: columns.count)
    HStack(spacing: 0) {
      if let offset {
        HStack(spacing: 0) {
          dateRoom
          if let first = columns.first { head(first, density: density) }
        }
        .overlay(alignment: .trailing) {
          if edged {
            Rectangle().fill(colors.separator).frame(width: 1)
          }
        }
        .modifier(FollowsRows(offset: offset, pinned: true))
        .zIndex(1)
        HStack(spacing: 0) {
          ForEach(columns.dropFirst()) { head($0, density: density) }
        }
        .fixedSize()
        .modifier(FollowsRows(offset: offset, pinned: false))
        // In the room left, so a long row of heads never widens the page.
        .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        .clipped()
        // What is cut off takes no taps.
        .contentShape(.rect)
      } else {
        dateRoom
        ForEach(columns) { head($0, density: density) }
      }
    }
    .overlay(alignment: .bottom) {
      Rectangle().fill(colors.separator).frame(height: 1)
    }
  }

  /// Over the rows' dates, as wide as theirs.
  private var dateRoom: some View {
    Color.clear.frame(width: english ? englishDateWidth : dateWidth, height: 1)
  }

  @ViewBuilder private func head(_ column: MemberRow, density: DayRowsDensity) -> some View {
    switch heads {
    case .faces(let groupID):
      let face = MemberAvatar(
        name: column.member.name, photoID: column.member.photoID, shelf: .group(groupID),
        size: 24, userID: column.member.userID
      )
      .opensLegend(of: column)
      Group {
        if density == .names {
          HStack(spacing: 4) {
            face
            VStack(alignment: .leading, spacing: 0) {
              Text(column.name)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(colors.textPrimary)
              if let owner = column.ownerName {
                Text(owner)
                  .font(.caption2)
                  .foregroundStyle(colors.textTertiary)
              }
            }
          }
        } else {
          VStack(spacing: 2) {
            face
            // One person's columns are told apart by their calendars'
            // names, in the size of the rows' words, as the columns do not
            // widen with the text. Every head keeps the line once one has
            // it, so the faces stay level.
            if members.rows.contains(where: { $0.ownerName != nil }) {
              Text(column.ownerName == nil ? " " : column.name)
                .font(.system(size: 10))
                .foregroundStyle(colors.textSecondary)
            }
          }
        }
      }
      .lineLimit(1)
      .padding(.vertical, 8)
      .modifier(HeadColumn(density: density))
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(column.spokenName)
    case .names(let onTap):
      Button {
        onTap(CalendarID(rawValue: column.calendar.id))
      } label: {
        Text(column.name)
          .font((density == .names ? Font.footnote : .caption2).weight(.semibold))
          .foregroundStyle(colors.textPrimary)
          .multilineTextAlignment(.center)
          .lineLimit(2)
          .padding(.vertical, 4)
          .modifier(HeadColumn(density: density))
          .frame(minHeight: Metrics.touch)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityHint("このカレンダーだけを表示します")
    }
  }
}

/// A head as wide as the column under it.
private struct HeadColumn: ViewModifier {
  let density: DayRowsDensity

  func body(content: Content) -> some View {
    content
      .padding(.horizontal, 4)
      .frame(maxWidth: density.columnWidth == nil ? .infinity : nil)
      .frame(width: density.columnWidth)
  }
}

/// A part of 一覧's heading moved as the rows under it scroll sideways.
/// Pinned, the viewer's head: it goes with the rows until their pinned
/// columns stop at the scroll view's edge, and stays over them there, and
/// is pulled right with them past the left edge.
private struct FollowsRows: ViewModifier {
  let offset: SidewaysOffset
  let pinned: Bool

  func body(content: Content) -> some View {
    content.offset(x: pinned ? max(-offset.x, -offset.inset) : -offset.x)
  }
}

/// Which part of a day's row its band or frame is drawn over: all of it,
/// or, scrolling sideways, the pinned columns' part or the others'.
private enum RowPart {
  case whole, pinned, others

  /// `shape` set in from this part's edges, the end where the other part
  /// goes on run a corner's radius past it and cut there: the two parts
  /// meet square, and the others' end slides under the pinned columns.
  func fit(_ shape: some View) -> some View {
    let open = -Radius.sm
    let insets =
      switch self {
      case .whole: rowInset
      case .pinned:
        EdgeInsets(top: rowInset.top, leading: rowInset.leading, bottom: rowInset.bottom, trailing: open)
      case .others:
        EdgeInsets(top: rowInset.top, leading: open, bottom: rowInset.bottom, trailing: rowInset.trailing)
      }
    return Color.clear.overlay { shape.padding(insets) }.clipped()
  }
}

/// What a group's days are drawn with beyond what they show: the テーマ's
/// colors, the marks' look, and the calendar's settings, read by the
/// screen. A row or week compares them with the rest (Equatable), so one
/// the same as before is still made again when the screen is drawn in
/// other colors (light turned dark, another テーマ) or another look.
struct DayDrawing: Equatable {
  let colors: ThemeColors
  let look: Look
  let english: Bool
  let week: DeviceSettings.Week
}

/// A day of 一覧, a row across everyone (/design's DayRow): its date and
/// weekday, today barred in the accent, then the mark of each of the
/// members' rows, named while few. A day off is on its tile; a day everyone is off one band
/// along the row, date and all, and the picked day framed the same way.
/// The whole row picks the day, where the table has a day to pick.
struct GroupDayRow: View, @MainActor Equatable {
  let day: Day
  let members: [GroupMember]
  var picked = false
  /// What a tap on the row does; none for a table to look over alone.
  var onPick: Handler<Day>?
  /// Scrolling sideways, the date and the first column (the
  /// viewer's own) stay at the left, over the others.
  var sideways = Sideways.fits
  /// Today as the row is made, so a row left as it was still moves today's
  /// mark once a new day has come and the list is made again.
  var today = Day.today
  /// The row whose shift this day a line of shifts changed named, a dot
  /// after it in the accent; it may be one no longer shown.
  var changed: MemberRow.ID?
  let drawing: DayDrawing

  /// What the row shows, and how: a day the same as before is not made
  /// again as the list around it changes, the members' days read anew
  /// each time. `onPick` is the page's own, the same throughout.
  static func == (a: GroupDayRow, b: GroupDayRow) -> Bool {
    a.day == b.day && a.members == b.members && a.picked == b.picked && a.onPick === b.onPick
      && a.sideways == b.sideways && a.today == b.today
      && a.changed == b.changed && a.drawing == b.drawing
  }

  private var colors: ThemeColors { drawing.colors }
  private var english: Bool { drawing.english }

  var body: some View {
    if let onPick {
      Button {
        onPick(day)
      } label: {
        row
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(picked ? .isSelected : [])
    } else {
      row
    }
  }

  private var row: some View {
    let columns = members.rows
    let density = DayRowsDensity(columns: columns.count)
    let entries = columns.map { $0.calendar.shown(from: day, through: day)[day] }
    let patterns = zip(columns, entries).map { column, entry in
      entry.flatMap { column.calendar.patternsByID[$0.shift] }
    }
    let blanks = columns.map { $0.calendar.blanks.blank(on: day) }
    let together = Together.allOff(members, on: day)
    let isToday = day == today
    let column = { (index: Int) in
      cell(
        patterns[index], blank: blanks[index],
        change: entries[index].flatMap {
          timeChange(start: $0.start, end: $0.end, standard: patterns[index]?.time)
        },
        names: density == .names,
        tiled: patterns[index]?.countsAsOff == true && !together,
        dotted: columns[index].id == changed
      )
      .marks(drawnAs: columns[index].member.markLook)
      .frame(maxWidth: density.columnWidth == nil ? .infinity : nil)
      .frame(width: density.columnWidth)
    }
    return HStack(spacing: 0) {
      if case .scrolls(let edged) = sideways {
        // The date and the viewer's own column, kept at the left on the
        // page's ground as the others pass under them, with their part of
        // the day's band and frame and today's bar.
        HStack(spacing: 0) {
          date()
          if !columns.isEmpty { column(0) }
        }
        .background {
          if together { band(.pinned) }
        }
        .overlay {
          if picked { pickedFrame(.pinned) }
        }
        // The page's ground, out over its margin too, so nothing passing
        // under shows beside the dates.
        .background(colors.backgroundBase.padding(.leading, -pinnedMargin))
        .overlay(alignment: .leading) {
          if isToday {
            Rectangle().fill(colors.accentDefault).frame(width: todayBar)
          }
        }
        // An edge beside them only while others pass under.
        .overlay(alignment: .trailing) {
          if edged {
            Rectangle().fill(colors.separator).frame(width: 1)
          }
        }
        .pinnedSideways()
        .zIndex(1)
        HStack(spacing: 0) {
          ForEach(1..<max(columns.count, 1), id: \.self) { index in
            column(index)
          }
        }
        .background {
          if together { band(.others) }
        }
        .overlay {
          if picked { pickedFrame(.others) }
        }
      } else {
        date()
        ForEach(columns.indices, id: \.self) { index in
          column(index)
        }
      }
    }
    .frame(minHeight: 36)
    // みんな休み: the day's tiles joined along the row.
    .background {
      if together, sideways == .fits { band(.whole) }
    }
    .overlay {
      if picked, sideways == .fits { pickedFrame(.whole) }
    }
    // Today: a bar down the row's start, its whole height, as /design's
    // border; the band and frame start inside it. Pinned, the pinned
    // columns draw it.
    .overlay(alignment: .leading) {
      if isToday, sideways == .fits {
        Rectangle().fill(colors.accentDefault).frame(width: todayBar)
      }
    }
    .overlay(alignment: .bottom) {
      Rectangle().fill(colors.separator).frame(height: 1)
    }
    .contentShape(.rect)
    // One element saying the whole day, who has which shift included
    // (spec/shift-patterns.md, Screen readers).
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      (columns.contains { $0.id == changed } ? "変わった日、" : "")
        + spokenGroupDay(
        day, isToday: isToday, holiday: day.holidayName, together: together,
        shifts: columns.indices.map { index in
          SpokenShift(
            member: columns[index].spokenName, pattern: patterns[index]?.name,
            blank: blanks[index],
            change: entries[index].flatMap {
              timeChange(start: $0.start, end: $0.end, standard: patterns[index]?.time)
            })
        })
    )
    .accessibilityInputLabels(["\(day.day)日", day.monthDayText])
  }

  /// みんな休み's band behind `part` of the row.
  private func band(_ part: RowPart) -> some View {
    part.fit(RoundedRectangle(cornerRadius: Radius.sm).fill(colors.accentContainer))
  }

  /// The picked day's frame over `part` of the row.
  private func pickedFrame(_ part: RowPart) -> some View {
    part.fit(
      RoundedRectangle(cornerRadius: Radius.sm).strokeBorder(colors.accentDefault, lineWidth: 1.5))
  }

  private func date() -> some View {
    let tone =
      day == today
      ? colors.accentDefault
      : colors.color(
        drawing.week.tone(day.weekday, holiday: day.holidayName != nil), plain: colors.textPrimary)
    return HStack(alignment: .firstTextBaseline, spacing: 3) {
      Text("\(day.day)")
        .font(.system(size: 12, weight: day == today ? .heavy : .semibold))
      Text(day.weekdayName(english: english))
        .font(.system(size: 9))
    }
    .foregroundStyle(tone)
    .padding(.leading, 12)
    // Thu takes more room than 木.
    .frame(width: english ? englishDateWidth : dateWidth, alignment: .leading)
  }

  /// A member's shift on the day, else what their blank day is in quiet
  /// words, 未入力 (・ without names) or 休み, nothing for a calendar of
  /// plans' (spec/calendar.md, Days left blank); `dotted`, a dot after it
  /// in the accent, as a day a line of shifts changed names (/design's
  /// changedDot).
  private func cell(
    _ pattern: Pattern?, blank: Blank, change: TimeChange?, names: Bool, tiled: Bool,
    dotted: Bool
  ) -> some View {
    HStack(spacing: 4) {
      if let pattern {
        ShiftMark(pattern: pattern, size: 16, change: change)
        if names {
          Text(pattern.name)
            .font(.system(size: 11))
            .foregroundStyle(colors.textPrimary)
            .lineLimit(1)
        }
      } else if let words = blank.words {
        Text(names || blank != .unentered ? words : "・")
          .font(.system(size: 10))
          .foregroundStyle(colors.textDisabled)
      }
      if dotted {
        Circle().fill(colors.accentDefault).frame(width: 6, height: 6)
      }
    }
    .padding(.horizontal, 4)
    .frame(maxWidth: .infinity, minHeight: 36)
    .background {
      if tiled {
        RoundedRectangle(cornerRadius: Radius.sm)
          .fill(colors.accentContainer)
          .padding(3)
      }
    }
  }
}
