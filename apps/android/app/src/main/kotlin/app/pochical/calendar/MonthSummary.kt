package app.pochical.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.pochical.ListSheet
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.ShiftMark
import app.pochical.design.PochicalTextStyles
import app.pochical.design.Radius
import app.pochical.kit.Blanks
import app.pochical.kit.Period
import java.time.YearMonth
import kotlin.math.roundToInt
import kotlin.math.sign

// 今月のお休み under the calendar and 今月の内訳 it opens (spec/calendar.md, The month;
// /design's MonthSummary and BreakdownSheet; iOS's MonthSummary.swift).

/**
 * A page's days by what they show: each pattern in the person's order with its days, its blank days
 * off ([blankOff], under 休み) and how many show no shift (未入力, none under 何もない); a シフトの期間's
 * page ([byPeriod]) is named by its days.
 */
data class PageBreakdown(
  val page: Period,
  val byPeriod: Boolean,
  val counts: List<Pair<Pattern, Int>>,
  val unfilled: Int,
  val blanks: Blanks = Blanks.Unentered,
  val blankOff: Int = 0,
)

/**
 * What 今月のお休み counts on the page: its days off, archived patterns' too, and its blank days off
 * under 休み; under 何もない, its plans (今月の予定), the days that show one.
 */
fun OwnCalendar.summaryCount(page: Period): Int = summary(page.first, page.last).let { it.plans ?: it.daysOff ?: 0 }

/** 今月の内訳, or 期間の内訳, of [page]. */
fun OwnCalendar.breakdown(page: Period, byPeriod: Boolean): PageBreakdown {
  val summary = summary(page.first, page.last)
  val byId = patterns.associateBy { it.id }
  return PageBreakdown(
    page,
    byPeriod,
    summary.counts.mapNotNull { (id, days) -> byId[id]?.let { it to days } },
    summary.unfilled,
    blanks,
    summary.blankOff,
  )
}

/**
 * 今月のお休み, or 〇月のお休み away from this month, or この期間のお休み on a シフトの期間's pages
 * ([byPeriod]); for a calendar of plans ([plans]), 今月の予定 N件 the same way: a rounded row, the
 * label quiet, the number in the accent, opening 今月の内訳. The month and its count crossfade in
 * place as the pages move (`pages` as [MonthName] reads them), so the row is right as a page lands
 * while the heading above rolls; the words around them stay put. With reduced motion they just
 * change. Pages are named by the month they start in.
 */
@Composable
fun MonthSummary(
  pages: () -> Float,
  monthAt: (Int) -> YearMonth,
  thisMonth: YearMonth,
  byPeriod: Boolean,
  reduceMotion: Boolean,
  plans: Boolean,
  count: (YearMonth) -> Int,
  onOpen: (YearMonth) -> Unit,
  modifier: Modifier = Modifier,
) {
  val colors = LocalThemeColors.current
  // Only the months are read as the pages move; how far between them is read as it is drawn.
  val page by remember { derivedStateOf { pages().roundToInt() } }
  val toward by remember(reduceMotion) { derivedStateOf { if (reduceMotion) 0 else (pages() - page).sign.toInt() } }
  val share = { if (reduceMotion) 0f else pages() - page }
  val month = monthAt(page)
  val coming = monthAt(page + toward)
  val thisMonthName = stringResource(R.string.calendar_this_month)
  val thisPeriodName = stringResource(R.string.calendar_this_period)
  fun name(of: YearMonth) =
    when {
      byPeriod -> thisPeriodName
      of == thisMonth -> thisMonthName
      else -> of.monthText
    }
  val spoken = stringResource(if (plans) R.string.summary_plans_spoken else R.string.summary_days_off_spoken, name(month), count(month))
  val label = PochicalTextStyles.footnote.copy(color = colors.textSecondary)
  val number =
    PochicalTextStyles.footnote.copy(
      fontSize = 25.sp,
      fontWeight = FontWeight.SemiBold,
      color = colors.accentDefault,
      fontFeatureSettings = "tnum",
    )
  Row(
    modifier
      .fillMaxWidth()
      .clip(RoundedCornerShape(Radius.xxl))
      .background(colors.fillQuaternary)
      .clickable(onClickLabel = stringResource(R.string.summary_open), role = Role.Button) { onOpen(month) }
      .clearAndSetSemantics { contentDescription = spoken }
      .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    // The label and the count are each centred in the row, as on iOS; only the words of one share a
    // baseline, so the label does not hang from the larger number's.
    Row {
      BlendingText(name(month), name(coming), share, rolls = false, label, Modifier.alignByBaseline())
      Text(stringResource(if (plans) R.string.summary_plans else R.string.summary_days_off), Modifier.alignByBaseline(), style = label)
    }
    Spacer(Modifier.weight(1f))
    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
      BlendingText(count(month).toString(), count(coming).toString(), share, rolls = false, number, Modifier.alignByBaseline())
      Text(stringResource(if (plans) R.string.summary_plans_unit else R.string.summary_days), Modifier.alignByBaseline(), style = label.copy(color = colors.accentDefault))
    }
    Spacer(Modifier.width(12.dp))
    Icon(painterResource(R.drawable.ic_chevron_right), null, Modifier.size(16.dp), tint = colors.textQuaternary)
  }
}

/**
 * 今月の内訳, or 期間の内訳: how many days of each pattern, the blank days off under 休み
 * (入れていない日（休み）) and how many still blank (未入力, none for a calendar of plans), then the
 * page's length, in Material's bottom sheet, half the screen or all of it for many patterns.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MonthBreakdownSheet(breakdown: PageBreakdown, onDismiss: () -> Unit) {
  val colors = LocalThemeColors.current
  val byPeriod = breakdown.byPeriod
  ListSheet(onDismiss, stringResource(if (byPeriod) R.string.breakdown_period_title else R.string.breakdown_title)) {
    item {
      Text(
        if (byPeriod) breakdown.page.yearText else breakdown.page.month.monthWithYear(LocalDeviceSettings.current.device.heading.english),
        style = MaterialTheme.typography.bodyMedium,
        color = colors.textSecondary,
        modifier = Modifier.padding(start = 24.dp, end = 24.dp, bottom = 8.dp),
      )
    }
    items(breakdown.counts, key = { it.first.id }) { (pattern, days) ->
      ListItem(
        headlineContent = { Text(pattern.name) },
        leadingContent = { ShiftMark(pattern.icon, pattern.emoji, pattern.symbol, pattern.color, 22.dp) },
        trailingContent = { Days(days) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
      )
    }
    if (breakdown.blanks == Blanks.Off) {
      item {
        ListItem(
          headlineContent = { Text(stringResource(R.string.breakdown_blank_off), color = colors.textTertiary) },
          trailingContent = { Days(breakdown.blankOff) },
          colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        )
      }
    }
    if (breakdown.blanks != Blanks.None) {
      item {
        ListItem(
          headlineContent = { Text(stringResource(R.string.breakdown_unfilled), color = colors.textTertiary) },
          trailingContent = { Days(breakdown.unfilled) },
          colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        )
      }
    }
    item {
      Text(
        stringResource(if (byPeriod) R.string.breakdown_period_length else R.string.breakdown_length, breakdown.page.length),
        style = MaterialTheme.typography.bodyMedium,
        color = colors.textSecondary,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp),
      )
    }
  }
}

@Composable
private fun Days(count: Int) {
  Text(
    stringResource(R.string.breakdown_days, count),
    style = MaterialTheme.typography.titleMedium,
    color = LocalThemeColors.current.accentDefault,
  )
}
