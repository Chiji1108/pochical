package app.pochical.calendar

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.kit.CalendarId

/**
 * The calendar [id] a page edits, bound to as the page opened, its route naming it
 * (RootPage.calendarId): as it is now, whichever is shown meanwhile, and none until it is read and
 * once it is gone, deleted here or on another device or no longer the person's to edit, as the navigator then takes its pages away
 * (RootNavigator.calendarsKept). Its edits name [id] and no other, so nothing the page does lands in
 * another calendar; one in flight as it goes writes nothing (kit's OwnEdits) (spec/calendar.md,
 * Calendars).
 */
@Composable
fun boundCalendar(id: CalendarId): OwnCalendar? {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  // The one shown, already read, stands in while [id] is read, so a page opened on it draws at once.
  val shown by days.calendar.collectAsStateWithLifecycle()
  val calendar by remember(days, id) { days.calendar(id) }.collectAsStateWithLifecycle(shown.takeIf { it.id == id })
  val gone = calendars.isNotEmpty() && calendars.none { it.id == id }
  return calendar.takeUnless { gone }
}
