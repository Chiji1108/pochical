package app.pochical.kit

import app.pochical.design.ReadyPattern
import app.pochical.design.ReadyPatterns
import app.pochical.design.TextLimits
import app.pochical.design.Theme
import java.time.LocalDate


// The person's patterns as 設定 › シフトパターン makes and changes them (spec/shift-patterns.md),
// as iOS's Pattern.swift and PatternEdits.swift: a new pattern's mark and color, ready-made copies,
// and what the repeating orders refuse.

/** An edit of a pattern the rules refuse, for the page to say why. */
enum class PatternRefusal {
  /** A repeating order in use or to come puts it on days: neither archived nor deleted until it changes. */
  Repeating,

  /** It holds what the server would refuse (`fitsPattern`), so it would not stay. */
  Unfit,
}

/** A mark in each look: the emoji, the icon's name, and the letter on a tile. */
data class MarkLook(val emoji: String, val icon: String, val symbol: String)

/**
 * A new pattern's mark from its name (spec/vectors/patterns.json, guessLook): the first hint with a
 * word anywhere in the name gives its emoji and icon, else a star and the letter icon; the letter is
 * the name's first character as a reader sees it, trimmed.
 */
fun guessLook(name: String): MarkLook {
  val hint = ReadyPatterns.lookHints.hintedBy(name) { it.words }
  return MarkLook(
    hint?.emoji ?: ReadyPatterns.FALLBACK_EMOJI,
    hint?.icon ?: ReadyPatterns.FALLBACK_ICON,
    firstCharacter(name.trim()),
  )
}

/** The mark palette's slots, the same in every テーマ. */
val MARK_SLOTS: Int = Theme.Pochical.colors(dark = false).marks.size


/**
 * Whether [pattern] holds only what the server takes for one under its id, so it stays once sent
 * (spec/vectors/patterns.json, fits): a name, an emoji, a letter and an icon in each look, a color of
 * the palette, both times or neither as HH:MM, and a next day that is another pattern.
 */
fun fitsPattern(pattern: PatternRow): Boolean {
  val timed = pattern.start != null || pattern.end != null
  return fitsText(pattern.name, TextLimits.shiftName) &&
    isEmoji(pattern.emoji) &&
    fitsText(pattern.symbol, TextLimits.shiftMark) &&
    isId(pattern.icon) &&
    pattern.color in 0 until MARK_SLOTS &&
    (!timed || (pattern.start != null && pattern.end != null)) &&
    (pattern.start == null || isClockTime(pattern.start)) &&
    (pattern.end == null || isClockTime(pattern.end)) &&
    (pattern.nextDay == null || (isId(pattern.nextDay) && pattern.nextDay != pattern.id))
}

/** A ready-made pattern as the person's copy: its next day kept only when that pattern is among [keeping]. */
fun ReadyPattern.personsCopy(keeping: Set<String>): PatternRow =
  PatternRow(
    id = id,
    name = name,
    emoji = emoji,
    symbol = symbol,
    icon = icon,
    color = color,
    start = time?.first,
    end = time?.second,
    countsAsOff = countsAsOff,
    nextDay = nextDay?.takeIf { it in keeping },
    archived = false,
  )

/**
 * The ready-made patterns [ids] as the person's copies, in that order, each keeping its next day
 * only when that pattern is among [keeping] (spec/vectors/patterns.json, readyCopies).
 */
fun readyCopies(ids: List<String>, keeping: Set<String> = ids.toSet()): List<PatternRow> =
  ids.mapNotNull { id -> ReadyPatterns.all.find { it.id == id }?.personsCopy(keeping) }

/**
 * A job as はじめの設定 takes it (spec/shift-patterns.md, The first run): [incoming] become the
 * calendar's patterns, and [sequence], when there is one, repeats counted from [anchor]; a
 * roster's [period], when asked, becomes the calendar's シフトの期間 (spec/calendar.md, The shift period).
 */
data class FirstJob(
  val incoming: List<PatternRow>,
  val sequence: List<String>,
  val anchor: LocalDate,
  val today: LocalDate,
  val holidayCountry: String,
  val period: ShiftPeriod? = null,
)

/** The patterns and order a new job brings, once its patterns take over the person's. */
data class NewJob(val patterns: List<PatternRow>, val sequence: List<String>)

/**
 * The patterns after changing jobs (spec/shift-patterns.md, Changing jobs; spec/vectors/patterns.json,
 * newJob): [incoming] take over [own], and an old one still on a day before the switch ([usedBefore])
 * stays after them, archived. A ready-made one the person changed, still on those days, keeps its
 * id; the new job's then comes in under a fresh one ([newId]), which [sequence] and next days use.
 */
fun patternsForJob(
  own: List<PatternRow>,
  incoming: List<PatternRow>,
  sequence: List<String>,
  usedBefore: (String) -> Boolean,
  newId: () -> String,
): NewJob {
  val renamed =
    incoming
      .filter { pattern -> own.find { it.id == pattern.id }?.let { theirs -> usedBefore(theirs.id) && !theirs.isSame(pattern) } == true }
      .associate { it.id to newId() }
  val renameOf = { id: String -> renamed[id] ?: id }
  val coming = incoming.map { it.copy(id = renameOf(it.id), nextDay = it.nextDay?.let(renameOf)) }
  // Kept for its days, but archived: the old job's keys go.
  val kept = own.filter { pattern -> coming.none { it.id == pattern.id } && usedBefore(pattern.id) }.map { it.copy(archived = true) }
  return NewJob(coming + kept, sequence.map(renameOf))
}

/** Whether two patterns would show and count a day the same way, in use or not. */
private fun PatternRow.isSame(other: PatternRow): Boolean = this == other.copy(id = id, archived = archived, calendarId = calendarId)

/**
 * Whether one of [orders], in their timeline's order, in use or to come on [today] puts the pattern
 * on days, in its sequence or on holidays: it cannot be deleted until that order changes. One only
 * in periods over can (spec/vectors/patterns.json, refused).
 */
fun repeats(id: String, orders: List<RepeatOrder>, today: LocalDate = LocalDate.now()): Boolean =
  orders.indices.any { index ->
    val order = orders[index]
    val over = index + 1 < orders.size && orders[index + 1].start <= today
    !over && (id in order.sequence || (order.holidaysOff && order.holidayShift == id))
  }

/**
 * Whether archiving the pattern, saved as [archived], is refused: one in use stays so while one of
 * [orders] repeats it. Bringing one back into use never is.
 */
fun refusesArchiving(id: String, archived: Boolean, orders: List<RepeatOrder>, today: LocalDate = LocalDate.now()): Boolean =
  !archived && repeats(id, orders, today)

/**
 * How many days of the calendar [calendarId] show the pattern [id], of their own or from an order,
 * as deleting it asks: from the first day either reaches through the last own day or the latest
 * order's start, past which only own days could show one the order in use does not repeat.
 */
suspend fun AppDatabase.daysShowing(calendarId: String, id: String): Int = write { shownSoFar(calendarId).count { it.shift == id } }
