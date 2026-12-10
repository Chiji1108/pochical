/// The days a month's page shows, a week to a row from `weekStart` (0 for
/// Sunday through 6 for Saturday): whole weeks covering the month, with
/// the days of the months around it filling the first and last.
public func monthWeeks(_ month: Day, weekStart: Int) -> [[Day]] {
  Period(of: month, start: 1).weeks(weekStart: weekStart)
}

/// One of the person's calendars as the device holds it: its days,
/// patterns, repeating orders and what its blank days mean, and the
/// coworkers its days note, with the memos of the dates, which are of no
/// calendar, read from the tables that show them.
public struct OwnCalendar: Hashable, Sendable {
  /// Nothing entered: no days, patterns, orders or coworkers.
  public static let empty = OwnCalendar(days: [], patterns: [], patternOrder: [], orders: [])

  /// The patterns in their order.
  public let patterns: [Pattern]
  public let patternsByID: [PatternID: Pattern]
  /// The coworkers in their order, as `ordered(_:by:)` has it.
  public let coworkers: [Coworker]
  let own: [Day: OwnDay]
  /// The dates' memos, the same in every calendar of the person's
  /// (spec/shift-patterns.md, A day's memo).
  let notes: [Day: String]
  /// Its repeating orders, in their timeline's order.
  public let orders: [RepeatOrder]
  /// What its blank days are, the stretch worked out from the days it
  /// was made with.
  public let blanks: BlankDays

  public init(
    days: [DayRow], patterns: [PatternRow], patternOrder: [PatternOrderRow],
    orders: [RepeatOrderRow], coworkers: [Coworker] = [], notes: [Day: String] = [:],
    blanks: Blank = .unentered
  ) {
    var own: [Day: OwnDay] = [:]
    for row in days {
      if let day = Day(row.date) {
        own[day] = row.ownDay
      }
    }
    self.own = own
    self.notes = notes
    self.patterns = ordered(patterns, by: patternOrder)
    self.patternsByID = Dictionary(
      self.patterns.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    self.orders = orders.sorted { $0.position < $1.position }.compactMap(\.order)
    self.coworkers = coworkers
    self.blanks = BlankDays(
      blanks, own: own, orders: self.orders, known: Set(self.patternsByID.keys))
  }

  /// Its patterns alone, with no days, orders or coworkers: what a preview
  /// of the look draws from, no memo of the person's showing in it.
  public var patternsAlone: OwnCalendar {
    OwnCalendar(patterns: patterns)
  }

  private init(patterns: [Pattern]) {
    own = [:]
    notes = [:]
    self.patterns = patterns
    patternsByID = Dictionary(patterns.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    orders = []
    coworkers = []
    blanks = .unentered
  }

  /// Every day from `from` through `through` that shows a shift: its own,
  /// else its order's (spec/shift-patterns.md, Repeating orders).
  public func shown(from: Day, through: Day) -> [Day: DayEntry] {
    let own = own.filter { $0.key >= from && $0.key <= through }
    return shownDays(
      own: own, planned: planned(from: from, through: through), known: Set(patternsByID.keys))
  }

  /// The date's memo, whether the day has a shift or not.
  public func note(on day: Day) -> String? {
    notes[day]
  }

  /// Each day's shift by the orders alone, from `from` through `through`.
  func planned(from: Day, through: Day) -> [Day: PatternID] {
    plannedShifts(orders: orders, known: Set(patternsByID.keys), from: from, through: through)
  }
}

extension OwnCalendar {
  /// What the page counts.
  public func summary(of page: Period) -> PageSummary {
    PageSummary(
      page: page, shown: shown(from: page.first, through: page.last).mapValues(\.shift),
      patterns: patterns, blanks: blanks)
  }
}

/// Where ポチポチ入力 starts on a page: its first day without a shift in
/// `days`, else its first day (spec/calendar.md).
public func firstBlankDay(in page: Period, days: [Day: DayEntry]) -> Day {
  page.days.first { days[$0] == nil } ?? page.first
}
