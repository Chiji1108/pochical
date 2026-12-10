package app.pochical.kit

import java.time.LocalDate
import kotlinx.coroutines.flow.Flow

// What the tests read of the "" calendar, the one there was before calendars, which they enter
// unless they say otherwise.

internal suspend fun SyncDao.day(date: String): DayRow? = day(ORIGINAL_CALENDAR, date)

internal suspend fun SyncDao.days(): List<DayRow> = days(CalendarId.original)

internal suspend fun SyncDao.days(from: String, through: String): List<DayRow> = days(CalendarId.original, from, through)

internal suspend fun SyncDao.pattern(id: String): PatternRow? = patterns().find { it.id == id }

internal suspend fun SyncDao.patterns(): List<PatternRow> = patterns(CalendarId.original)

internal suspend fun SyncDao.patternIds(): List<String> = patterns().map { it.id }

internal suspend fun SyncDao.repeatOrders(): List<RepeatOrderRow> = repeatOrders(CalendarId.original)

internal suspend fun SyncDao.ownCalendar(): OwnCalendar = ownCalendar(CalendarId.original)

internal fun Values.patterns(): Flow<List<PatternRow>> = patterns(ORIGINAL_CALENDAR)

internal fun Values.days(from: String, through: String): Flow<List<DayRow>> = days(ORIGINAL_CALENDAR, from, through)

internal fun AppDatabase.ownCalendar(): Flow<OwnCalendar> = ownCalendar(CalendarId.original)

internal suspend fun AppDatabase.daysShowing(id: String): Int = daysShowing(CalendarId.original, id)

internal suspend fun SyncDao.ownCalendar(from: LocalDate, through: LocalDate): OwnCalendar = ownCalendar(CalendarId.original, from, through)
