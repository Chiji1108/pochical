/// Days everyone in a group is off (みんな休み, spec/shift-patterns.md),
/// from each member's day: true where it is a day off (a blank day off
/// among them), false where it is a work day, nil where they have not
/// entered it
/// (spec/vectors/together.json).
public enum Together {
  /// Everyone is off. A day someone has not entered never counts, since
  /// nobody knows yet.
  public static func allOff(_ days: [Bool?]) -> Bool {
    days.allSatisfy { $0 == true }
  }

  /// Everyone may yet be off: no one who has entered the day works, but
  /// someone has not entered it.
  public static func mayAllBeOff(_ days: [Bool?]) -> Bool {
    days.contains(nil) && days.allSatisfy { $0 != false }
  }

  /// The days from `from` through `through` everyone is off, and whether
  /// some other day may yet be one.
  public static func days(_ members: [[Day: Bool]], from: Day, through: Day) -> (
    days: [Day], unsure: Bool
  ) {
    var together: [Day] = []
    var unsure = false
    var day = from
    while day <= through {
      let offs = members.map { $0[day] }
      if allOff(offs) {
        together.append(day)
      } else if mayAllBeOff(offs) {
        unsure = true
      }
      day = day.adding(days: 1)
    }
    return (together, unsure)
  }
}

extension Together {
  /// Whose days count toward みんな休み: everyone but a member whose
  /// calendar is one of plans, whose days neither make one nor stop one
  /// (spec/shift-patterns.md, Days everyone is off).
  public static func counted(_ members: [GroupMember]) -> [GroupMember] {
    members.filter { $0.calendar.blanks.blanks != .nothing }
  }

  /// みんな休み in a group from `from` through `through`, and whether some
  /// other day may yet be one: none with fewer than two members counted,
  /// as one person's days off are not shared ones (spec/shift-patterns.md,
  /// Days everyone is off; Android's groupDays).
  public static func days(of members: [GroupMember], from: Day, through: Day) -> (
    days: [Day], unsure: Bool
  ) {
    let counted = counted(members)
    guard counted.count > 1 else { return ([], false) }
    return days(
      counted.map { $0.calendar.offDays(from: from, through: through) }, from: from,
      through: through)
  }

  /// Whether `day` is みんな休み in a group.
  public static func allOff(_ members: [GroupMember], on day: Day) -> Bool {
    !days(of: members, from: day, through: day).days.isEmpty
  }
}
