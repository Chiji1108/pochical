package app.pochical.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.material3.ripple
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.ShiftMark
import app.pochical.design.Radius
import app.pochical.kit.Look
import app.pochical.kit.MarkStyle
import app.pochical.kit.Blanks
import app.pochical.kit.OffLook
import app.pochical.kit.dayName
import app.pochical.kit.hoursText
import app.pochical.kit.timeChange
import app.pochical.mark
import app.pochical.markSize
import java.time.LocalDate
import androidx.compose.ui.draw.drawWithContent

/** Its height as /design's and iOS's, and the room its date and mark take in a taller day. */
val DAY_FULL_HEIGHT = 64.dp

private val CELL_PADDING = 4.dp
private val DATE_SIZE = 11.dp
private val DATE_LINE = 14.dp
private val NAME_SIZE = 9.dp
private val NAME_LINE = 12.dp

/** How faint a day 完了's question would fill, or an order comes round on, shows its mark. */
private const val PREVIEW_ALPHA = 0.4f


/** What a day of a page is drawn with, as it shows. */
data class DayLook(
  val day: LocalDate,
  val entry: DayEntry?,
  val pattern: Pattern?,
  val note: String?,
  /** The holiday's name, when the day is one. */
  val holiday: String?,
  /** A day of the month before or after, faded whole. */
  val outside: Boolean,
  val isToday: Boolean,
  /** The day opened, or the day being entered, framed in the accent. */
  val isSelected: Boolean = false,
  /** Today framed inside its day; not while entering, where the day being entered is framed. */
  val framesToday: Boolean = true,
  /** A blank day drawn faint with the pattern 完了's question would fill it with, still read as 未入力. */
  val preview: Pattern? = null,
  /** What the day is without a shift, which only a screen reader says: 未入力, 休み, or nothing (spec/calendar.md, Days left blank). */
  val blank: Blanks = Blanks.Unentered,
  /** Its shift drawn faint, as an order being typed comes round past the days typed. */
  val faint: Boolean = false,
  /** How a day off the look leaves blank (休みの見せ方 空白) shows here. */
  val offShown: OffShown = OffShown.Hidden,
  /** Dated with its month, 11/1, as a シフトの期間's page dates the 1st of a month inside it. */
  val withMonth: Boolean = false,
  /** Changed by a member's line of shifts changed: a dot by its date, in the accent (spec/chat.md, Shifts changed). */
  val changed: Boolean = false,
)

/**
 * How the days off the look leaves blank (休みの見せ方 空白) show where they are drawn: left out on
 * the month, or faint while entering and in a day's week, where they are what is being looked at.
 */
enum class OffShown {
  Hidden,
  Faint,
}

/**
 * A day of a month's page, as iOS's DayCell: its date, a memo's highlighter
 * stroke under it, and its shift's mark drawn in [style], with its name under
 * it when the style says so; a day off on a tint of its color, as a mark
 * alone, or blank, as 休みの見せ方 has it; today framed inside the day.
 */
@Composable
fun DayCell(
  look: DayLook,
  height: Dp,
  colorsHoliday: Boolean,
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  enabled: Boolean = true,
  style: Look = LocalDeviceSettings.current.device.look,
  markScale: Float = 1f,
) {
  val colors = LocalThemeColors.current
  val pattern = look.pattern
  val offLook = pattern?.takeIf { it.countsAsOff }?.let { style.options.offLook(it.id) }
  val blank = offLook == OffLook.Blank
  val tile = pattern?.takeIf { offLook == OffLook.Highlight && !look.faint }?.let {
    colors.mark(if (style.colored) it.color else 0)
  }
  val names = style.options.names
  val shape = RoundedCornerShape(Radius.md)
  // The date keeps its size whatever the reader's text size, as iOS's does,
  // so six weeks always fit; its line is centered rather than sitting on the
  // font's own taller line.
  val dateStyle =
    with(LocalDensity.current) {
      TextStyle(
        fontSize = DATE_SIZE.toSp(),
        lineHeight = DATE_LINE.toSp(),
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.Both),
      )
    }
  val nameStyle =
    with(LocalDensity.current) {
      TextStyle(
        fontSize = NAME_SIZE.toSp(),
        lineHeight = NAME_LINE.toSp(),
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.Both),
      )
    }
  val description = description(look)
  Column(
    modifier
      .height(height)
      .clip(shape)
      // Material's focus ring, as the theme draws it, inside the day's own corners, and drawn whole
      // on a faded day too, outside its fading.
      .clickable(interactionSource = null, indication = ripple(focusRingShape = shape), enabled = enabled, role = Role.Button, onClick = onClick)
      .clearAndSetSemantics {
        contentDescription = description
        selected = look.isSelected
      }
      // Faded whole, with its tint and frame, as iOS's.
      .alpha(if (look.outside) 0.35f else 1f)
      .then(if (tile != null) Modifier.background(tile.tint, shape) else Modifier)
      .then(
        when {
          look.isSelected -> Modifier.border(2.dp, colors.accentDefault, shape)
          look.isToday && look.framesToday -> Modifier.border(1.5.dp, colors.accentFocus, shape)
          else -> Modifier
        }
      )
      .padding(vertical = CELL_PADDING),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(2.dp),
  ) {
    Box(Modifier.height(DATE_LINE), contentAlignment = Alignment.Center) {
      if (!look.note.isNullOrEmpty()) {
        // A highlighter stroke over the date's lower half, as in a paper
        // diary; on a day off's tint, the tint's own color a step deeper.
        Box(
          Modifier.matchParentSize()
            .padding(top = 7.dp)
            .offset(y = (-1).dp)
            .background(tile?.noteOnTint ?: colors.calendarNoteMarker, RoundedCornerShape(Radius.xxs))
        )
      }
      Text(
        if (look.withMonth) look.day.periodDayText else look.day.dayOfMonth.toString(),
        style = dateStyle,
        fontWeight =
          when {
            look.isToday -> FontWeight.ExtraBold
            look.outside -> FontWeight.Normal
            else -> FontWeight.SemiBold
          },
        color =
          when {
            look.isToday -> colors.accentDefault
            look.holiday != null && colorsHoliday -> colors.calendarHoliday
            else -> colors.textPrimary
          },
        modifier = Modifier.padding(horizontal = 3.dp).then(if (look.changed) Modifier.changedDot(colors.accentDefault) else Modifier),
      )
    }
    // A preview shows whatever the look: it is what would be filled.
    val mark = pattern?.takeIf { !(blank && look.offShown == OffShown.Hidden) } ?: look.preview
    if (mark != null) {
      val faint = pattern == null || look.faint || blank
      // Letters stand on a tile a little larger; a name under the mark takes some of the room.
      val full = if (style.style == MarkStyle.Badge) (if (names) 22.dp else 26.dp) else if (names) 21.dp else 24.dp
      val room = height - CELL_PADDING * 2 - DATE_LINE - 2.dp - if (names) NAME_LINE + 2.dp else 0.dp
      // The mark, and its name under it, in the middle of the room under the date.
      Column(
        Modifier.fillMaxWidth().weight(1f),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
      ) {
        ShiftMark(
          mark.icon,
          mark.emoji,
          mark.symbol,
          mark.color,
          size = markSize(full * markScale, room),
          modifier = Modifier.alpha(if (faint) PREVIEW_ALPHA else 1f),
          change = look.entry?.let { timeChange(it.start, it.end, mark.time) },
          look = style,
        )
        if (names) {
          Text(
            dayName(mark.name),
            Modifier.height(NAME_LINE).alpha(if (faint) PREVIEW_ALPHA else 1f),
            style = nameStyle,
            color = colors.textSecondary,
            maxLines = 1,
            softWrap = false,
          )
        }
      }
    } else {
      Spacer(Modifier.fillMaxWidth().weight(1f))
    }
  }
}

/** A dot after the date, at its top, clear of its digits and of the corners 早出 and 残業 take on the mark. */
private fun Modifier.changedDot(color: androidx.compose.ui.graphics.Color): Modifier = drawWithContent {
  drawContent()
  val radius = 3.dp.toPx()
  drawCircle(color, radius, androidx.compose.ui.geometry.Offset(size.width + radius, radius))
}

/** What a screen reader hears: the date, a holiday, the shift and its moved hours, and a memo. */
@Composable
private fun description(look: DayLook): String = buildList {
  add(look.day.spokenText(stringResource(R.string.today).takeIf { look.isToday }, look.holiday))
  val blank =
    when (look.blank) {
      Blanks.Unentered -> stringResource(R.string.day_unentered)
      Blanks.Off -> stringResource(R.string.day_blank_off)
      Blanks.None -> null
    }
  (look.pattern?.name ?: blank)?.let(::add)
  val pattern = look.pattern
  val entry = look.entry
  val change = if (pattern != null && entry != null) timeChange(entry.start, entry.end, pattern.time) else null
  if (change != null && pattern?.time != null && entry != null) {
    val moves =
      listOfNotNull(
        stringResource(R.string.day_early).takeIf { change.early },
        stringResource(R.string.day_late).takeIf { change.late },
      )
    val hours = hoursText(entry.start ?: pattern.time.start, entry.end ?: pattern.time.end)
    add("${if (moves.isEmpty()) stringResource(R.string.day_hours_moved) else moves.joinToString("・")} $hours")
  }
  if (!look.note.isNullOrEmpty()) add(stringResource(R.string.day_has_memo))
  if (look.changed) add(stringResource(R.string.shifts_changed_day))
}.joinToString("、")
