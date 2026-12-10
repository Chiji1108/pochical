import Testing

@testable import PochicalKit

struct TogetherVectors: Decodable, Sendable {
  struct Case: VectorCase {
    struct Member: Decodable, Sendable {
      let blanks: String?
      let days: [String: String]
    }

    struct Expected: Decodable, Sendable {
      let days: [String]
      let unsure: Bool
    }

    let name: String
    let members: [Member]
    let from: String
    let to: String
    let expected: Expected
  }

  let together: [Case]
}

/// The vectors' two patterns, one off and one not.
private let togetherPatterns = [
  Pattern(id: "off", name: "休み", emoji: "", symbol: "休", icon: "", color: 0, countsAsOff: true),
  Pattern(id: "work", name: "日勤", emoji: "", symbol: "日", icon: "", color: 0, countsAsOff: false),
]

@Test(arguments: try vectors("together", as: TogetherVectors.self).together)
func daysEveryoneIsOff(_ vector: TogetherVectors.Case) throws {
  // Each member as a group holds them, their stretch from their days.
  let members = vector.members.enumerated().map { index, member in
    let blanks: Blank =
      switch member.blanks {
      case "off": .off
      case "none": .nothing
      default: .unentered
      }
    return GroupMember(
      userID: "\(index)", name: "\(index)",
      calendars: [
        MemberCalendar(
          id: "", name: nil, patterns: togetherPatterns,
          days: Dictionary(
            uniqueKeysWithValues: member.days.compactMap { date, kind in
              Day(date).map { ($0, kind) }
            }),
          blanks: blanks)
      ])
  }
  let from = try #require(Day(vector.from))
  let through = try #require(Day(vector.to))
  // The vectors count a group of one too, which a group's screens do not.
  let result = Together.days(
    Together.counted(members).map { $0.offDays(from: from, through: through) },
    from: from, through: through)
  #expect(result.days.map(\.key) == vector.expected.days)
  #expect(result.unsure == vector.expected.unsure)
}

@Test func aGroupOfOneHasNoDaysEveryoneIsOff() throws {
  let off = Pattern(
    id: "off", name: "休み", emoji: "🌿", symbol: "休", icon: "leaf", color: 0, countsAsOff: true)
  let day = try #require(Day("2026-11-01"))
  let next = day.adding(days: 1)
  // Off on the 1st; the 2nd not entered.
  let member = { (id: String) in
    GroupMember(
      userID: id, name: id,
      calendars: [MemberCalendar(id: "", name: nil, patterns: [off], days: [day: "off"])])
  }
  let alone = Together.days(of: [member("aya")], from: day, through: next)
  #expect(alone.days.isEmpty)
  #expect(!alone.unsure)
  let two = Together.days(of: [member("aya"), member("ken")], from: day, through: next)
  #expect(two.days == [day])
  #expect(two.unsure)
}

/// Someone who shows two jobs is off when both are, at work when one is
/// whatever the other leaves open, and not entered while only the other
/// says they are off; a calendar of plans beside them is not read.
@Test func someoneIsOffWhenEveryCalendarOfShiftsTheyShowIs() throws {
  let first = try #require(Day("2026-11-01"))
  let days = (0..<4).map { first.adding(days: $0) }
  let member = GroupMember(
    userID: "aya", name: "あや",
    calendars: [
      MemberCalendar(
        id: "", name: nil, patterns: togetherPatterns,
        days: [days[0]: "off", days[1]: "off", days[2]: "work", days[3]: "off"]),
      MemberCalendar(
        id: "baito", name: "カフェ", patterns: togetherPatterns,
        days: [days[0]: "off", days[1]: "work"]),
      MemberCalendar(
        id: "oshi", name: "推し活", patterns: togetherPatterns, days: [days[0]: "work"],
        blanks: .nothing),
    ])
  #expect(
    member.offDays(from: days[0], through: days[3])
      == [days[0]: true, days[1]: false, days[2]: false])
  // Their two rows of shifts are one member's: no day off is shared.
  #expect(Together.days(of: [member], from: days[0], through: days[3]) == ([], false))
}

/// Someone who shows plans alone, or nothing, makes no みんな休み and is
/// waited on for nothing.
@Test func someoneWhoShowsNoShiftsIsLeftOut() throws {
  let day = try #require(Day("2026-11-01"))
  let off = { (id: String) in
    GroupMember(
      userID: id, name: id,
      calendars: [
        MemberCalendar(id: "", name: nil, patterns: togetherPatterns, days: [day: "off"])
      ])
  }
  let plans = GroupMember(
    userID: "plans", name: "plans",
    calendars: [
      MemberCalendar(
        id: "oshi", name: "推し活", patterns: togetherPatterns, days: [day: "work"], blanks: .nothing)
    ])
  let looks = GroupMember(userID: "looks", name: "looks", calendars: [])
  #expect(Together.allOff([off("aya"), plans, off("ken"), looks], on: day))
  #expect(Together.days(of: [off("aya"), plans, looks], from: day, through: day) == ([], false))
  #expect([plans, looks].rows.map(\.name) == ["推し活"])
}

/// A group no one shows a calendar is told from one whose members are not
/// read yet.
@Test func aGroupNoOneShowsACalendarHasNoRows() {
  let calendar = MemberCalendar(id: "", name: nil, patterns: [], days: [:])
  let looks = GroupMember(userID: "a", name: "あや", calendars: [])
  let shows = GroupMember(userID: "b", name: "みき", calendars: [calendar])
  #expect([looks].showNoCalendar)
  #expect(![looks, shows].showNoCalendar)
  #expect(![GroupMember]().showNoCalendar)
}
