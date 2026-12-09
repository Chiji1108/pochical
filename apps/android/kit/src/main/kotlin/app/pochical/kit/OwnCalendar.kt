package app.pochical.kit

import app.pochical.design.Days
import java.time.LocalDate
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

/**
 * The person's own calendar as the device holds it, as iOS's OwnCalendar: their patterns in their
 * order, their own days, their repeating orders and the coworkers their days note, in their order,
 * read from the tables that show them, and what its blank days mean ([blanks]). A member's, as a
 * group holds it, reads its blank days as not entered (spec/shift-patterns.md, Days everyone is off).
 */
class OwnCalendar(
  val patterns: List<PatternRow>,
  internal val own: Map<LocalDate, OwnDay>,
  val orders: List<RepeatOrder>,
  val coworkers: List<CoworkerRow> = emptyList(),
  val blanks: Blanks = Blanks.Unentered,
) {
  private val known = patterns.mapTo(HashSet()) { it.id }

  private val byId = patterns.associateBy { it.id }

  /** The pattern [id], archived or not; none for one that is gone. */
  fun pattern(id: String): PatternRow? = byId[id]

  /** The pattern entering [shift] puts on the following day too, none when it names a pattern that is gone. */
  fun nextDay(shift: String): String? = byId[shift]?.nextDay?.takeIf { it in known }

  /** Every day from [from] through [through] that shows a shift: its own, else its order's. */
  fun shown(from: LocalDate, through: LocalDate): Map<LocalDate, ShownDay> =
    shownDays(own.filterKeys { it in from..through }, planned(from, through), known)

  /** Whether the person set the day's shift themselves, a cleared one too, which stays over any order. */
  fun hasOwnShift(day: LocalDate): Boolean = own[day]?.shift != null

  /**
   * Whether the person has entered any day yet, of their own or by a repeating order: the widgets
   * say where their days will come from until then (spec/widgets.md, Entry).
   */
  val hasEnteredDays: Boolean
    get() = own.values.any { it.shift != null && it.shift != Days.noShift } || orders.any { it.sequence.isNotEmpty() }

  /** The day's memo, its own whether it has a shift or not. */
  fun note(day: LocalDate): String? = own[day]?.note

  /** What the person has entered, from the first day that shows a shift to the last (spec/vectors/blanks.json, stretch). */
  val stretch: Stretch? by lazy { stretchOf(own, orders, known) }

  /** What [day] is when it shows no shift: not entered, a day off, or nothing ([Blanks.blankDay]). */
  fun blank(day: LocalDate): Blanks = blanks.blankDay(day, stretch)

  /** Whether [day], showing [shown], is a day off: its pattern counts as off, or it is a blank day off; under [Blanks.None], never. */
  fun isOff(day: LocalDate, shown: ShownDay?): Boolean =
    if (shown == null) blank(day) == Blanks.Off else blanks != Blanks.None && pattern(shown.shift)?.countsAsOff == true

  /** Each day's shift by the orders alone, from [from] through [through]. */
  internal fun planned(from: LocalDate, through: LocalDate) = plannedShifts(orders, known, from, through)

  companion object {
    val empty = OwnCalendar(emptyList(), emptyMap(), emptyList())

    internal fun of(
      days: List<DayRow>,
      patterns: List<PatternRow>,
      orders: List<RepeatOrderRow>,
      coworkers: List<CoworkerRow>,
      calendar: CalendarRow? = null,
    ) =
      OwnCalendar(
        patterns,
        days.associate { LocalDate.parse(it.date) to it.ownDay },
        orders.map { it.order },
        coworkers,
        calendar?.blanks ?: Blanks.Unentered,
      )
  }
}

/**
 * What 今月のお休み and 今月の内訳 count on a page (spec/calendar.md, The month;
 * spec/vectors/month.json and blanks.json, summary): its days off, none under [Blanks.None], where
 * its [plans] are counted instead; each pattern's days in the patterns' order; its blank days off
 * ([blankOff], 入れていない日（休み）), and those not entered (未入力).
 */
data class PageSummary(
  val daysOff: Int?,
  val counts: List<Pair<String, Int>>,
  val unfilled: Int,
  val blankOff: Int = 0,
  val plans: Int? = null,
) {
  companion object {
    /**
     * The page from [first] through [last], with [shown] each day's shift by date and [patterns] the
     * person's, archived too; its blank days as [blanks] has them, [stretch] what is entered.
     */
    fun of(
      first: LocalDate,
      last: LocalDate,
      shown: Map<LocalDate, String>,
      patterns: List<PatternRow>,
      blanks: Blanks = Blanks.Unentered,
      stretch: Stretch? = null,
    ): PageSummary {
      val onPage = shown.filterKeys { it in first..last }.values
      val off = patterns.filter { it.countsAsOff }.mapTo(HashSet()) { it.id }
      val counts = patterns.map { pattern -> pattern.id to onPage.count { it == pattern.id } }
      if (blanks == Blanks.None) return PageSummary(daysOff = null, counts = counts, unfilled = 0, plans = onPage.size)
      val blank = daysFrom(first, last).filter { it !in shown }.map { blanks.blankDay(it, stretch) }.toList()
      val blankOff = blank.count { it == Blanks.Off }
      return PageSummary(
        daysOff = onPage.count { it in off } + blankOff,
        counts = counts,
        unfilled = blank.size - blankOff,
        blankOff = blankOff,
      )
    }
  }
}

/** What the page from [first] through [last] counts. */
fun OwnCalendar.summary(first: LocalDate, last: LocalDate): PageSummary =
  PageSummary.of(first, last, shown(first, last).mapValues { it.value.shift }, patterns, blanks, stretch)

/**
 * The person's own calendar, again whenever sync or an edit changes the tables it is read from,
 * each one read in one transaction, as Room reads a `@Transaction` query: its days, patterns,
 * orders and coworkers are the database's at one moment, never new days beside the patterns or the
 * coworkers before them.
 */
fun AppDatabase.ownCalendar(): Flow<OwnCalendar> =
  invalidationTracker
    .createFlow(*OWN_CALENDAR_TABLES)
    .map { read { ownCalendar() } }

/**
 * The person's own calendar with the user it is of, empty while the database is no one's (a new
 * install's, or once erased), read in one transaction: what goes out of the device under a user's
 * name, as the events 自動で反映 marks (spec/calendar.md, Reflecting automatically), is never one
 * user's days under another's id while the account changes.
 */
fun AppDatabase.ownedCalendar(): Flow<Pair<String, OwnCalendar>> =
  invalidationTracker
    .createFlow(*OWN_CALENDAR_TABLES, "syncState")
    .map { read { state().owner to ownCalendar() } }

/** The tables the person's own calendar is read from. */
private val OWN_CALENDAR_TABLES = arrayOf("days", "patterns", "patternOrder", "repeatOrders", "coworkers", "coworkerOrder", "calendars")

/** The person's own calendar, the base calendar, read in the transaction it runs in. */
internal suspend fun SyncDao.ownCalendar(): OwnCalendar =
  OwnCalendar.of(days(), patterns(), repeatOrders(), coworkers(), calendar(BASE_CALENDAR))

/**
 * The calendar with the own days from [from] through [through], read in the transaction it runs
 * in: for edits of those days, so what lies outside them, its blank days among it, is not read.
 */
internal suspend fun SyncDao.ownCalendar(from: LocalDate, through: LocalDate): OwnCalendar =
  OwnCalendar.of(days(from.toString(), through.toString()), patterns(), repeatOrders(), coworkers())

/**
 * The shifts every day shows, from the first own day or order's start through [through], else
 * through the last own day or the latest order's start, past which only own days could show one the
 * order in use does not repeat. Read in the transaction it runs in.
 */
internal suspend fun SyncDao.shownSoFar(through: LocalDate? = null): Collection<ShownDay> {
  val days = days("0000-01-01", through?.toString() ?: "9999-12-31")
  val orders = repeatOrders()
  val edges = days.map { LocalDate.parse(it.date) } + orders.map { LocalDate.parse(it.start) }
  val first = edges.minOrNull() ?: return emptyList()
  val last = through ?: edges.max()
  if (first > last) return emptyList()
  return OwnCalendar.of(days, patterns(), orders, coworkers = emptyList()).shown(first, last).values
}
