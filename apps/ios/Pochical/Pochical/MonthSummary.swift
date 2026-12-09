import PochicalDesign
import PochicalKit
import SwiftUI

// 今月のお休み under the calendar and 今月の内訳 it opens (/design's
// MonthSummary and BreakdownSheet).

/// A number of days that opens what they are (/design's SummaryRow): a
/// rounded row, the label quiet, the number in the accent, the chevron
/// faint, the whole row pressed. The label and the number may be names
/// that change with the month.
struct SummaryRow<Label: View, Days: View>: View {
  @Environment(\.themeColors) private var colors
  /// What a screen reader hears for the whole row.
  let spoken: String
  /// What the number counts in: 日, or 件 for plans.
  var unit = "日"
  let onOpen: () -> Void
  @ViewBuilder let label: () -> Label
  @ViewBuilder let days: () -> Days

  var body: some View {
    Button(action: onOpen) {
      HStack {
        label()
          .font(.footnote)
          .foregroundStyle(colors.textSecondary)
        Spacer()
        HStack(alignment: .firstTextBaseline, spacing: 2) {
          days()
            .font(.system(size: 25, weight: .semibold))
            .monospacedDigit()
          Text(unit).font(.footnote)
        }
        .foregroundStyle(colors.accentDefault)
        Image(systemName: "chevron.right")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(colors.textQuaternary)
          .padding(.leading, 12)
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)
      .background(colors.fillQuaternary, in: RoundedRectangle(cornerRadius: Radius.xxl))
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spoken)
    .accessibilityAddTraits(.isButton)
  }
}

/// 今月のお休み, or 〇月のお休み away from this month (/design's
/// MonthSummary): the month and its count crossfade in place, under a
/// heading that rolls, following the pages to the month coming in, so the row is already right
/// as the page lands; the words around them stay put. With reduced motion
/// they just change. A シフトの期間's page is この期間, as the heading over
/// it names its days (spec/calendar.md, The shift period); only its count
/// crossfades. A calendar of plans counts its plans instead, 今月の予定 N件
/// (spec/calendar.md, Days left blank).
struct MonthSummary: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let position: PagerPosition
  /// The month the page at an index shows.
  let monthAt: (Int) -> Day
  /// Whether the pages are シフトの期間's periods.
  var byPeriod = false
  /// The calendar is of plans.
  var plans = false
  /// A month's days off, or its plans.
  let daysOff: (Day) -> Int
  let onOpen: (Day) -> Void

  var body: some View {
    let at = position.pages
    let page = Int(at.rounded())
    let share = reduceMotion ? 0 : at - CGFloat(page)
    let month = monthAt(page)
    let coming = share > 0 ? monthAt(page + 1) : share < 0 ? monthAt(page - 1) : month
    let counted = plans ? "の予定" : "のお休み"
    let unit = plans ? "件" : "日"
    SummaryRow(spoken: "\(name(month))\(counted) \(daysOff(month))\(unit)", unit: unit) {
      onOpen(month)
    } label: {
      HStack(alignment: .firstTextBaseline, spacing: 0) {
        FadingText(text: name(month), coming: name(coming), share: share)
        Text(counted)
      }
    } days: {
      FadingText(
        text: String(daysOff(month)), coming: String(daysOff(coming)), share: share)
    }
  }

  private func name(_ month: Day) -> String {
    if byPeriod { return "この期間" }
    return month == Day.today.firstOfMonth ? "今月" : month.monthText
  }
}

/// 今月の内訳: how many days of each pattern and how many blank, by what
/// they are (入れていない日（休み）, 未入力; neither in a calendar of plans),
/// then the month's length; half the screen, or all of it for many
/// patterns.
struct MonthBreakdownSheet: View {
  @Environment(\.english) private var english
  @Environment(\.themeColors) private var colors
  @Environment(\.dismiss) private var dismiss
  /// The page's days, a month's or a シフトの期間's, its 期間の内訳.
  let page: Period
  let byPeriod: Bool
  /// Each pattern in the person's order, with its days in the month.
  let counts: [(pattern: Pattern, days: Int)]
  /// What the calendar's blank days mean.
  let blanks: Blank
  /// Blank days off, under 休み.
  let blankOff: Int
  let unfilled: Int

  var body: some View {
    NavigationStack {
      List {
        Section {
          ForEach(counts, id: \.pattern.id) { count in
            LabeledContent {
              days(count.days)
            } label: {
              Label {
                Text(count.pattern.name).foregroundStyle(colors.textPrimary)
              } icon: {
                ShiftMark(pattern: count.pattern, size: 18)
              }
            }
          }
          if blanks == .off {
            LabeledContent {
              days(blankOff)
            } label: {
              Text("入れていない日（休み）").foregroundStyle(colors.textTertiary)
            }
          }
          if blanks != .nothing {
            LabeledContent {
              days(unfilled)
            } label: {
              Text("未入力").foregroundStyle(colors.textTertiary)
            }
          }
        } footer: {
          Text(
            "\(byPeriod ? "この期間" : "この月")は全\(page.days.count)日")
            .frame(maxWidth: .infinity)
        }
        .settingsRows()
      }
      .settingsList()
      .navigationTitle(byPeriod ? "期間の内訳" : "今月の内訳")
      .navigationSubtitle(byPeriod ? page.yearText : page.month.monthWithYear(english: english))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("閉じる", systemImage: "xmark", role: .close) { dismiss() }
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private func days(_ count: Int) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      Text(count, format: .number)
        .font(.title3.weight(.semibold))
        .monospacedDigit()
      Text("日").font(.footnote)
    }
    .foregroundStyle(colors.accentDefault)
    .accessibilityElement(children: .combine)
  }
}
