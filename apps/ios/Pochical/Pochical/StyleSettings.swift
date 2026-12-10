import PochicalDesign
import PochicalKit
import SQLiteData
import SwiftUI

/// スタイル (/design's MarkPage): how shifts are marked and the テーマ, each
/// choice drawn on the person's own patterns, then the calendar's frame,
/// and this week and the next in the look over them, so there is nothing
/// to confirm.
struct StyleSettings: View {
  @Environment(Settings.self) private var settings
  @Environment(\.colorScheme) private var colorScheme
  /// The light or dark the preview and the テーマ cards are seen in, from
  /// the preview's ☀︎ / ☾; the screen's until one is picked.
  @State private var picked: ColorScheme?
  @Environment(ShownCalendars.self) private var calendars

  var body: some View {
    @Bindable var settings = settings
    let calendar = calendars.calendar.patternsAlone
    let work = calendar.patterns.inUse.first { !$0.countsAsOff }
    let offs = calendar.patterns.inUse.filter(\.countsAsOff)
    let samples = styleSamples(of: calendar.patterns.inUse).compactMap { calendar.patternsByID[$0] }
    Form {
      Section {
        StylePreview(picked: $picked)
      }
      .settingsOnPage()
      Section {
        Choices(
          options: Shape.allCases, picked: Shape(settings.device.look),
          label: \.name, size: .regular
        ) { shape in
          if let work {
            ShiftMark(pattern: work, size: 20)
              .environment(\.look, shape.look(from: settings.device.look))
          }
        } onPick: { shape in
          settings.device.look = shape.look(from: settings.device.look)
        }
        .settingsOnPage()
      } header: {
        Text("シフトの見た目")
      } footer: {
        Text("グループの人にも、この見た目で表示されます。")
      }
      Section("テーマ") {
        ThemeChoices(
          samples: samples, scheme: picked ?? colorScheme, inUse: settings.device.theme
        )
        .settingsOnPage()
      }
      // Emoji keep their own colors, so シフトの色 would change nothing.
      if settings.device.look.style != .emoji {
        Section("シフトの色") {
          Choices(
            options: [true, false], picked: settings.device.look.colored,
            label: { $0 ? "色分け" : "ワントーン" }, size: .tall
          ) { colored in
            HStack(spacing: 4) {
              ForEach(samples, id: \.id) { pattern in
                ShiftMark(pattern: pattern, size: 18)
              }
            }
            .environment(\.look, lookWith { $0.colored = colored })
          } onPick: { colored in
            settings.device.look.colored = colored
          }
          .settingsOnPage()
        }
      }
      Section("シフト名") {
        Choices(
          options: [false, true], picked: settings.device.look.options.names,
          label: { $0 ? "あり" : "なし" }, size: .tall
        ) { names in
          sample(work) { $0.options.names = names }
        } onPick: { names in
          settings.device.look.options.names = names
        }
        .settingsOnPage()
      }
      // Each day off its own, so 休み can be left blank while 有休 is
      // tinted; named once there is more than one. Last of the shifts'
      // looks, as it grows with the patterns that count as off, so the rest
      // of them keep their place.
      if !offs.isEmpty {
        Section("休みの見せ方") {
          VStack(alignment: .leading, spacing: 16) {
            ForEach(offs, id: \.id) { off in
              VStack(alignment: .leading, spacing: 8) {
                if offs.count > 1 {
                  Text(off.name)
                    .font(.subheadline.weight(.semibold))
                    .padding(.leading, 16)
                }
                Choices(
                  options: OffLook.allCases,
                  picked: settings.device.look.options.offLook(of: off.id),
                  label: \.name, size: .tall
                ) { offLook in
                  sample(off) { $0.options.offs[off.id] = offLook }
                } onPick: { offLook in
                  settings.device.look.setOffLook(
                    offLook, of: off.id, offPatterns: offs.map(\.id))
                }
              }
            }
          }
          .settingsOnPage()
        }
      }
      CalendarFrame()
    }
    .settingsList()
    .navigationTitle("スタイル")
  }

  private func lookWith(_ change: (inout Look) -> Void) -> Look {
    var look = settings.device.look
    change(&look)
    return look
  }

  /// A day drawn small in the person's look as `change` leaves it: its
  /// date, and the pattern's mark on it, as the month would show it.
  @ViewBuilder private func sample(_ pattern: Pattern?, change: (inout Look) -> Void) -> some View {
    var look = settings.device.look
    let _ = change(&look)
    if let pattern {
      DayCell(
        day: Day(year: 2026, month: 10, day: 5), entry: DayEntry(shift: pattern.id), note: nil,
        pattern: pattern, outside: false, isToday: false, isHoliday: false,
        offShown: .hidden
      )
      .frame(width: 44)
      .environment(\.look, look)
    }
  }
}

/// The calendar's frame, every calendar's alike, in the order it comes down
/// the calendar: 月と曜日 and what a tap on the month's name does, 週の始まり
/// and 色をつける日. Only this person's screens change; what a calendar's
/// blank days count as is that calendar's own, in its カレンダーの設定
/// (spec/calendar.md, Calendars).
private struct CalendarFrame: View {
  @Environment(Settings.self) private var settings
  @Environment(\.themeColors) private var colors

  var body: some View {
    @Bindable var settings = settings
    // The month's name and the weekdays' together: a heading reads in
    // one language, so English names both.
    Section("月と曜日") {
      let today = Day.today
      Picker("月と曜日", selection: $settings.device.heading.english) {
        Text("\(today.shortMonth(english: false))・\(today.weekdayName)")
          .accessibilityLabel("日本語")
          .accessibilityInputLabels(["日本語", "\(today.shortMonth(english: false))・\(today.weekdayName)"])
          .tag(false)
        Text("\(today.shortMonth(english: true))・\(today.weekdayName(english: true))")
          .accessibilityLabel("英語")
          .accessibilityInputLabels(
            ["英語", "\(today.shortMonth(english: true))・\(today.weekdayName(english: true))"])
          .tag(true)
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      .settingsOnPage()
    }
    // おたのしみ lights a sky over the calendar's month, a tap on its
    // name drifting it to another; never before the first tap, not even
    // in the preview above.
    Section("月名をタップしたとき") {
      Picker("月名をタップしたとき", selection: $settings.device.heading.surprise) {
        Text("月を選ぶ").tag(false)
        Text("おたのしみ").tag(true)
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      .settingsOnPage()
    }
    Section("週の始まり") {
      Picker("週の始まり", selection: $settings.device.week.start) {
        ForEach(0..<7, id: \.self) { day in
          Text(Day.weekdayNames[day])
            .accessibilityLabel("\(Day.weekdayNames[day])曜")
            .tag(day)
        }
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      // On the page, as /design's segments sit, not in a card.
      .settingsOnPage()
    }
    Section {
      Toggle(isOn: $settings.device.week.saturday) {
        swatch("土曜", colors.calendarSaturday)
      }
      Toggle(isOn: $settings.device.week.sunday) {
        swatch("日曜", colors.calendarHoliday)
      }
      Toggle(isOn: $settings.device.week.holiday) {
        swatch("祝日", colors.calendarHoliday)
      }
    } header: {
      Text("色をつける日")
    } footer: {
      Text("土曜と日曜は曜日の見出しに、祝日は日付に色がつきます。祝日は日曜と同じ赤です。グループの画面やウィジェットでも、この並びと色で表示されます。")
    }
    .settingsRows()
  }

  /// A day's name after a dot of the color it takes.
  private func swatch(_ name: String, _ color: Color) -> some View {
    Label {
      Text(name)
    } icon: {
      Circle().fill(color).frame(width: 10, height: 10)
    }
  }
}

/// The four shapes members see: icons filled (塗り) or outlined (線),
/// emoji, and letters on their tile.
private enum Shape: CaseIterable, Hashable {
  case filled, outlined, emoji, badge

  init(_ look: Look) {
    switch look.style {
    case .icon: self = look.fill ? .filled : .outlined
    case .emoji: self = .emoji
    case .badge: self = .badge
    }
  }

  var name: String {
    switch self {
    case .filled: "塗り"
    case .outlined: "線"
    case .emoji: "絵文字"
    case .badge: "文字"
    }
  }

  /// The look in this shape; only icons carry their fill, so the others
  /// leave it as it was.
  func look(from look: Look) -> Look {
    var look = look
    switch self {
    case .filled, .outlined:
      look.style = .icon
      look.fill = self == .filled
    case .emoji: look.style = .emoji
    case .badge: look.style = .badge
    }
    return look
  }
}

/// Choices side by side in one track, each drawing what it does over its
/// name, as /design's tall segments and iOS's segmented control: the
/// picked one raised on the card's ground, which slides to the next as it
/// is picked; track and raised ground both round-ended, as iOS 26's.
struct Choices<Option: Hashable, Sample: View>: View {
  /// How tall each choice stands (/design's segment sizes): compact for
  /// names alone, regular for a mark over its name, tall for a day.
  enum Size {
    case compact, regular, tall

    var minHeight: CGFloat {
      switch self {
      case .compact: Metrics.action
      case .regular: 62
      case .tall: 76
      }
    }
  }

  @Environment(\.themeColors) private var colors
  @Namespace private var raised
  let options: [Option]
  let picked: Option
  let label: (Option) -> String
  var size = Size.compact
  @ViewBuilder let sample: (Option) -> Sample
  let onPick: (Option) -> Void

  var body: some View {
    HStack(spacing: 4) {
      ForEach(options, id: \.self) { option in
        let isPicked = option == picked
        Button {
          withAnimation(Springs.standard) { onPick(option) }
        } label: {
          VStack(spacing: 4) {
            sample(option)
              .allowsHitTesting(false)
              .accessibilityHidden(true)
            Text(label(option))
              .font(.subheadline.weight(isPicked ? .semibold : .regular))
              .foregroundStyle(isPicked ? colors.textPrimary : colors.textSecondary)
          }
          .padding(.vertical, 8)
          .frame(maxWidth: .infinity, minHeight: size.minHeight, maxHeight: .infinity)
          // Where the raised ground stands when this one is picked.
          .matchedGeometryEffect(id: option, in: raised, isSource: true)
          .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label(option))
        .accessibilityAddTraits(isPicked ? .isSelected : [])
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    // One raised ground under every choice, so as it slides it passes
    // under the ones between rather than over them.
    .background {
      Capsule()
        .fill(colors.backgroundCard)
        .shadow(Shadow.sm)
        .matchedGeometryEffect(id: picked, in: raised, isSource: false)
    }
    .padding(4)
    .background(colors.fillTertiary, in: Capsule())
  }
}

/// The テーマ, three to a page swiped sideways with dots under them, as
/// /design's (after Telegram's 外観): each card the テーマ's own screen in
/// the light or dark picked by ☀︎ / ☾, with the person's marks on its card and
/// its text and accent side by side.
private struct ThemeChoices: View {
  @Environment(Settings.self) private var settings
  @Environment(\.themeColors) private var colors
  let samples: [Pattern]
  /// The light or dark each card shows its テーマ in.
  let scheme: ColorScheme
  /// Opens on the page of the テーマ in use.
  @State private var page: Int

  init(samples: [Pattern], scheme: ColorScheme, inUse: Theme) {
    self.samples = samples
    self.scheme = scheme
    _page = State(initialValue: Self.pages.firstIndex { $0.contains(inUse) } ?? 0)
  }

  private static let pages = stride(from: 0, to: Theme.allCases.count, by: 3).map {
    Array(Theme.allCases[$0..<min($0 + 3, Theme.allCases.count)])
  }

  var body: some View {
    VStack(spacing: 4) {
      SwipePages(count: Self.pages.count, current: $page) { index in
        HStack(alignment: .top, spacing: 8) {
          ForEach(Self.pages[index], id: \.self) { theme in
            card(theme)
          }
        }
        // The page clips what it holds: room for the picked tile's frame
        // at its edges.
        .padding(2)
      }
      PageDots(count: Self.pages.count, current: $page, label: "テーマのページ")
    }
  }

  private func card(_ theme: Theme) -> some View {
    let isPicked = theme == settings.device.theme
    let own = theme.colors(theme.isAlwaysDark ? .dark : scheme)
    return ChoiceTile(name: theme.name, picked: isPicked, size: .small) {
      settings.device.theme = theme
    } picture: {
      VStack(spacing: 8) {
        HStack(spacing: 2) {
          ForEach(samples, id: \.id) { pattern in
            ShiftMark(pattern: pattern, size: 14)
          }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(own.backgroundCard, in: RoundedRectangle(cornerRadius: Radius.sm))
        .overlay(RoundedRectangle(cornerRadius: Radius.sm).strokeBorder(own.separator))
        HStack(spacing: 4) {
          Capsule().fill(own.textPrimary).frame(width: 20, height: 4)
          Capsule().fill(own.accentFill).frame(width: 28, height: 4)
        }
      }
      .padding(8)
      .padding(.bottom, 4)
      .background(own.backgroundBase, in: RoundedRectangle(cornerRadius: Radius.lg))
      .overlay(RoundedRectangle(cornerRadius: Radius.lg).strokeBorder(own.separator))
      .environment(\.themeColors, own)
    }
  }
}
