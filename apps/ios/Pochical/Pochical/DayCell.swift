import PochicalDesign
import PochicalKit
import SwiftUI

/// A day of a month's page: its date, and its shift's mark.
struct DayCell: View {
  @Environment(\.themeColors) private var colors
  @Environment(\.look) private var look
  @Environment(\.dayCellHeight) private var height
  @Environment(\.dayMarkScale) private var markScale
  let day: Day
  let entry: DayEntry?
  /// The day's memo, its own whether it has a shift or not
  /// (spec/shift-patterns.md, A day's memo).
  let note: String?
  let pattern: Pattern?
  /// A day of the month before or after, faded whole.
  let outside: Bool
  let isToday: Bool
  let isHoliday: Bool
  /// Whether a holiday's date takes Sunday's red (the person's カレンダー
  /// settings).
  var colorsHoliday = true
  /// How a day off the look leaves blank shows here.
  var offShown = OffShown.shown
  /// The day being entered or opened, framed in the accent.
  var isSelected = false
  /// While entering, today's frame gives way to the day being entered.
  var isEntering = false
  /// A shift still to come of an order being typed: its mark faint.
  var faint = false
  /// A blank day drawn faint as the gap sheet would fill it, read as the
  /// blank it still is.
  var preview = false
  /// What the day is with no shift, which only a screen reader says
  /// (spec/calendar.md, Days left blank): drawn empty all the same.
  var blankMeaning = Blank.unentered
  /// Dated with its month, 11/1: the 1st where a シフトの期間's page turns
  /// the month (spec/calendar.md, The shift period).
  var withMonth = false
  /// Named by a line of shifts changed: a dot by its date in the accent,
  /// as a new item's (/design's changedDot).
  var changed = false
  /// Picks the day: to enter while entering, else to open.
  var onSelect: Handler<Day>?

  /// Its height as /design's, and the room its date and mark take in a
  /// taller day.
  static let fullHeight: CGFloat = 64

  var body: some View {
    if let onSelect {
      Button {
        onSelect(day)
      } label: {
        cell
      }
      .buttonStyle(PressedScale())
      .accessibilityAddTraits(isSelected ? .isSelected : [])
    } else {
      cell
    }
  }

  private var cell: some View {
    VStack(spacing: 2) {
      date
      // A preview shows whatever the look: it is what would be filled.
      if let pattern, preview || !(blank && offShown == .hidden) {
        // The mark, and its name under it, in the middle of the room
        // under the date.
        VStack(spacing: Self.gap) {
          ShiftMark(
            pattern: pattern, size: drawnMarkSize,
            change: timeChange(start: entry?.start, end: entry?.end, standard: pattern.time)
          )
          .opacity(faint || preview || (blank && offShown == .faint) ? 0.35 : 1)
          if look.options.names {
            Text(dayName(pattern.name))
              .font(.system(size: 9))
              .foregroundStyle(colors.textSecondary)
              .lineLimit(1)
              .frame(height: Self.nameLine)
          }
        }
        .frame(maxHeight: .infinity)
      } else {
        Spacer(minLength: 0)
      }
    }
    .padding(.vertical, Self.padding)
    .frame(maxWidth: .infinity)
    .frame(height: height, alignment: .top)
    .background {
      if let tile {
        RoundedRectangle(cornerRadius: Radius.md).fill(tile.tint)
      }
    }
    .overlay {
      // Framed inside the day, so it never reaches the page beside: the
      // day being entered, else today, lighter, and not while entering.
      if isSelected {
        RoundedRectangle(cornerRadius: Radius.md).strokeBorder(colors.accentDefault, lineWidth: 2)
      } else if isToday && !isEntering {
        RoundedRectangle(cornerRadius: Radius.md).strokeBorder(colors.accentFocus, lineWidth: 1.5)
      }
    }
    .opacity(outside ? 0.35 : 1)
    // The whole cell, not only what is drawn in it, is the day to a
    // finger and to a screen reader's.
    .contentShape(.rect)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(accessibilityText)
    // What a voice says to pick the day: the date as the cell shows it.
    .accessibilityInputLabels(["\(day.day)日", day.monthDayText])
  }

  /// How the look shows this day off; none for a working day.
  private var offLook: OffLook? {
    guard let pattern, pattern.countsAsOff else { return nil }
    return look.options.offLook(of: pattern.id)
  }

  /// A day off the look leaves blank (休みの見せ方 空白).
  private var blank: Bool { offLook == .blank }

  /// A day off's tile, when the look draws its pattern on a tint.
  private var tile: MarkColor? {
    guard offLook == .highlight, !faint, !preview, let pattern else { return nil }
    return colors.mark(look.colored ? pattern.color : 0)
  }

  private var date: some View {
    Text(withMonth ? day.slashText : String(day.day))
      .font(.system(size: 11, weight: isToday ? .heavy : outside ? .regular : .semibold))
      .foregroundStyle(dateColor)
      .background(alignment: .bottom) {
        // A note: a highlighter stroke over the date's lower half, as in a
        // paper diary.
        if note?.isEmpty == false {
          // On a day off's tile, the tile's own color a step deeper, or
          // it would be as pale as the tile and vanish into it.
          RoundedRectangle(cornerRadius: Radius.xxs)
            .fill(tile?.noteOnTint ?? colors.calendarNoteMarker)
            .frame(height: 7)
            .padding(.horizontal, -3)
            .offset(y: -1)
        }
      }
      .overlay(alignment: .topTrailing) {
        if changed {
          Circle()
            .fill(colors.accentDefault)
            .frame(width: 6, height: 6)
            .offset(x: 8)
        }
      }
      .frame(height: Self.dateLine)
  }

  private static let padding: CGFloat = 4
  private static let gap: CGFloat = 2
  private static let dateLine: CGFloat = 14
  private static let nameLine: CGFloat = 11

  /// The mark as large as the day draws it (`markScale`), up to a
  /// button's height, and never larger than the room under the date.
  private var drawnMarkSize: CGFloat {
    let names = look.options.names ? Self.gap + Self.nameLine : 0
    let room = height - 2 * Self.padding - Self.dateLine - Self.gap - names
    return ShiftMark.size(markSize * markScale, fitting: room)
  }

  /// Letters stand on a tile a little larger; a name under the mark takes
  /// some of the room.
  private var markSize: CGFloat {
    switch (look.style, look.options.names) {
    case (.badge, false): 26
    case (.badge, true): 22
    case (_, false): 24
    case (_, true): 21
    }
  }

  private var dateColor: Color {
    if isToday {
      return colors.accentDefault
    }
    return isHoliday && colorsHoliday ? colors.calendarHoliday : colors.textPrimary
  }

  /// What a screen reader hears (spec/calendar.md, Screen readers).
  private var accessibilityText: String {
    var parts = [day.spokenText(isToday: isToday, holiday: isHoliday ? day.holidayName : nil)]
    if let shift = preview ? blankWords : pattern?.name ?? blankWords {
      parts.append(shift)
    }
    if !preview, let pattern, let entry,
      let change = timeChange(start: entry.start, end: entry.end, standard: pattern.time)
    {
      let hours = pattern.time.map {
        hoursText(entry.start ?? $0.start, entry.end ?? $0.end)
      }
      parts.append([change.spokenText, hours].compactMap(\.self).joined(separator: " "))
    }
    if note?.isEmpty == false {
      parts.append("メモあり")
    }
    if changed {
      parts.append("変わった日")
    }
    return parts.joined(separator: "、")
  }
}

extension DayCell {
  /// A blank day said as what it is: 未入力, 休み, or nothing for a
  /// calendar of plans' day with nothing on it.
  fileprivate var blankWords: String? {
    switch blankMeaning {
    case .unentered: "未入力"
    case .off: "休み"
    case .nothing: nil
    }
  }
}

/// A day pressed shrinks a little under the finger, as /design's do.
struct PressedScale: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed ? 0.94 : 1)
      .animation(Springs.quick, value: configuration.isPressed)
  }
}

/// How the days off the look leaves blank (休みの見せ方 空白) show where
/// they are drawn: left out on the month, or faint while entering and in
/// a day's week; shown as they are where nothing is left blank.
enum OffShown {
  case shown
  case faint
  case hidden
}

extension EnvironmentValues {
  /// How tall a month's day is: DayCell.fullHeight, or as the calendar
  /// fits its six weeks to the room left, taller or shorter.
  @Entry var dayCellHeight = DayCell.fullHeight
  /// How much larger than a phone's a month's day draws its mark: 1 on a
  /// phone, more as the calendar's days grow (MonthPage.markScale).
  @Entry var dayMarkScale: CGFloat = 1
}
