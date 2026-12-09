import PochicalDesign

// What a calendar's blank day means (spec/shift-patterns.md, What a blank
// day means; spec/vectors/blanks.json): a day that shows no shift is not
// entered yet, a day off, or nothing, by the calendar's `Calendar.blanks`
// and where the day lies. Nothing is written to the days.

/// What a day that shows no shift is, and what a calendar's blank days
/// mean.
public enum Blank: String, Hashable, Sendable {
  /// 未入力: not entered yet, the default.
  case unentered
  /// 休み: a day off.
  case off
  /// 何もない: a calendar of plans' day with nothing on it.
  case nothing
}

/// What the person has entered: from the first day that shows a shift to
/// the last, which is nil while the last order repeats on without end
/// (spec/vectors/blanks.json, stretch).
public struct Stretch: Hashable, Sendable {
  public var first: Day
  public var last: Day?

  public init(first: Day, last: Day?) {
    self.first = first
    self.last = last
  }

  public func contains(_ day: Day) -> Bool {
    day >= first && last.map { day <= $0 } ?? true
  }
}

/// A calendar's blank days as they read: what they mean, and the stretch
/// that decides which are off under 休み.
public struct BlankDays: Hashable, Sendable {
  /// As before calendars: every blank day not entered yet.
  public static let unentered = BlankDays(blanks: .unentered, stretch: nil)

  public var blanks: Blank
  public var stretch: Stretch?

  public init(blanks: Blank, stretch: Stretch?) {
    self.blanks = blanks
    self.stretch = stretch
  }

  /// What a day that shows no shift is.
  public func blank(on day: Day) -> Blank {
    switch blanks {
    case .unentered: .unentered
    case .nothing: .nothing
    case .off: stretch?.contains(day) == true ? .off : .unentered
    }
  }

  /// Whether a day is off: by its pattern, else by its blank; never in a
  /// calendar of plans.
  public func isOff(_ pattern: Pattern?, on day: Day) -> Bool {
    guard blanks != .nothing else { return false }
    return pattern.map(\.countsAsOff) ?? (blank(on: day) == .off)
  }
}

/// The stretch of a calendar's days, `shown` each day that shows a shift
/// as far as one could, and `endless` when its last order repeats on.
/// None while nothing shows.
func stretch(shown: some Collection<Day>, endless: Bool) -> Stretch? {
  guard let first = shown.min() else { return nil }
  return Stretch(first: first, last: endless ? nil : shown.max())
}

extension BlankDays {
  /// A calendar's blank days, `blanks` meaning, with the stretch of its
  /// `own` days and repeating `orders`, `known` its patterns' ids: the
  /// person's own calendar and a member's as a group holds it alike
  /// (spec/shift-patterns.md, What a blank day means). Only 休み reads the
  /// stretch.
  init(
    _ blanks: Blank, own: [Day: OwnDay], orders: [RepeatOrder], known: Set<PatternID>
  ) {
    self.init(
      blanks: blanks,
      stretch: blanks == .off ? enteredStretch(own: own, orders: orders, known: known) : nil)
  }
}

/// What has been entered (spec/vectors/blanks.json, stretch): the days
/// that show a shift, worked out from the earliest day kept or order's
/// start until the orders have each shown their sequence past the last of
/// them, a sequence that shows a shift past every own day repeating on
/// without end.
func enteredStretch(own: [Day: OwnDay], orders: [RepeatOrder], known: Set<PatternID>)
  -> Stretch?
{
  let starts = Set(own.keys).union(orders.map(\.start))
  guard let from = starts.min(), let latest = starts.max() else { return nil }
  let last = orders.max { $0.start < $1.start }
  // A week past a sequence covers the holidays a sequence's shift gives way to.
  let through = latest.adding(days: (last?.sequence.count ?? 0) + 7)
  let endless = last?.sequence.contains(where: known.contains) == true
  let planned = plannedShifts(orders: orders, known: known, from: from, through: through)
  return stretch(shown: shownDays(own: own, planned: planned, known: known).keys, endless: endless)
}

extension Blank {
  /// A blank day in a member's or a day's words: 未入力, 休み, or nothing
  /// for a calendar of plans' day (spec/calendar.md, Days left blank).
  public var words: String? {
    switch self {
    case .unentered: "未入力"
    case .off: "休み"
    case .nothing: nil
    }
  }
}

/// What 今月のお休み and 今月の内訳 count on a page (spec/calendar.md, The
/// month; spec/vectors/month.json and blanks.json, summary): each
/// pattern's days in the patterns' order, archived ones too, and the page's
/// blank days, by what they mean.
public struct PageSummary: Equatable, Sendable {
  /// Days whose pattern counts as off and blank days off; nil in a
  /// calendar of plans.
  public let daysOff: Int?
  /// A calendar of plans' days that show one (今月の予定); nil otherwise.
  public let plans: Int?
  public let counts: [(pattern: PatternID, days: Int)]
  /// Blank days off (入れていない日（休み）).
  public let blankOff: Int
  /// Blank days not entered yet (未入力).
  public let unfilled: Int

  /// The page's counts, `shown` each day's shift by date.
  public init(
    page: Period, shown: [Day: PatternID], patterns: [Pattern], blanks: BlankDays = .unentered
  ) {
    let onPage = shown.filter { page.contains($0.key) }.values
    let off = Set(patterns.filter(\.countsAsOff).map(\.id))
    let blankDays = page.days.filter { shown[$0] == nil }.map(blanks.blank(on:))
    counts = patterns.map { pattern in (pattern.id, onPage.count { $0 == pattern.id }) }
    blankOff = blankDays.count { $0 == .off }
    unfilled = blankDays.count { $0 == .unentered }
    if blanks.blanks == .nothing {
      daysOff = nil
      plans = onPage.count
    } else {
      daysOff = onPage.count { off.contains($0) } + blankOff
      plans = nil
    }
  }

  public static func == (lhs: PageSummary, rhs: PageSummary) -> Bool {
    lhs.daysOff == rhs.daysOff && lhs.plans == rhs.plans && lhs.blankOff == rhs.blankOff
      && lhs.unfilled == rhs.unfilled
      && lhs.counts.map(\.pattern) == rhs.counts.map(\.pattern)
      && lhs.counts.map(\.days) == rhs.counts.map(\.days)
  }
}
