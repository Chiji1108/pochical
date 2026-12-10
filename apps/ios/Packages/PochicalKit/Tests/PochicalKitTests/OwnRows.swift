import SQLiteData

@testable import PochicalKit

extension DayRow {
  /// The rows of one of the person's own calendars, as kept.
  static func of(_ calendar: String) -> Where<DayRow> {
    Self.where { $0.calendarID.eq(calendar) }
  }
}

extension PatternRow {
  static func of(_ calendar: String) -> Where<PatternRow> {
    Self.where { $0.calendarID.eq(calendar) }
  }
}
