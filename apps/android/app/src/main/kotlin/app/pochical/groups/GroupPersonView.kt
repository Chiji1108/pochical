package app.pochical.groups

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.calendar.DAY_FULL_HEIGHT
import app.pochical.calendar.DayCell
import app.pochical.calendar.DayEntry
import app.pochical.calendar.DayLook
import app.pochical.calendar.MonthGrid
import app.pochical.calendar.MonthPicker
import app.pochical.calendar.WeekdayRow
import app.pochical.calendar.holidayName
import app.pochical.calendar.monthGridHeight
import app.pochical.calendar.monthWeeks
import app.pochical.calendar.PagerMonthName
import app.pochical.calendar.yearMonthText
import app.pochical.design.PochicalTextStyles
import app.pochical.design.Radius
import app.pochical.kit.Blanks
import app.pochical.kit.GroupMember
import app.pochical.kit.ORIGINAL_CALENDAR
import app.pochical.kit.OffLook
import app.pochical.kit.sharesDaysOff
import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.launch

/** How many months either side of this one 1人ずつ's pages hold. */
private const val PERSON_SPAN = 24

/**
 * Whom 1人ずつ opens on, from a member's shifts changed: [person], at [month], the days [changed]
 * dotted while they are shown (spec/chat.md, Shifts changed).
 */
data class PersonOpening(val person: String, val month: YearMonth?, val changed: Set<LocalDate>)

/**
 * 1人ずつ (/design's PeoplePicker and PersonPager): one calendar of one member's at a time, picked from a
 * row of them, its month in the same kind of calendar as the viewer's own, swiped a month at a time
 * under the weekdays, in their own shape. On a calendar of shifts, a day both they and the viewer are
 * off, in every calendar of shifts they show, is framed; the month's みんな休み is under it.
 * Opened from a member's shifts changed ([opening]), it starts on them and dots the days changed.
 */
@Composable
fun GroupPersonView(
  members: List<GroupMember>,
  groupId: String,
  meId: String?,
  today: LocalDate,
  country: String,
  picked: LocalDate?,
  onPick: (LocalDate) -> Unit,
  onTogether: (YearMonth) -> Unit,
  daysOf: (YearMonth) -> GroupDays,
  modifier: Modifier = Modifier,
  opening: PersonOpening? = null,
) {
  val colors = LocalThemeColors.current
  val settings = LocalDeviceSettings.current
  val bothOffWord = stringResource(R.string.person_both_off_short)
  val thisMonth = YearMonth.from(today)
  // Which row it shows, until picked the first of someone not the viewer; kept as the activity is made
  // anew. Opened from a line, on the calendar the line is of, else that member's first while they show one.
  val rows = remember(members) { members.rows }
  var pickedRow by rememberSaveable { mutableStateOf(opening?.let { MemberRow.key(it.person, ORIGINAL_CALENDAR) }) }
  val row =
    rows.firstOrNull { it.key == pickedRow }
      ?: rows.firstOrNull { it.member.userId == opening?.person }
      ?: rows.firstOrNull { it.member.userId != meId }
      ?: rows.firstOrNull()
      ?: return
  val person = row.member
  // The viewer, while days off can be shared with the one shown: on a page of plans nothing shows why a day would be framed.
  val me = members.firstOrNull { it.userId == meId && it.userId != person.userId && it.shifts.isNotEmpty() }?.takeIf { row.shown.days.sharesDaysOff }
  fun pageOf(target: YearMonth) = (PERSON_SPAN + ChronoUnit.MONTHS.between(thisMonth, target).toInt()).coerceIn(0, PERSON_SPAN * 2)
  // On the picked day's month, as the list goes to the picked day.
  val pages = rememberPagerState(initialPage = pageOf(picked?.let(YearMonth::from) ?: opening?.month ?: thisMonth)) { PERSON_SPAN * 2 + 1 }
  val changed = opening?.changed?.takeIf { opening.person == person.userId && row.tellsChanges }.orEmpty()
  val scope = rememberCoroutineScope()
  var choosingMonth by rememberSaveable { mutableStateOf(false) }
  fun monthAt(page: Int): YearMonth = thisMonth.plusMonths((page - PERSON_SPAN).toLong())
  val month = monthAt(pages.currentPage)
  fun turnTo(target: YearMonth) = scope.launch { pages.animateScrollToPage(pageOf(target)) }

  Column(modifier.verticalScroll(rememberScrollState()).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    LazyRow(
      contentPadding = PaddingValues(horizontal = 16.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      items(rows, key = { it.key }) { RowChip(it, groupId, selected = it.key == row.key, onClick = { pickedRow = it.key }, me = it.member.userId == meId) }
    }
    MonthRow(
      month,
      back = if (month == thisMonth) null else stringResource(R.string.calendar_this_month),
      onChoose = { choosingMonth = true },
      onBack = { turnTo(thisMonth) },
    ) {
      PagerMonthName(
        pages,
        ::monthAt,
        { it.yearMonthText },
        PochicalTextStyles.headline.copy(color = LocalThemeColors.current.textPrimary),
      )
    }
    WeekdayRow(settings.device.week, Modifier.padding(horizontal = 16.dp))
    // Their marks in their own shape, the rest of the look the viewer's; shift names and days off
    // always shown, whatever the viewer's look, so no list of their patterns is needed.
    val theirs =
      remember(settings.device.look, person) {
        settings.device.look.drawing(person).withOptions { it.copy(names = true, off = OffLook.Highlight, offs = emptyMap()) }
      }
    HorizontalPager(pages, Modifier.fillMaxWidth().height(monthGridHeight(DAY_FULL_HEIGHT)), verticalAlignment = Alignment.Top) { page ->
      val shown = thisMonth.plusMonths((page - PERSON_SPAN).toLong())
      val weeks = remember(shown, settings.device.week.start) { monthWeeks(shown, settings.device.week.start) }
      val pageDays = daysOf(shown)
      MonthGrid(weeks, DAY_FULL_HEIGHT, Modifier.padding(horizontal = 16.dp)) { _, day ->
        val outside = YearMonth.from(day) != shown
        val shift = if (outside) null else pageDays.shift(row, day)
        // Both off, a blank day off of either among them, as みんな休み counts it.
        val bothOff = !outside && me != null && pageDays.off(person, day) && pageDays.off(me, day)
        Box(
          Modifier.weight(1f).semantics(mergeDescendants = true) { if (bothOff) stateDescription = bothOffWord },
        ) {
          DayCell(
            DayLook(
              day = day,
              entry = shift?.let { DayEntry(it.pattern.id, it.start, it.end, emptyList()) },
              pattern = shift?.pattern,
              blank = if (outside) Blanks.Unentered else pageDays.blank(row, day) ?: Blanks.Unentered,
              note = null,
              holiday = day.holidayName(country),
              outside = outside,
              isToday = day == today,
              isSelected = day == picked,
              changed = !outside && day in changed,
            ),
            height = DAY_FULL_HEIGHT,
            colorsHoliday = settings.device.week.holiday,
            onClick = { onPick(day) },
            modifier =
              Modifier.fillMaxWidth().then(
                if (bothOff && day != picked) Modifier.border(1.5.dp, colors.accentBorder, RoundedCornerShape(Radius.md)) else Modifier
              ),
            enabled = !outside,
            style = theirs,
          )
        }
      }
    }
    if (changed.isNotEmpty()) {
      Text(stringResource(R.string.shifts_changed_days_note), Modifier.padding(horizontal = 20.dp), style = PochicalTextStyles.footnote, color = colors.textTertiary)
    }
    if (me != null) {
      Text(stringResource(R.string.person_both_off), Modifier.padding(horizontal = 20.dp), style = PochicalTextStyles.footnote, color = colors.textTertiary)
    }
    val together = daysOf(month).together
    TogetherSummary(
      togetherTitle(month, thisMonth),
      together,
      onOpen = { onTogether(month) },
      modifier = Modifier.padding(horizontal = 16.dp),
    )
  }
  if (choosingMonth) {
    MonthPicker(month, thisMonth.minusMonths(PERSON_SPAN.toLong())..thisMonth.plusMonths(PERSON_SPAN.toLong()), onPick = { turnTo(it) }, onDismiss = { choosingMonth = false })
  }
}
