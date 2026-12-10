package app.pochical

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import app.pochical.calendar.shortMonth
import app.pochical.calendar.weekdayLetter
import app.pochical.calendar.weekdayName
import app.pochical.kit.ChosenWeek
import app.pochical.kit.weekday
import java.time.LocalDate
import java.time.YearMonth

/**
 * The calendar's frame, スタイル's last sections, every calendar's alike (spec/calendar.md), in the
 * order it comes down the calendar: 月と曜日, what a tap on the month's name does, the day the week
 * starts on, and the days that take a color of their own. Each change is kept as it is picked.
 */
fun LazyListScope.calendarFrame(settings: DeviceSettingsState, today: LocalDate) {
  val device = settings.device
  fun changeWeek(change: (ChosenWeek) -> ChosenWeek) = settings.change { it.copy(chosenWeek = change(it.chosenWeek)) }
  // The month's name and the weekdays' together: a heading reads in one language, so English names both.
  item {
    SectionHeader(stringResource(R.string.calendar_names))
    val month = YearMonth.from(today)
    val weekday = today.weekday
    ChoiceButtons(
      listOf(false, true),
      device.heading.english,
      { english -> "${month.shortMonth(english)}・${weekdayName(weekday, english)}" },
      { english -> stringResource(if (english) R.string.calendar_names_english else R.string.calendar_names_japanese) },
    ) { english -> settings.change { it.copy(chosenHeading = it.chosenHeading.copy(english = english)) } }
  }
  // おたのしみ lights a sky over the calendar's month, a tap on its name drifting it to another;
  // never before the first tap, not even in the preview above.
  item {
    SectionHeader(stringResource(R.string.calendar_name_tap))
    ChoiceButtons(
      listOf(false, true),
      device.heading.surprise,
      { surprise -> stringResource(if (surprise) R.string.calendar_name_tap_surprise else R.string.calendar_pick_month) },
    ) { surprise -> settings.change { it.copy(chosenHeading = it.chosenHeading.copy(surprise = surprise)) } }
  }
  item {
    SectionHeader(stringResource(R.string.calendar_week_start))
    ChoiceButtons(
      (0..6).toList(),
      device.week.start,
      { weekdayLetter(it) },
      { stringResource(R.string.calendar_weekday, weekdayLetter(it)) },
    ) { start -> changeWeek { it.copy(start = start) } }
  }
  item {
    val colors = LocalThemeColors.current
    SettingsSection(stringResource(R.string.calendar_colored_days), footnote = stringResource(R.string.calendar_colored_days_note)) {
      row { ColoredDay(R.string.calendar_saturday, colors.calendarSaturday, device.week.saturday) { on -> changeWeek { it.copy(saturday = on) } } }
      row { ColoredDay(R.string.calendar_sunday, colors.calendarHoliday, device.week.sunday) { on -> changeWeek { it.copy(sunday = on) } } }
      row { ColoredDay(R.string.calendar_holiday, colors.calendarHoliday, device.week.holiday) { on -> changeWeek { it.copy(holiday = on) } } }
    }
  }
}

/** A day that takes a color of its own: its name after a dot of that color, and a switch. */
@Composable
private fun ColoredDay(name: Int, color: Color, on: Boolean, onChange: (Boolean) -> Unit) {
  SettingsSwitchRow(
    stringResource(name),
    icon = null,
    checked = on,
    onCheckedChange = onChange,
    leading = { Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) { Box(Modifier.size(12.dp).background(color, CircleShape)) } },
  )
}
