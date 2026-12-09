package app.pochical.kit

/**
 * A ready-made set of plans a calendar of plans starts with (spec/calendar.md, Calendars:
 * カレンダーを追加), as /design's planSets: its patterns put in as the calendar is made, then the
 * calendar's own to change as any. [id] is the key a calendar keeps (`Calendar.plan_set`).
 */
data class PlanSet(val id: String, val title: String, val note: String, val emoji: String, val patterns: List<PatternRow>) {
  companion object {
    /** 推し活, 趣味・習いごと and くらし, in the order カレンダーを追加 offers them. */
    val all: List<PlanSet> =
      listOf(
        PlanSet(
          "oshi",
          "推し活",
          "ライブ・配信・発売日・遠征",
          "🎤",
          listOf(
            plan("live", "ライブ", "🎤", "ラ", "microphone", 6),
            plan("stream", "配信", "📺", "配", "videoCamera", 3),
            plan("event", "イベント", "🎫", "イ", "ticket", 5),
            plan("release", "発売日", "💿", "発", "music", 2),
            plan("lottery", "抽選", "🍀", "抽", "star", 4),
            plan("trip", "遠征", "✈️", "遠", "plane", 8),
            plan("birthday", "誕生日", "🎂", "誕", "cake", 9),
          ),
        ),
        PlanSet(
          "hobby",
          "趣味・習いごと",
          "ジム・習いごと・練習・旅行",
          "🏃",
          listOf(
            plan("gym", "ジム", "🏋️", "ジ", "dumbbell", 3),
            plan("yoga", "ヨガ", "🧘", "ヨ", "leaf", 4),
            plan("lesson", "習いごと", "🎨", "習", "palette", 6),
            plan("practice", "練習", "🏃", "練", "run", 2),
            plan("match", "試合", "🏆", "試", "trophy", 5),
            plan("travel", "旅行", "🧳", "旅", "suitcase", 8),
          ),
        ),
        PlanSet(
          "life",
          "くらし",
          "通院・美容院・飲み会・記念日",
          "🏠",
          listOf(
            plan("clinic", "通院", "🏥", "通", "hospital", 1),
            plan("salon", "美容院", "✂️", "美", "scissors", 6),
            plan("drinks", "飲み会", "🍻", "飲", "beer", 5),
            plan("date", "デート", "💕", "デ", "heart", 9),
            plan("anniversary", "記念日", "🎁", "記", "gift", 4),
            plan("errand", "用事", "📌", "用", "mapPin", 2),
          ),
        ),
      )
  }
}

/** A plan: all day, never a day off. */
private fun plan(id: String, name: String, emoji: String, symbol: String, icon: String, color: Int) =
  PatternRow(id, name, emoji, symbol, icon, color, start = null, end = null, countsAsOff = false, nextDay = null, archived = false)
