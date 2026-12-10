package app.pochical.groups

import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.R
import app.pochical.SettingsPage
import app.pochical.SettingsRow
import app.pochical.SettingsSection
import app.pochical.SettingsSwitchRow
import app.pochical.calendar.LocalOwnDays
import app.pochical.calendar.calendarName
import app.pochical.kit.CalendarId
import app.pochical.kit.KeptCalendar
import app.pochical.kit.PhotoShelf
import app.pochical.kit.calendarShares
import app.pochical.kit.own
import app.pochical.kit.share
import app.pochical.rememberRead
import app.pochical.v1.CalendarShares

// Which of the person's calendars a group is shown (spec/calendar.md, Calendars: グループに見せる): a
// section of カレンダーの設定, a row for each group, and one of グループの設定, a row for each calendar,
// which say the same of the two and open the same page.

/** カレンダーの設定's グループに見せる: a row for each of the person's groups, none while they are in none. */
@Composable
fun CalendarGroups(calendar: KeptCalendar, onOpen: (groupId: String) -> Unit) {
  val values = LocalValues.current
  val groups = rememberRead(values) { values.groups() }.orEmpty()
  if (groups.isEmpty()) return
  SettingsSection(stringResource(R.string.calendar_groups)) {
    for (group in groups) {
      row {
        SettingsRow(
          group.name,
          icon = null,
          onClick = { onOpen(group.id) },
          leading = { GroupMarkBadge(group.mark, shelf = PhotoShelf.Group(group.id)) },
          supporting = shownWords(group.id, calendar),
        )
      }
    }
  }
}

/** グループの設定's このグループに見せるカレンダー: a row for each of the person's calendars, in their order. */
@Composable
fun GroupCalendars(groupId: String, onOpen: (calendarId: CalendarId) -> Unit) {
  val calendars by LocalOwnDays.current.calendars.collectAsStateWithLifecycle()
  SettingsSection(stringResource(R.string.group_calendars)) {
    for (calendar in calendars.own) {
      row {
        SettingsRow(
          calendarName(calendar),
          R.drawable.ic_calendar,
          onClick = { onOpen(calendar.id) },
          supporting = shownWords(groupId, calendar),
        )
      }
    }
  }
}

/**
 * The page of a calendar and a group, the two's own, opened from either and titled with the other
 * ([titledByGroup]): 見せる, and while it is on 変更を知らせる. A switch saves as it is turned.
 */
@Composable
fun GroupCalendarPage(groupId: String, calendarId: CalendarId, titledByGroup: Boolean, onBack: () -> Unit) {
  val days = LocalOwnDays.current
  val calendars by days.calendars.collectAsStateWithLifecycle()
  val calendar = calendars.find { it.id == calendarId } ?: return
  val group = pageGroup(groupId)
  val shares = rememberShares(groupId)
  SettingsPage(if (titledByGroup) group?.name.orEmpty() else calendarName(calendar), onBack) { padding ->
    // No switch before what it is is read.
    if (shares == null) return@SettingsPage
    val share = shares.share(calendarId.id)
    LazyColumn(contentPadding = padding) {
      item {
        SettingsSection {
          row { SettingsSwitchRow(stringResource(R.string.calendar_shown), R.drawable.ic_groups, share != null, { days.setShown(groupId, calendarId, it) }) }
          if (share != null) {
            row {
              SettingsSwitchRow(
                stringResource(R.string.calendar_tells),
                R.drawable.ic_notifications,
                calendar.tells(share),
                { days.setTells(groupId, calendarId, it) },
                supporting = stringResource(R.string.calendar_tells_note),
              )
            }
          }
        }
      }
    }
  }
}

/** Whether the group is shown the calendar, and whether its changes are told there, in a row's words; empty, keeping their line, until read. */
@Composable
private fun shownWords(groupId: String, calendar: KeptCalendar): String {
  val shares = rememberShares(groupId) ?: return ""
  val share = shares.share(calendar.id.id)
  return stringResource(if (share == null) R.string.calendar_hidden else if (calendar.tells(share)) R.string.calendar_shown_told else R.string.calendar_shown_untold)
}

/** Which of the person's calendars the group is shown, null until read. */
@Composable
private fun rememberShares(groupId: String): CalendarShares? {
  val values = LocalValues.current
  return rememberRead(values, groupId) { values.calendarShares(groupId) }
}
