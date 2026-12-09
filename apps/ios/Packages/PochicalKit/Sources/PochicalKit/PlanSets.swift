/// A ready-made set of plans (spec/calendar.md, Calendars): a calendar of
/// plans starts with the one picked as it is made, its patterns then its
/// own to change as any, as a job's are for shifts. Its id is what the
/// calendar's `plan_set` keeps.
public struct PlanSet: Hashable, Sendable, Identifiable {
  public let id: String
  public let title: String
  /// What it holds, in a few words.
  public let note: String
  public let emoji: String
  public let patterns: [Pattern]

  /// The sets カレンダーを追加 offers, in its order: /design's
  /// (packages/prototype/src/lib/design-calendars.ts, planSets).
  public static let all = [
    PlanSet(
      id: "oshi", title: "推し活", note: "ライブ・配信・発売日・遠征", emoji: "🎤",
      patterns: [
        plan("live", "ライブ", "🎤", "ラ", "microphone", 6),
        plan("stream", "配信", "📺", "配", "videoCamera", 3),
        plan("event", "イベント", "🎫", "イ", "ticket", 5),
        plan("release", "発売日", "💿", "発", "music", 2),
        plan("lottery", "抽選", "🍀", "抽", "star", 4),
        plan("trip", "遠征", "✈️", "遠", "plane", 8),
        plan("birthday", "誕生日", "🎂", "誕", "cake", 9),
      ]),
    PlanSet(
      id: "hobby", title: "趣味・習いごと", note: "ジム・習いごと・練習・旅行", emoji: "🏃",
      patterns: [
        plan("gym", "ジム", "🏋️", "ジ", "dumbbell", 3),
        plan("yoga", "ヨガ", "🧘", "ヨ", "leaf", 4),
        plan("lesson", "習いごと", "🎨", "習", "palette", 6),
        plan("practice", "練習", "🏃", "練", "run", 2),
        plan("match", "試合", "🏆", "試", "trophy", 5),
        plan("travel", "旅行", "🧳", "旅", "suitcase", 8),
      ]),
    PlanSet(
      id: "life", title: "くらし", note: "通院・美容院・飲み会・記念日", emoji: "🏠",
      patterns: [
        plan("clinic", "通院", "🏥", "通", "hospital", 1),
        plan("salon", "美容院", "✂️", "美", "scissors", 6),
        plan("drinks", "飲み会", "🍻", "飲", "beer", 5),
        plan("date", "デート", "💕", "デ", "heart", 9),
        plan("anniversary", "記念日", "🎁", "記", "gift", 4),
        plan("errand", "用事", "📌", "用", "mapPin", 2),
      ]),
  ]
}

/// A plan: all day, never a day off.
private func plan(
  _ id: PatternID, _ name: String, _ emoji: String, _ symbol: String, _ icon: String, _ color: Int
) -> Pattern {
  Pattern(id: id, name: name, emoji: emoji, symbol: symbol, icon: icon, color: color)
}
