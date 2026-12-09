// Code generated from design/ by `mise run gen`. Do not edit.

package app.pochical.design

/** A pattern Pochical offers ready-made (design/src/patterns.ts): a person's copy keeps its id. */
data class ReadyPattern(
  val id: String,
  val name: String,
  val emoji: String,
  val symbol: String,
  val icon: String,
  val color: Int,
  /** Start and end, "HH:MM"; none is all-day. */
  val time: Pair<String, String>?,
  val countsAsOff: Boolean,
  val nextDay: String?,
)

/** The shift patterns' shared data (design/src/patterns.ts, spec/shift-patterns.md). */
object ReadyPatterns {
  val all: List<ReadyPattern> = listOf(
    ReadyPattern(id = "after", name = "明け", emoji = "🌅", symbol = "明", icon = "sunHorizon", color = 3, time = null, countsAsOff = false, nextDay = null),
    ReadyPattern(id = "amOff", name = "午前休", emoji = "☕️", symbol = "前", icon = "coffee", color = 7, time = "13:00" to "18:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "compOff", name = "代休", emoji = "🌱", symbol = "代", icon = "pottedPlant", color = 10, time = null, countsAsOff = true, nextDay = null),
    ReadyPattern(id = "day", name = "日勤", emoji = "☀️", symbol = "日", icon = "sun", color = 1, time = "09:00" to "18:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "duty", name = "当番", emoji = "🚒", symbol = "当", icon = "siren", color = 4, time = "08:30" to "08:30", countsAsOff = false, nextDay = "offDuty"),
    ReadyPattern(id = "early", name = "早番", emoji = "🌤️", symbol = "早", icon = "cloudSun", color = 2, time = "07:00" to "16:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "evening", name = "夕勤", emoji = "🌆", symbol = "夕", icon = "sunHorizon", color = 2, time = "15:00" to "23:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "junya", name = "準夜", emoji = "🌜", symbol = "準", icon = "cloudMoon", color = 7, time = "16:30" to "01:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "late", name = "遅番", emoji = "🌇", symbol = "遅", icon = "cloudMoon", color = 4, time = "12:00" to "21:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "longDay", name = "長日勤", emoji = "🔆", symbol = "長", icon = "sun", color = 2, time = "08:30" to "21:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "middle", name = "中番", emoji = "🌞", symbol = "中", icon = "sun", color = 5, time = "10:00" to "19:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "midnight", name = "深夜", emoji = "🌛", symbol = "深", icon = "moonStar", color = 9, time = "00:00" to "08:30", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "night", name = "夜勤", emoji = "🌙", symbol = "夜", icon = "moon", color = 8, time = "16:30" to "09:30", countsAsOff = false, nextDay = "after"),
    ReadyPattern(id = "nightDuty", name = "当直", emoji = "🩺", symbol = "直", icon = "stethoscope", color = 9, time = "17:00" to "09:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "off", name = "休み", emoji = "🌿", symbol = "休", icon = "leaf", color = 0, time = null, countsAsOff = true, nextDay = null),
    ReadyPattern(id = "offDuty", name = "非番", emoji = "🛌", symbol = "非", icon = "bed", color = 11, time = null, countsAsOff = false, nextDay = null),
    ReadyPattern(id = "office", name = "出勤", emoji = "💼", symbol = "出", icon = "briefcase", color = 8, time = "09:00" to "18:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "onCall", name = "待機", emoji = "📞", symbol = "待", icon = "phone", color = 6, time = null, countsAsOff = false, nextDay = null),
    ReadyPattern(id = "paid", name = "有休", emoji = "🌷", symbol = "有", icon = "flower", color = 5, time = null, countsAsOff = true, nextDay = null),
    ReadyPattern(id = "part", name = "パート", emoji = "🛒", symbol = "パ", icon = "shoppingBag", color = 2, time = "10:00" to "15:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "partTime", name = "バイト", emoji = "🏪", symbol = "バ", icon = "storefront", color = 4, time = "17:00" to "22:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "pmOff", name = "午後休", emoji = "🛋️", symbol = "後", icon = "couch", color = 7, time = "09:00" to "13:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "remote", name = "在宅", emoji = "🏠", symbol = "在", icon = "house", color = 10, time = "09:00" to "18:00", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "training", name = "研修", emoji = "📚", symbol = "研", icon = "book", color = 10, time = "09:30" to "17:30", countsAsOff = false, nextDay = null),
    ReadyPattern(id = "trip", name = "出張", emoji = "🧳", symbol = "張", icon = "suitcase", color = 6, time = null, countsAsOff = false, nextDay = null),
    ReadyPattern(id = "wishOff", name = "希望休", emoji = "🙋", symbol = "希", icon = "star", color = 0, time = null, countsAsOff = true, nextDay = null),
  )

  val offered: List<String> = listOf("early", "middle", "day", "longDay", "late", "evening", "junya", "midnight", "night", "after", "duty", "offDuty", "nightDuty", "onCall", "office", "remote", "trip", "training", "part", "partTime", "off", "wishOff", "paid", "compOff", "amOff", "pmOff")

  val offeredSections: List<Pair<String, List<String>>> = listOf(
    "交代勤務" to listOf("early", "middle", "day", "longDay", "late", "evening", "junya", "midnight", "night", "after", "duty", "offDuty", "nightDuty", "onCall"),
    "日中の仕事" to listOf("office", "remote", "trip", "training", "part", "partTime"),
    "休み" to listOf("off", "wishOff", "paid", "compOff", "amOff", "pmOff"),
  )

  val markEmojis: List<String> = listOf("🌅", "🌤️", "☀️", "🌇", "🌆", "🌜", "🌙", "🌛", "⭐️", "🌿", "🌷", "🛌", "☕️", "🌴", "✈️", "❤️", "💼", "💻", "🏢", "🏠", "👥", "📞", "📚", "⏰", "🏪", "🍽️", "✂️", "🔧", "🚚", "🚗", "🚃", "🧑‍🏫", "🏥", "🩺", "💉", "🚑", "🚒", "🚓", "🫶", "👶", "🎓", "🎵", "💪", "🐾", "🛍️", "🎁", "🎉", "📅")

  val markIcons: List<String> = listOf("letter", "sunHorizon", "cloudSun", "sun", "cloudMoon", "moon", "moonStar", "star", "leaf", "flower", "bed", "couch", "coffee", "treePalm", "plane", "heart", "briefcase", "laptop", "building", "house", "users", "phone", "book", "clock", "storefront", "utensils", "scissors", "wrench", "truck", "car", "train", "teacher", "hospital", "stethoscope", "syringe", "ambulance", "siren", "shield", "handHeart", "baby", "graduationCap", "music", "dumbbell", "pawPrint", "shoppingBag", "gift", "partyPopper", "calendarCheck")

  val groupMarkEmojis: List<String> = listOf("🏠", "👨‍👩‍👧", "👶", "💑", "❤️", "🫶", "🐾", "🌷", "👭", "🤝", "🎉", "🥂", "🍻", "💬", "⭐️", "🌈", "🎓", "🏫", "📚", "✏️", "🧪", "🎒", "🏀", "🎵", "💼", "🏢", "🏥", "🏪", "🍳", "🚒", "🏭", "💻", "⚽️", "🎾", "🏃", "🎮", "🎨", "🎤", "📷", "🎬", "🍙", "☕️", "🍰", "✈️", "🏕️", "⛰️", "🌸", "🌊")

  val groupMarkIcons: List<String> = listOf("house", "users", "heart", "baby", "babyCarriage", "handHeart", "pawPrint", "flower", "smiley", "handshake", "partyPopper", "balloon", "beer", "wine", "star", "rainbow", "graduationCap", "books", "backpack", "pencil", "microscope", "teacher", "calculator", "music", "briefcase", "building", "hospital", "storefront", "chefHat", "fireTruck", "factory", "laptop", "soccer", "tennis", "run", "game", "paintBrush", "microphone", "camera", "film", "utensils", "coffee", "cake", "plane", "tent", "mountains", "tree", "island")

  data class GroupMarkHint(val words: List<String>, val emoji: String)

  val groupMarkHints: List<GroupMarkHint> = listOf(
    GroupMarkHint(listOf("家族", "家", "夫婦"), "🏠"),
    GroupMarkHint(listOf("学校", "同期", "クラス", "ゼミ"), "🎓"),
    GroupMarkHint(listOf("職場", "会社", "仕事", "病棟"), "💼"),
    GroupMarkHint(listOf("旅行", "旅"), "✈️"),
    GroupMarkHint(listOf("ごはん", "飲み", "ランチ"), "🍙"),
    GroupMarkHint(listOf("友達", "友だち", "仲間"), "👭"),
  )

  const val GROUP_MARK_FALLBACK_LETTER = "グ"

  data class LookHint(val words: List<String>, val emoji: String, val icon: String)

  val lookHints: List<LookHint> = listOf(
    LookHint(listOf("待機", "オンコール"), "📞", "phone"),
    LookHint(listOf("在宅", "テレワーク", "リモート"), "🏠", "house"),
    LookHint(listOf("出張"), "🧳", "suitcase"),
    LookHint(listOf("出勤", "出社"), "💼", "briefcase"),
    LookHint(listOf("会議", "ミーティング"), "👥", "users"),
    LookHint(listOf("研修", "勉強", "講習", "学校"), "📚", "book"),
    LookHint(listOf("当直"), "🩺", "stethoscope"),
    LookHint(listOf("当番"), "🚒", "siren"),
    LookHint(listOf("非番"), "🛌", "bed"),
    LookHint(listOf("有休", "有給", "年休"), "🌷", "flower"),
    LookHint(listOf("希望"), "🙋", "star"),
    LookHint(listOf("代休", "振休"), "🌱", "pottedPlant"),
    LookHint(listOf("午前休", "午前半休"), "☕️", "coffee"),
    LookHint(listOf("午後休", "午後半休"), "🛋️", "couch"),
    LookHint(listOf("パート"), "🛒", "shoppingBag"),
    LookHint(listOf("バイト"), "🏪", "storefront"),
    LookHint(listOf("長日"), "🔆", "sun"),
    LookHint(listOf("中番"), "🌞", "sun"),
    LookHint(listOf("明け"), "🌅", "sunHorizon"),
    LookHint(listOf("夕"), "🌆", "sunHorizon"),
    LookHint(listOf("準夜"), "🌜", "cloudMoon"),
    LookHint(listOf("深夜", "夜"), "🌙", "moon"),
    LookHint(listOf("早"), "🌤️", "cloudSun"),
    LookHint(listOf("遅"), "🌇", "cloudMoon"),
    LookHint(listOf("休", "公"), "🌿", "leaf"),
    LookHint(listOf("日", "昼"), "☀️", "sun"),
  )

  const val FALLBACK_EMOJI = "⭐️"
  const val FALLBACK_ICON = "letter"

  val rosterTemplates: List<JobTemplate> = listOf(
    JobTemplate(id = "two-shift", title = "二交代制", note = "日勤と夜勤、夜勤の翌日は明け", patternIds = listOf("day", "night", "after", "off"), sequence = null, weekly = false, custom = false),
    JobTemplate(id = "three-shift", title = "三交代制", note = "日勤・準夜・深夜", patternIds = listOf("day", "junya", "midnight", "off"), sequence = null, weekly = false, custom = false),
    JobTemplate(id = "shop", title = "早番・中番・遅番", note = "お店や介護などの早番・中番・遅番", patternIds = listOf("early", "middle", "late", "off"), sequence = null, weekly = false, custom = false),
    JobTemplate(id = "part", title = "パート・アルバイト", note = "シフト表で、入る日が決まる", patternIds = listOf("part", "off"), sequence = null, weekly = false, custom = false),
    JobTemplate(id = "roster-custom", title = "自分で作る", note = "使う勤務や休みを、ひとつずつ選ぶ", patternIds = listOf("off"), sequence = null, weekly = false, custom = true),
  )

  val rotationTemplates: List<JobTemplate> = listOf(
    JobTemplate(id = "duty", title = "当番・非番・休み", note = "消防などの24時間勤務", patternIds = listOf("duty", "offDuty", "off"), sequence = listOf("duty", "offDuty", "off"), weekly = false, custom = false),
    JobTemplate(id = "factory", title = "日勤・夕勤・深夜の交代", note = "工場などの3交代（2日ずつ回る例）", patternIds = listOf("day", "evening", "midnight", "off"), sequence = listOf("day", "day", "evening", "evening", "midnight", "midnight", "off", "off"), weekly = false, custom = false),
    JobTemplate(id = "weekdays", title = "会社勤め", note = "平日は出勤、土日は休み", patternIds = listOf("office", "remote", "off"), sequence = listOf("off", "office", "office", "office", "office", "office", "off"), weekly = true, custom = false),
    JobTemplate(id = "rotation-custom", title = "自分で作る", note = "並びを組み立てる", patternIds = listOf("off"), sequence = listOf(), weekly = false, custom = true),
  )

  /** The ready-made sets of plans カレンダーを追加 offers, in its order. */
  val planSets: List<PlanSet> = listOf(
    PlanSet(id = "oshi", title = "推し活", note = "ライブ・配信・発売日・遠征", emoji = "🎤", patterns = listOf(
      ReadyPattern(id = "live", name = "ライブ", emoji = "🎤", symbol = "ラ", icon = "microphone", color = 6, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "stream", name = "配信", emoji = "📺", symbol = "配", icon = "videoCamera", color = 3, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "event", name = "イベント", emoji = "🎫", symbol = "イ", icon = "ticket", color = 5, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "release", name = "発売日", emoji = "💿", symbol = "発", icon = "music", color = 2, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "lottery", name = "抽選", emoji = "🍀", symbol = "抽", icon = "star", color = 4, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "expedition", name = "遠征", emoji = "✈️", symbol = "遠", icon = "plane", color = 8, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "birthday", name = "誕生日", emoji = "🎂", symbol = "誕", icon = "cake", color = 9, time = null, countsAsOff = false, nextDay = null),
    )),
    PlanSet(id = "hobby", title = "趣味・習いごと", note = "ジム・習いごと・練習・旅行", emoji = "🏃", patterns = listOf(
      ReadyPattern(id = "gym", name = "ジム", emoji = "🏋️", symbol = "ジ", icon = "dumbbell", color = 3, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "yoga", name = "ヨガ", emoji = "🧘", symbol = "ヨ", icon = "leaf", color = 4, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "lesson", name = "習いごと", emoji = "🎨", symbol = "習", icon = "palette", color = 6, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "practice", name = "練習", emoji = "🏃", symbol = "練", icon = "run", color = 2, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "match", name = "試合", emoji = "🏆", symbol = "試", icon = "trophy", color = 5, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "travel", name = "旅行", emoji = "🧳", symbol = "旅", icon = "suitcase", color = 8, time = null, countsAsOff = false, nextDay = null),
    )),
    PlanSet(id = "life", title = "くらし", note = "通院・美容院・飲み会・記念日", emoji = "🏠", patterns = listOf(
      ReadyPattern(id = "clinic", name = "通院", emoji = "🏥", symbol = "通", icon = "hospital", color = 1, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "salon", name = "美容院", emoji = "✂️", symbol = "美", icon = "scissors", color = 6, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "drinks", name = "飲み会", emoji = "🍻", symbol = "飲", icon = "beer", color = 5, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "date", name = "デート", emoji = "💕", symbol = "デ", icon = "heart", color = 9, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "anniversary", name = "記念日", emoji = "🎁", symbol = "記", icon = "gift", color = 4, time = null, countsAsOff = false, nextDay = null),
      ReadyPattern(id = "errand", name = "用事", emoji = "📌", symbol = "用", icon = "mapPin", color = 2, time = null, countsAsOff = false, nextDay = null),
    )),
  )
}

/** A ready-made set of plans a calendar of plans starts with (design/src/patterns.ts): [id] is the calendar's `plan_set`. */
data class PlanSet(val id: String, val title: String, val note: String, val emoji: String, val patterns: List<ReadyPattern>)

/** A kind of work はじめの設定 and 新しい仕事にする offer (design/src/patterns.ts). */
data class JobTemplate(
  val id: String,
  val title: String,
  val note: String,
  val patternIds: List<String>,
  val sequence: List<String>?,
  val weekly: Boolean,
  val custom: Boolean,
)
