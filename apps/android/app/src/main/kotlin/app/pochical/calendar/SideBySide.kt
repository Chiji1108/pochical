package app.pochical.calendar

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.design.PochicalTextStyles
import app.pochical.groups.DayColumn
import app.pochical.groups.DayRow
import app.pochical.groups.DayRowsDensity
import app.pochical.groups.DayRowsHeader
import app.pochical.groups.MemberShift
import java.time.LocalDate
import java.time.YearMonth

/**
 * Several of the person's [calendars] side by side (spec/calendar.md, Calendars: Side by side), as
 * /design's SideBySide: each month of [pager] a table, a row a day and a column a calendar, drawn by
 * the pieces a group's 一覧 draws its members by, in the person's own スタイル. To look over: a day
 * opens nothing, and a tap on a calendar's name shows it alone. This month's rows are [thisMonth]'s,
 * which the screen opens on today; another month's start from its 1st.
 */
@Composable
internal fun SideBySide(
  calendars: List<OwnCalendar>,
  pager: PagerState,
  range: CalendarRange,
  today: LocalDate,
  country: String,
  thisMonth: LazyListState,
  modifier: Modifier = Modifier,
) {
  val days = LocalOwnDays.current
  val kept by days.calendars.collectAsStateWithLifecycle()
  val look = LocalDeviceSettings.current.device.look
  val columns = calendars.map { shown -> DayColumn(kept.find { it.id == shown.id }?.let { calendarName(it) }.orEmpty(), look) }
  val sideways = if (DayRowsDensity.of(columns.size) == DayRowsDensity.Scroll) rememberScrollState() else null
  Column(modifier) {
    DayRowsHeader(columns.size, sideways, Modifier.padding(horizontal = SCREEN_EDGE)) { index, density, column ->
      CalendarHead(columns[index].name, density, column) { days.show(calendars[index].id) }
    }
    MonthPager(pager, range, Modifier.weight(1f)) { month, page ->
      val dates = remember(month) { (1..month.lengthOfMonth()).map(month::atDay) }
      val shifts = remember(calendars, month) { calendars.map { it.shifts(month) } }
      LazyColumn(page.fillMaxSize(), state = if (month == YearMonth.from(today)) thisMonth else rememberLazyListState()) {
        items(dates) { day ->
          DayRow(
            day,
            columns,
            shifts.map { it[day] },
            calendars.mapIndexed { index, calendar -> calendar.blank(day).takeIf { day !in shifts[index] } },
            together = false,
            picked = false,
            today = today,
            country = country,
            sideways = sideways,
            onPick = null,
            modifier = Modifier.padding(horizontal = SCREEN_EDGE),
          )
        }
        // Clear of the navigation bar beside a rail, a tablet's; the tab bar takes it on a phone.
        item { Spacer(Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))) }
      }
    }
  }
}

/** A calendar's name over its column, which shows it alone: smaller and over two lines where the columns are narrow. */
@Composable
private fun CalendarHead(name: String, density: DayRowsDensity, modifier: Modifier, onShow: () -> Unit) {
  val few = density == DayRowsDensity.Names
  Box(
    modifier.clickable(role = Role.Button, onClickLabel = stringResource(R.string.calendar_show_alone), onClick = onShow).heightIn(min = 24.dp).padding(horizontal = if (few) 4.dp else 2.dp),
    contentAlignment = Alignment.Center,
  ) {
    Text(
      name,
      style = if (few) PochicalTextStyles.footnote else PochicalTextStyles.caption2,
      fontWeight = FontWeight.SemiBold,
      color = LocalThemeColors.current.textPrimary,
      textAlign = TextAlign.Center,
      maxLines = if (few) 1 else 2,
      overflow = TextOverflow.Ellipsis,
    )
  }
}

/** Each day of [month] that shows a shift of the calendar's, as the table draws it. */
private fun OwnCalendar.shifts(month: YearMonth): Map<LocalDate, MemberShift> {
  val byId = patterns.associateBy { it.id }
  return shown(month.atDay(1), month.atEndOfMonth())
    .mapNotNull { (day, entry) -> byId[entry.shift]?.let { day to MemberShift(it, entry.start, entry.end) } }
    .toMap()
}
