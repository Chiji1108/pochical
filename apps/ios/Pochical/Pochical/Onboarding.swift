import PochicalDesign
import PochicalKit
import SQLiteData
import Sharing
import SwiftUI

// はじめの設定 (/design's DesignOnboarding; spec/shift-patterns.md, The
// first run): a welcome with a way back in for people who already have an
// account, then the questions 新しい仕事にする asks, as large cards, ending
// with the kind of work's patterns and its order.

/// Whether the device holds any pattern, of any calendar, read again as
/// that changes.
private struct HasPatternsRequest: FetchKeyRequest, Hashable {
  func fetch(_ db: Database) throws -> Bool {
    try PatternRow.fetchCount(db) > 0
  }
}

/// Whether はじめの設定 is done on this device, or to be asked again:
/// after signing out, deleting the account or starting afresh as the server
/// did not know the session, the device holds nothing and starts as a new
/// one does.
enum FirstRun {
  /// Kept at once, so the app ending before anything is said still starts
  /// over with はじめの設定. The account just deleted is said over the
  /// welcome, as the page it was deleted from is gone by then.
  static func again(afterDeleting deleted: Bool = false) {
    Shared(.accountDeleted).withLock { $0 = deleted }
    Shared(.firstRunDone).withLock { $0 = false }
  }
}

/// はじめの設定 while it is not done and the device holds no pattern, else
/// the app's tabs. Patterns arriving, from the questions or from an
/// account signed in to, end it. An invitation opened meanwhile waits for
/// the tabs, and is asked about there as any other time. While the device
/// is still erasing after signing out or deleting, neither: nothing of the
/// user before shows; nor while the server does not know the session,
/// which is said instead.
struct AppRoot: View {
  @Environment(\.themeColors) private var colors
  @Shared(.firstRunDone) private var done
  @Environment(OpenPlaceSocket.self) private var openPlace
  @Environment(AccountSession.self) private var session
  @Fetch private var hasPatterns: Bool
  @State private var invite: OpenedInvite?

  init() {
    // Read at once, so the tabs and the welcome do not swap as it loads.
    @Dependency(\.defaultDatabase) var database
    let has = (try? database.read { try HasPatternsRequest().fetch($0) }) ?? false
    _hasPatterns = Fetch(wrappedValue: has, HasPatternsRequest(), animation: .default)
  }

  private var showsTabs: Bool { done || hasPatterns }

  var body: some View {
    Group {
      if let erasing = session.erasing {
        ErasingScreen(erasing: erasing) { session.eraseAgain() }
      } else if let ended = session.ended {
        SessionEndedScreen(ended: ended, tryAgain: session.tryAgain) {
          // As after ログアウト: the device starts as a new one does.
          FirstRun.again()
          session.startAfresh()
        }
      } else if showsTabs {
        // Made anew for each stretch of the account, so no page of the
        // user before stays open, whatever page it is, and the place it
        // holds is held anew (OpenPlaceSocket).
        RootView(invite: $invite)
          .id(session.generation)
      } else {
        Onboarding()
      }
    }
    .background(WindowTint(color: colors.accentDefault))
    .onChange(of: hasPatterns, initial: true) { _, has in
      if has { $done.withLock { $0 = true } }
    }
    // RootView holds the sockets of the places shown; はじめの設定 replacing
    // it (after signing out or deleting the account) lets go of them here,
    // as RootView is gone.
    .onChange(of: showsTabs) { _, tabs in
      if !tabs { openPlace.want([]) }
    }

    .onOpenURL { url in
      if let code = openedInviteCode(of: url) {
        invite = OpenedInvite(code: code)
      } else {
        openPlaceLink(url)
      }
    }
  }
}

/// Opens a day or a group a widget's link, a control or a shortcut names
/// (spec/widgets.md, Opening the app).
func openPlaceLink(_ url: URL) {
  if let day = openedDay(of: url) {
    OpenedDay.shared.calendar = openedCalendar(of: url)
    OpenedDay.shared.day = day
  } else if let link = openedGroup(of: url) {
    OpenedGroup.shared.link = link
  }
}

/// Where はじめの設定 is, past its welcome, or the questions of a calendar
/// of shifts just added.
enum OnboardingStep: Hashable {
  case login, kind, roster, rotation
  /// The patterns to use, the kind of work's to start with.
  case patterns(JobTemplate)
  /// The order, typed with the patterns chosen.
  case order(JobTemplate, [PatternID])
  /// A roster's work, with the patterns chosen: the period its shifts
  /// are handed out for, then the day one starting mid-month starts on.
  case period([PatternID])
  case periodDay([PatternID])
}

/// はじめの設定: each step pushed as a page, the system's back going a
/// question back.
struct Onboarding: View {
  @State private var path: [OnboardingStep] = []
  /// Starting over after deleting the account, which is said first.
  @Shared(.accountDeleted) private var deleted

  var body: some View {
    NavigationStack(path: $path) {
      WelcomeStep {
        path.append(.kind)
      } onLogin: {
        path.append(.login)
      }
      // Each step within the readable width, as on a phone.
      .readableWidth()
      .toolbarVisibility(.hidden, for: .navigationBar)
      .alert("アカウントを削除しました", isPresented: Binding($deleted)) {
        Button("OK", role: .cancel) {}
      }
      .navigationDestination(for: OnboardingStep.self) { step in
        Group {
          if step == .login {
            LoginStep {
              // An account with nothing in it yet: on with the questions.
              path = [.kind]
            }
          } else {
            // The account's first calendar, the device's pages with it.
            JobQuestions(path: $path, step: step, calendar: .first)
          }
        }
        .readableWidth()
      }
    }
  }
}

/// The calendar a job is begun in: the account's first, or a calendar of
/// shifts made with it, by its name, so one left before its job is
/// answered is never made.
enum JobCalendar: Hashable {
  case first
  case new(named: String)
}

/// はじめの設定's questions from 仕事の種類 on, the page of `step` in a
/// stack `path` holds: the job they set up begins in `calendar`, and a
/// roster's work sets the period its shifts come for as that calendar's,
/// changed after in its カレンダーの設定.
struct JobQuestions: View {
  @Environment(\.write) private var write
  @Environment(Settings.self) private var settings
  /// The person's calendars, the first of which はじめの設定 sets up.
  @Fetch(CalendarsRequest()) private var listed = ListedCalendars.unread
  @Binding var path: [OnboardingStep]
  let step: OnboardingStep
  let calendar: JobCalendar
  /// Said once the job is kept, with the calendar it is in.
  var onBegun: (CalendarID) -> Void = { _ in }

  var body: some View {
    switch step {
    case .login:
      EmptyView()
    case .kind:
      KindStep { path.append($0) }
    case .roster:
      TemplateStep(title: "近い働き方を選んでください", templates: ReadyPatterns.rosterTemplates) {
        path.append(.patterns($0))
      }
    case .rotation:
      TemplateStep(title: "近い働き方を選んでください", templates: ReadyPatterns.rotationTemplates) {
        path.append(.patterns($0))
      }
    case .patterns(let template):
      PatternsStep(template: template) { choose(template, patterns: $0) }
    case .order(let template, let patterns):
      OrderStep(template: template, patternIDs: patterns) { sequence, anchor in
        start(patterns, sequence: sequence, anchor: anchor)
      }
    case .period(let patterns):
      PeriodStep {
        start(patterns, sequence: [], anchor: .today, period: 1)
      } onMidMonth: {
        path.append(.periodDay(patterns))
      }
    case .periodDay(let patterns):
      PeriodDayStep(action: "はじめる", initial: firstPick) { day in
        start(patterns, sequence: [], anchor: .today, period: day)
      }
    }
  }

  /// The day a period starting mid-month is first picked as: the first
  /// calendar's own while it starts mid-month, else
  /// `PeriodQuestion.firstPick`, as a calendar just added starts.
  private var firstPick: Int {
    switch calendar {
    case .first:
      listed.own.first.map { $0.period(account: settings.device.period) }
        .flatMap { $0.byPeriod ? $0.start : nil } ?? PeriodQuestion.firstPick
    case .new: PeriodQuestion.firstPick
    }
  }

  /// The patterns chosen: a weekly order ends the questions, an order
  /// goes on to its first day, and a roster's work to its period.
  private func choose(_ template: JobTemplate, patterns: [PatternID]) {
    if let sequence = template.sequence, template.weekly {
      // A week starts on Sunday: its order lines up with the weekdays.
      let month = Day.today.firstOfMonth
      start(patterns, sequence: sequence, anchor: month.adding(days: -month.weekday))
    } else if template.sequence != nil {
      path.append(.order(template, patterns))
    } else {
      path.append(.period(patterns))
    }
  }

  /// The patterns chosen become the calendar's and the order repeats; a
  /// roster's work sets the calendar's シフトの期間, the day `period` its
  /// pages start on, in the same write, as 新しい仕事にする does.
  private func start(
    _ patternIDs: [PatternID], sequence: [PatternID], anchor: Day, period: Int? = nil
  ) {
    let incoming = readyPatterns(patternIDs)
    let now = Int64(Date.now.timeIntervalSince1970 * 1000)
    var begun: CalendarID?
    let kept = write { db in
      // A new account's one calendar, the first of the order, its period
      // set as answered; else one made now with its own, the answer or
      // the month where none is asked, together with its job.
      let calendar: CalendarID
      switch self.calendar {
      case .first:
        calendar = try OwnValues.calendars(in: db).first?.id ?? ""
        if let period {
          try OwnValues.setPeriod(period, of: calendar, now: now, in: db)
        }
      case .new(let name):
        calendar = try OwnValues.makeCalendar(
          named: name, plans: nil, periodStart: period ?? 1, now: now, in: db)
      }
      try OwnValues.begin(
        with: incoming, sequence: sequence, anchor: anchor, today: .today,
        holidayCountry: HolidayCountry.current, of: calendar, now: now, in: db)
      begun = calendar
    }
    guard kept, let begun else { return }
    ReminderOffer.setUpOrder(sequence)
    onBegun(begun)
  }
}

// MARK: Steps

/// The app icon's poodle, just the drawing, over the name it gives and
/// what the app is for; はじめる at the foot, in reach of the thumb.
private struct WelcomeStep: View {
  @Environment(\.themeColors) private var colors
  let onStart: () -> Void
  let onLogin: () -> Void

  var body: some View {
    VStack(spacing: 4) {
      VStack(spacing: 12) {
        Image("WelcomePoodle")
          .resizable()
          .frame(width: 200, height: 200)
          .padding(.top, -24)
          .padding(.bottom, -20)
          .accessibilityHidden(true)
        Text("ポチカル")
          .font(.title.bold())
          .foregroundStyle(colors.textPrimary)
          .padding(.top, 8)
        // Each phrase stays whole, so the line breaks after the comma.
        Text("シフトをポチッと入れて、\n家族や友達と見せ合えるカレンダーです。")
          .font(.body)
          .lineSpacing(6)
          .foregroundStyle(colors.textTertiary)
      }
      .multilineTextAlignment(.center)
      .frame(maxHeight: .infinity)
      .padding(.horizontal, 12)

      Button(action: onStart) {
        Text("はじめる")
          .font(.headline)
          .frame(maxWidth: .infinity, minHeight: Metrics.control)
      }
      .buttonStyle(.borderedProminent)
      .buttonBorderShape(.capsule)
      .tint(colors.accentFill)
      .foregroundStyle(colors.accentOnFill)
      Button(action: onLogin) {
        Text("アカウントをお持ちの方はログイン")
          .font(.subheadline)
          .frame(maxWidth: .infinity, minHeight: Metrics.touch)
      }
      .foregroundStyle(colors.accentDefault)
    }
    .padding(.horizontal, 20)
    .padding(.bottom, 12)
    .background(colors.backgroundBase)
  }
}

/// For someone moving to a new phone: signing in brings their data back
/// instead of answering the questions again.
private struct LoginStep: View {
  @Environment(\.themeColors) private var colors
  @Environment(AccountSession.self) private var session
  @Dependency(\.defaultDatabase) private var database
  /// Told when the account signed in to holds nothing yet.
  let onEmpty: () -> Void

  var body: some View {
    StepPage(
      title: "アカウントでログイン",
      description: "前の端末で使っていたシフトとグループを、そのまま戻します。",
      footnote: "はじめて使うときは、戻って「はじめる」から始めてください。"
    ) {
      SignInButtons { _, how in
        // The account's data comes in, and its patterns end the first
        // run; one that brought none goes on with the questions.
        if how == .switched {
          await session.catchUp(within: .seconds(10))
        }
        let has = (try? await database.read { try HasPatternsRequest().fetch($0) }) ?? false
        if !has { onEmpty() }
      }
    }
  }
}

/// The one question that tells ways of working apart: whether shifts
/// repeat, yes first, as the answer that sets up more (spec/shift-patterns.md,
/// Repeating orders).
private struct KindStep: View {
  let onPick: (OnboardingStep) -> Void

  var body: some View {
    StepPage(
      title: "シフトに繰り返しはありますか？",
      description: "繰り返しがあっても、違う日だけあとから変えられます。",
      footnote: "あとから設定で変えられます。"
    ) {
      OptionCard(icon: "🔁", title: "繰り返しがある", note: "当番・非番、工場の交代勤務、平日勤務など") {
        onPick(.rotation)
      }
      OptionCard(icon: "📋", title: "繰り返しはない", note: "勤務表やシフト表で、その都度決まる") {
        onPick(.roster)
      }
    }
  }
}

private struct TemplateStep: View {
  let title: String
  let templates: [JobTemplate]
  let onChoose: (JobTemplate) -> Void

  var body: some View {
    StepPage(title: title, description: "近いもので大丈夫です。次の画面で足したり外したりできます。") {
      ForEach(templates) { template in
        OptionCard(title: template.title, note: template.note) {
          onChoose(template)
        } more: {
          // An order's days, or the keys a roster's work gives.
          if let sequence = template.sequence, !template.custom {
            SequenceTiles(sequence: sequence, patterns: readyByID, weekly: template.weekly)
              .padding(.top, 4)
          } else if !template.custom {
            KeysPreview(patternIDs: template.patternIDs, patterns: readyByID)
              .padding(.top, 4)
          }
        }
      }
    }
  }
}

/// The patterns to use, the kind of work's own already picked, with the
/// button on kept at the foot over the chips, in reach however many: 次へ
/// when an order or the period is asked next, else はじめる.
private struct PatternsStep: View {
  let template: JobTemplate
  let onNext: ([PatternID]) -> Void
  @State private var picked: Set<PatternID>

  init(template: JobTemplate, onNext: @escaping ([PatternID]) -> Void) {
    self.template = template
    self.onNext = onNext
    _picked = State(initialValue: Set(template.patternIDs))
  }

  var body: some View {
    StepPage(
      title: patternsQuestion(template).title,
      description: patternsQuestion(template).description
    ) {
      ReadyPatternChips(picked: $picked, needed: template.needed)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .safeAreaInset(edge: .bottom) {
      Button {
        onNext(chosenPatterns(picked))
      } label: {
        Text(template.asksMore ? "次へ" : "はじめる").frame(maxWidth: .infinity)
      }
      .mainButton()
      .disabled(picked.isEmpty)
      .padding(.horizontal, 20)
      .padding(.bottom, 12)
    }
  }
}

/// The order on the calendar, filling the screen: a kind of work's own,
/// from this month's 1st, or one typed from nothing; either typed over,
/// and the day pressed moves where it starts. A first run's covers every
/// day, and 完了 asks nothing, as no day is there yet.
private struct OrderStep: View {
  @Environment(\.themeColors) private var colors
  let template: JobTemplate
  let patternIDs: [PatternID]
  /// 完了: the order typed and its first day.
  let onDone: ([PatternID], Day) -> Void
  @State private var sequence: [PatternID]
  @State private var anchor = Day.today.firstOfMonth

  init(template: JobTemplate, patternIDs: [PatternID], onDone: @escaping ([PatternID], Day) -> Void) {
    self.template = template
    self.patternIDs = patternIDs
    self.onDone = onDone
    _sequence = State(initialValue: template.sequence ?? [])
  }

  var body: some View {
    let first = template.sequence?.first.flatMap { readyByID[$0]?.name }
    RepeatCalendar(
      sequence: $sequence, anchor: $anchor, cover: .always,
      patterns: patternIDs.compactMap { readyByID[$0] },
      holidayCountry: HolidayCountry.current
    )
    .background(colors.backgroundBase)
    .navigationTitle(template.custom || first == nil ? "並びを入れる" : "「\(first ?? "")」の日を押す")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .confirmationAction) {
        Button("完了", systemImage: "checkmark", role: .confirm) {
          onDone(sequence, anchor)
        }
        .disabled(sequence.isEmpty)
      }
    }
  }
}

/// The period a roster's shifts are handed out for, which becomes the
/// calendar's page (spec/shift-patterns.md, Changing jobs): by the month
/// first, as most people's come, starting in one tap.
private struct PeriodStep: View {
  let onMonth: () -> Void
  let onMidMonth: () -> Void

  var body: some View {
    StepPage(title: PeriodQuestion.title, description: PeriodQuestion.description) {
      OptionCard(
        icon: PeriodQuestion.month.icon, title: PeriodQuestion.month.title,
        note: PeriodQuestion.month.note, action: onMonth)
      OptionCard(
        icon: PeriodQuestion.midMonth.icon, title: PeriodQuestion.midMonth.title,
        note: PeriodQuestion.midMonth.note, action: onMidMonth)
    }
  }
}

/// The day a period starting mid-month starts on, with はじめる at the
/// foot.
private struct PeriodDayStep: View {
  let action: String
  let onStart: (Int) -> Void
  @State private var start: Int

  init(action: String, initial: Int, onStart: @escaping (Int) -> Void) {
    self.action = action
    self.onStart = onStart
    _start = State(initialValue: initial)
  }

  var body: some View {
    StepPage(title: PeriodQuestion.dayTitle, description: PeriodQuestion.dayDescription) {
      PeriodDayPicker(start: $start)
    }
    .safeAreaInset(edge: .bottom) {
      Button {
        onStart(start)
      } label: {
        Text(action).frame(maxWidth: .infinity)
      }
      .mainButton()
      .padding(.horizontal, 20)
      .padding(.bottom, 12)
    }
  }
}

// MARK: Pieces

/// A step: a heading with what it asks, its answers, and a note at the
/// foot.
private struct StepPage<Content: View>: View {
  @Environment(\.themeColors) private var colors
  let title: String
  let description: String
  var footnote: String?
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        VStack(alignment: .leading, spacing: 8) {
          Text(title)
            .font(.title2.weight(.semibold))
            .foregroundStyle(colors.textPrimary)
          Text(description)
            .font(.subheadline)
            .foregroundStyle(colors.textTertiary)
        }
        VStack(spacing: 12) {
          content
        }
      }
      .padding(.horizontal, 20)
      .padding(.top, 8)
      .padding(.bottom, 20)
    }
    .safeAreaInset(edge: .bottom) {
      if let footnote {
        Text(footnote)
          .font(.caption)
          .foregroundStyle(colors.textQuaternary)
          .multilineTextAlignment(.center)
          .frame(maxWidth: .infinity)
          .padding(.horizontal, 20)
          .padding(.bottom, 12)
      }
    }
    .background(colors.backgroundBase)
    .navigationBarTitleDisplayMode(.inline)
  }
}

/// An answer as a large card (/design's OptionCard): its mark, what it
/// is with a note under it, more under that, and an arrow.
private struct OptionCard<More: View>: View {
  @Environment(\.themeColors) private var colors
  var icon: String?
  let title: String
  let note: String
  let action: () -> Void
  @ViewBuilder var more: More

  var body: some View {
    Button(action: action) {
      HStack(spacing: 12) {
        if let icon {
          Text(icon).font(.system(size: 28)).accessibilityHidden(true)
        }
        VStack(alignment: .leading, spacing: 4) {
          Text(title).font(.headline).foregroundStyle(colors.textPrimary)
          Text(note).font(.caption).foregroundStyle(colors.textTertiary)
          more
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        Image(systemName: "chevron.right")
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(colors.textQuaternary)
      }
      .padding(16)
      .frame(minHeight: 72)
      .background(colors.backgroundCard, in: RoundedRectangle(cornerRadius: Radius.xxl))
      .overlay(RoundedRectangle(cornerRadius: Radius.xxl).strokeBorder(colors.borderDefault))
      .contentShape(.rect(cornerRadius: Radius.xxl))
    }
    .buttonStyle(.plain)
  }
}

extension OptionCard where More == EmptyView {
  init(icon: String? = nil, title: String, note: String, action: @escaping () -> Void) {
    self.init(icon: icon, title: title, note: note, action: action) { EmptyView() }
  }
}

/// The テーマ's accent as the window's tint, the way UIKit tints an app:
/// what is on the screens takes it as their accent and the bars fill their
/// prominent buttons with it, while the bars' other buttons and the menus
/// stay in the label color, as iOS 26 draws them (spec/chat.md, The chat's
/// page). A SwiftUI tint over the screens would reach those too.
private struct WindowTint: UIViewRepresentable {
  let color: Color

  func makeUIView(context: Context) -> TintingView { TintingView() }

  func updateUIView(_ view: TintingView, context: Context) {
    view.tint = UIColor(color)
  }

  final class TintingView: UIView {
    var tint: UIColor? {
      didSet { window?.tintColor = tint }
    }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      window?.tintColor = tint
    }
  }
}
