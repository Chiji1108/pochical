// ReadyPatterns.swift and ReadyPatterns.kt: the shift patterns' shared
// data (src/patterns.ts) for the native apps.
import {
  lookFallback,
  lookHints,
  groupMarkEmojis,
  groupMarkFallbackLetter,
  groupMarkHints,
  groupMarkIcons,
  markEmojis,
  offeredMarkIcons,
  planSets,
  readyPatternOrder,
  readyPatternSections,
  readyPatterns,
  rosterTemplates,
  rotationTemplates,
} from "../src/patterns";
import type { JobTemplate, PlanSet, ReadyPattern } from "../src/patterns";

const quoted = (text: string) => JSON.stringify(text);
const list = (items: readonly string[]) => items.map(quoted).join(", ");

const entries = Object.entries(readyPatterns) as [string, ReadyPattern][];

const swiftPattern = (id: string, pattern: ReadyPattern) => {
  const fields = [
    `id: ${quoted(id)}`,
    `name: ${quoted(pattern.name)}`,
    `emoji: ${quoted(pattern.emoji)}`,
    `symbol: ${quoted(pattern.symbol)}`,
    `icon: ${quoted(pattern.icon)}`,
    `color: ${pattern.color}`,
    `time: ${pattern.time ? `(${quoted(pattern.time[0])}, ${quoted(pattern.time[1])})` : "nil"}`,
    `countsAsOff: ${pattern.countsAsOff === true}`,
    `nextDay: ${pattern.nextDay === undefined ? "nil" : quoted(pattern.nextDay)}`,
  ];
  return `    ReadyPattern(${fields.join(", ")}),`;
};

const swiftPlanSet = (set: PlanSet) =>
  [
    `    PlanSet(id: ${quoted(set.id)}, title: ${quoted(set.title)}, note: ${quoted(set.note)}, emoji: ${quoted(set.emoji)}, patterns: [`,
    ...set.patterns.map(
      ({ id, ...pattern }) => `  ${swiftPattern(id, pattern)}`
    ),
    "    ]),",
  ].join("\n");

const swiftTemplate = (template: JobTemplate) => {
  const fields = [
    `id: ${quoted(template.id)}`,
    `title: ${quoted(template.title)}`,
    `note: ${quoted(template.note)}`,
    `patternIDs: [${list(template.patternKeys)}]`,
    `sequence: ${template.sequence ? `[${list(template.sequence)}]` : "nil"}`,
    `weekly: ${template.weekly === true}`,
    `custom: ${template.custom === true}`,
  ];
  return `    JobTemplate(${fields.join(", ")}),`;
};

const kotlinTemplate = (template: JobTemplate) => {
  const fields = [
    `id = ${quoted(template.id)}`,
    `title = ${quoted(template.title)}`,
    `note = ${quoted(template.note)}`,
    `patternIds = listOf(${list(template.patternKeys)})`,
    `sequence = ${template.sequence ? `listOf(${list(template.sequence)})` : "null"}`,
    `weekly = ${template.weekly === true}`,
    `custom = ${template.custom === true}`,
  ];
  return `    JobTemplate(${fields.join(", ")}),`;
};

export const swiftReadyPatterns = (): string[] => [
  '/// A pattern Pochical offers ready-made (design/src/patterns.ts): a person\'s copy keeps its id. Its time is start and end, "HH:MM"; none is all-day.',
  "public struct ReadyPattern: Sendable, Hashable {",
  "  public let id: String",
  "  public let name: String",
  "  public let emoji: String",
  "  public let symbol: String",
  "  public let icon: String",
  "  /// An index into the mark palette.",
  "  public let color: Int",
  "  public let time: (start: String, end: String)?",
  "  public let countsAsOff: Bool",
  "  public let nextDay: String?",
  "",
  "  public static func == (a: Self, b: Self) -> Bool { a.id == b.id }",
  "  public func hash(into hasher: inout Hasher) { hasher.combine(id) }",
  "}",
  "",
  "/// The shift patterns' shared data (design/src/patterns.ts, spec/shift-patterns.md).",
  "public enum ReadyPatterns {",
  "  /// Every ready-made pattern.",
  "  public static let all: [ReadyPattern] = [",
  ...entries.map(([id, pattern]) => swiftPattern(id, pattern)),
  "  ]",
  "",
  "  /// The ready-made patterns パターンを追加 offers, in its order.",
  `  public static let offered: [String] = [${list(readyPatternOrder)}]`,
  "",
  "  /// The same under their headings.",
  "  public static let offeredSections: [(title: String, ids: [String])] = [",
  ...readyPatternSections.map(
    ({ title, ids }) => `    (${quoted(title)}, [${list(ids)}]),`
  ),
  "  ]",
  "",
  "  /// The ready-made pattern with the id.",
  "  public static func pattern(_ id: String) -> ReadyPattern? {",
  "    all.first { $0.id == id }",
  "  }",
  "",
  "  /// The emoji offered first for a mark.",
  `  public static let markEmojis: [String] = [${list(markEmojis)}]`,
  "",
  "  /// The icons offered first for a mark.",
  `  public static let markIcons: [String] = [${list(offeredMarkIcons)}]`,
  "",
  "  /// The emoji offered first for a group's mark.",
  `  public static let groupMarkEmojis: [String] = [${list(groupMarkEmojis)}]`,
  "",
  "  /// The icons offered first for a group's mark.",
  `  public static let groupMarkIcons: [String] = [${list(groupMarkIcons)}]`,
  "",
  "  /// The words that suggest a group's mark from its name, the first matching winning (spec/vectors/groups.json, guessMark).",
  "  public static let groupMarkHints: [(words: [String], emoji: String)] = [",
  ...groupMarkHints.map(
    ({ words, emoji }) => `    ([${list(words)}], ${quoted(emoji)}),`
  ),
  "  ]",
  "",
  "  /// A group's letters when its name has none.",
  `  public static let groupMarkFallbackLetter = ${quoted(groupMarkFallbackLetter)}`,
  "",
  "  /// The words that suggest a mark from a pattern's name, the first matching winning (spec/vectors/patterns.json, guessLook).",
  "  public static let lookHints: [(words: [String], emoji: String, icon: String)] = [",
  ...lookHints.map(
    ({ words, emoji, icon }) =>
      `    ([${list(words)}], ${quoted(emoji)}, ${quoted(icon)}),`
  ),
  "  ]",
  "",
  "  /// The mark when no word suggests one.",
  `  public static let fallbackEmoji = ${quoted(lookFallback.emoji)}`,
  `  public static let fallbackIcon = ${quoted(lookFallback.icon)}`,
  "",
  "  /// Work whose shifts are given out each time: the patterns to start with.",
  "  public static let rosterTemplates: [JobTemplate] = [",
  ...rosterTemplates.map(swiftTemplate),
  "  ]",
  "",
  "  /// Work whose shifts come round in a fixed order: the order too.",
  "  public static let rotationTemplates: [JobTemplate] = [",
  ...rotationTemplates.map(swiftTemplate),
  "  ]",
  "",
  "  /// The ready-made sets of plans カレンダーを追加 offers, in its order.",
  "  public static let planSets: [PlanSet] = [",
  ...planSets.map(swiftPlanSet),
  "  ]",
  "}",
  "",
  "/// A ready-made set of plans a calendar of plans starts with (design/src/patterns.ts): its id is the calendar's `plan_set`; its plans are all day, never a day off.",
  "public struct PlanSet: Sendable, Hashable, Identifiable {",
  "  public let id: String",
  "  public let title: String",
  "  public let note: String",
  "  public let emoji: String",
  "  public let patterns: [ReadyPattern]",
  "}",
  "",
  "/// A kind of work はじめの設定 and 新しい仕事にする offer (design/src/patterns.ts): its ready-made patterns, and for work that repeats, its order; `weekly` starts it on a Sunday, `custom` has it built.",
  "public struct JobTemplate: Sendable, Hashable, Identifiable {",
  "  public let id: String",
  "  public let title: String",
  "  public let note: String",
  "  public let patternIDs: [String]",
  "  public let sequence: [String]?",
  "  public let weekly: Bool",
  "  public let custom: Bool",
  "}",
];

const kotlinPattern = (id: string, pattern: ReadyPattern) => {
  const fields = [
    `id = ${quoted(id)}`,
    `name = ${quoted(pattern.name)}`,
    `emoji = ${quoted(pattern.emoji)}`,
    `symbol = ${quoted(pattern.symbol)}`,
    `icon = ${quoted(pattern.icon)}`,
    `color = ${pattern.color}`,
    `time = ${pattern.time ? `${quoted(pattern.time[0])} to ${quoted(pattern.time[1])}` : "null"}`,
    `countsAsOff = ${pattern.countsAsOff === true}`,
    `nextDay = ${pattern.nextDay === undefined ? "null" : quoted(pattern.nextDay)}`,
  ];
  return `    ReadyPattern(${fields.join(", ")}),`;
};

const kotlinPlanSet = (set: PlanSet) =>
  [
    `    PlanSet(id = ${quoted(set.id)}, title = ${quoted(set.title)}, note = ${quoted(set.note)}, emoji = ${quoted(set.emoji)}, patterns = listOf(`,
    ...set.patterns.map(
      ({ id, ...pattern }) => `  ${kotlinPattern(id, pattern)}`
    ),
    "    )),",
  ].join("\n");

export const kotlinReadyPatterns = (): string[] => [
  "/** A pattern Pochical offers ready-made (design/src/patterns.ts): a person's copy keeps its id. */",
  "data class ReadyPattern(",
  "  val id: String,",
  "  val name: String,",
  "  val emoji: String,",
  "  val symbol: String,",
  "  val icon: String,",
  "  val color: Int,",
  '  /** Start and end, "HH:MM"; none is all-day. */',
  "  val time: Pair<String, String>?,",
  "  val countsAsOff: Boolean,",
  "  val nextDay: String?,",
  ")",
  "",
  "/** The shift patterns' shared data (design/src/patterns.ts, spec/shift-patterns.md). */",
  "object ReadyPatterns {",
  "  val all: List<ReadyPattern> = listOf(",
  ...entries.map(([id, pattern]) => kotlinPattern(id, pattern)),
  "  )",
  "",
  `  val offered: List<String> = listOf(${list(readyPatternOrder)})`,
  "",
  "  val offeredSections: List<Pair<String, List<String>>> = listOf(",
  ...readyPatternSections.map(
    ({ title, ids }) => `    ${quoted(title)} to listOf(${list(ids)}),`
  ),
  "  )",
  "",
  `  val markEmojis: List<String> = listOf(${list(markEmojis)})`,
  "",
  `  val markIcons: List<String> = listOf(${list(offeredMarkIcons)})`,
  "",
  `  val groupMarkEmojis: List<String> = listOf(${list(groupMarkEmojis)})`,
  "",
  `  val groupMarkIcons: List<String> = listOf(${list(groupMarkIcons)})`,
  "",
  "  data class GroupMarkHint(val words: List<String>, val emoji: String)",
  "",
  "  val groupMarkHints: List<GroupMarkHint> = listOf(",
  ...groupMarkHints.map(
    ({ words, emoji }) =>
      `    GroupMarkHint(listOf(${list(words)}), ${quoted(emoji)}),`
  ),
  "  )",
  "",
  `  const val GROUP_MARK_FALLBACK_LETTER = ${quoted(groupMarkFallbackLetter)}`,
  "",
  "  data class LookHint(val words: List<String>, val emoji: String, val icon: String)",
  "",
  "  val lookHints: List<LookHint> = listOf(",
  ...lookHints.map(
    ({ words, emoji, icon }) =>
      `    LookHint(listOf(${list(words)}), ${quoted(emoji)}, ${quoted(icon)}),`
  ),
  "  )",
  "",
  `  const val FALLBACK_EMOJI = ${quoted(lookFallback.emoji)}`,
  `  const val FALLBACK_ICON = ${quoted(lookFallback.icon)}`,
  "",
  "  val rosterTemplates: List<JobTemplate> = listOf(",
  ...rosterTemplates.map(kotlinTemplate),
  "  )",
  "",
  "  val rotationTemplates: List<JobTemplate> = listOf(",
  ...rotationTemplates.map(kotlinTemplate),
  "  )",
  "",
  "  /** The ready-made sets of plans カレンダーを追加 offers, in its order. */",
  "  val planSets: List<PlanSet> = listOf(",
  ...planSets.map(kotlinPlanSet),
  "  )",
  "}",
  "",
  "/** A ready-made set of plans a calendar of plans starts with (design/src/patterns.ts): [id] is the calendar's `plan_set`. */",
  "data class PlanSet(val id: String, val title: String, val note: String, val emoji: String, val patterns: List<ReadyPattern>)",
  "",
  "/** A kind of work はじめの設定 and 新しい仕事にする offer (design/src/patterns.ts). */",
  "data class JobTemplate(",
  "  val id: String,",
  "  val title: String,",
  "  val note: String,",
  "  val patternIds: List<String>,",
  "  val sequence: List<String>?,",
  "  val weekly: Boolean,",
  "  val custom: Boolean,",
  ")",
];
