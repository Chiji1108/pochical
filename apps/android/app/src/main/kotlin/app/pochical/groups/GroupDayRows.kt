package app.pochical.groups

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.pochical.LocalDeviceSettings
import app.pochical.LocalThemeColors
import app.pochical.R
import app.pochical.calendar.holidayName
import app.pochical.calendar.spokenText
import app.pochical.calendar.weekdayColor
import app.pochical.calendar.weekdayLetter
import app.pochical.design.PochicalTextStyles
import app.pochical.kit.Blanks
import app.pochical.kit.Look
import app.pochical.kit.PhotoShelf
import app.pochical.kit.weekday
import java.time.LocalDate
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.size

// 一覧's table, a row a day: a group's, a column a calendar its members show it, and the person's own
// calendars side by side, a column each (calendar/SideBySide.kt), one piece, so the two read alike.

/** A column of the table: whose days it is by the [name] they are read under, and the [look] their marks are drawn in. */
class DayColumn(val name: String, val look: Look)

/** The group's [rows] as columns, each one's marks in its owner's shape. */
@Composable
fun rememberMemberColumns(rows: List<MemberRow>): List<DayColumn> {
  val look = LocalDeviceSettings.current.device.look
  val names = rows.map { it.spokenName() }
  return remember(rows, names, look) { rows.mapIndexed { index, row -> DayColumn(names[index], look.drawing(row.member)) } }
}

/** How much of a column fits across 一覧 (/design's densityOf): names up to four, marks alone up to seven; more scroll sideways. */
enum class DayRowsDensity {
  Names,
  Marks,
  Scroll;

  /** A column: shared out across the screen, or as wide as a mark when they scroll. */
  val columnWidth: Dp?
    get() = if (this == Scroll) 40.dp else null

  companion object {
    fun of(columns: Int) =
      when {
        columns <= 4 -> Names
        columns <= 7 -> Marks
        else -> Scroll
      }
  }
}

/** The width of a day's date at the start of its row. */
private val DATE_WIDTH = 46.dp

/** Today's bar at a row's start, where every row keeps the room for it. */
private val TODAY_BAR = 3.dp

/** A column's face, and the room between it and its name. */
private val HEAD_FACE = 24.dp
private val HEAD_GAP = 4.dp

/** A calendar's name under its owner's face, where a column has no room beside it. */
private val CAPTION_SIZE = 10.dp

/** A column, shared out across the row or as wide as [DayRowsDensity.columnWidth]. */
private fun Modifier.column(row: RowScope, density: DayRowsDensity): Modifier =
  density.columnWidth?.let { width(it) } ?: with(row) { weight(1f) }

/**
 * 一覧's heading over a group (/design's DayRowsTable): each of its [rows] a column, its owner's face,
 * which shows what its marks mean ([onFace]), and its title while few, one of its own name over its
 * owner's; with more, only those of their own name are named, small under the face.
 */
@Composable
fun GroupDayHeader(rows: List<MemberRow>, groupId: String, meId: String?, sideways: ScrollState?, onFace: ((MemberRow) -> Unit)?, modifier: Modifier = Modifier) {
  // Every column keeps the line under its head where one has it, so the heads stand level.
  val captioned = rows.any { it.shown.named }
  DayRowsHeader(rows.size, sideways, modifier) { index, density, column ->
    val row = rows[index]
    val face = column.face(row, onFace)
    if (density == DayRowsDensity.Names) {
      Box(face, contentAlignment = Alignment.Center) {
        Column {
          Row(horizontalArrangement = Arrangement.spacedBy(HEAD_GAP), verticalAlignment = Alignment.CenterVertically) {
            HeadAvatar(row, groupId, meId)
            Text(
              row.title(),
              style = PochicalTextStyles.footnote,
              fontWeight = FontWeight.SemiBold,
              color = LocalThemeColors.current.textPrimary,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
          }
          if (captioned) HeadCaption(if (row.shown.named) row.member.name else "", PochicalTextStyles.caption2.fontSize, Modifier.padding(start = HEAD_FACE + HEAD_GAP))
        }
      }
    } else {
      Column(face, horizontalAlignment = Alignment.CenterHorizontally) {
        HeadAvatar(row, groupId, meId)
        // As large as the column takes at any text size, as the month's names are (DayCell).
        if (captioned) HeadCaption(if (row.shown.named) row.title() else "", with(LocalDensity.current) { CAPTION_SIZE.toSp() })
      }
    }
  }
}

/** The small line under a column's head, none said by an empty one. A line of Japanese fits its height whole, so an empty one is as tall. */
@Composable
private fun HeadCaption(text: String, size: TextUnit, modifier: Modifier = Modifier) =
  Text(
    text,
    modifier,
    color = LocalThemeColors.current.textSecondary,
    maxLines = 1,
    overflow = TextOverflow.Ellipsis,
    style = LocalTextStyle.current.copy(fontSize = size, lineHeight = 1.5.em, lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)),
  )

@Composable
private fun HeadAvatar(row: MemberRow, groupId: String, meId: String?) =
  MemberAvatar(row.member.name, row.member.photoId, PhotoShelf.Group(groupId), HEAD_FACE, me = row.member.userId == meId)

/** A column's head over a group: pressed, what the row's marks mean. */
@Composable
private fun Modifier.face(row: MemberRow, onFace: ((MemberRow) -> Unit)?): Modifier {
  val spoken = row.spokenName()
  return this
    .then(if (onFace != null) Modifier.clickable(role = Role.Button, onClickLabel = stringResource(R.string.legend_open)) { onFace(row) } else Modifier)
    .padding(horizontal = 4.dp)
    .clearAndSetSemantics { contentDescription = spoken }
}

/**
 * The table's heading, each of its [columns] headed by [head], by its place and in its width's
 * modifier. Many follow the rows sideways ([sideways]), the first kept over its pinned column.
 */
@Composable
fun DayRowsHeader(columns: Int, sideways: ScrollState?, modifier: Modifier = Modifier, head: @Composable (index: Int, density: DayRowsDensity, modifier: Modifier) -> Unit) {
  val colors = LocalThemeColors.current
  val density = DayRowsDensity.of(columns)
  Column(modifier) {
    Row(Modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
      Box(Modifier.width(DATE_WIDTH))
      if (sideways != null) {
        if (columns > 0) head(0, density, Modifier.width(density.columnWidth!!))
        Row(Modifier.weight(1f).sideways(sideways, colors.separator)) {
          for (index in 1 until columns) head(index, density, Modifier.width(density.columnWidth!!))
        }
      } else {
        for (index in 0 until columns) head(index, density, Modifier.column(this, density))
      }
    }
    HorizontalDivider(color = colors.separator)
  }
}

/**
 * A day of 一覧, a row across every column (/design's DayRow): its date and weekday, today barred in
 * the accent, then each column's mark, named while few. A day off is on its tile; a day everyone is off
 * one band along the row, and the picked day framed the same way. The whole row picks the day
 * ([onPick]; none for a picture of one and for the calendars side by side, whose days open nothing).
 * Scrolling [sideways], the date and the first column (the viewer's own) stay at the start.
 */
@Composable
fun DayRow(
  day: LocalDate,
  columns: List<DayColumn>,
  shifts: List<MemberShift?>,
  /** What each column's day is without a shift, as its calendar means it; none on a day with one. */
  blanks: List<Blanks?>,
  together: Boolean,
  picked: Boolean,
  today: LocalDate,
  country: String,
  sideways: ScrollState?,
  onPick: ((LocalDate) -> Unit)?,
  modifier: Modifier = Modifier,
  /** Each member's day changed by a line of their shifts changed, dotted after its shift (spec/chat.md, Shifts changed). */
  changed: List<Boolean> = emptyList(),
) {
  val colors = LocalThemeColors.current
  val density = DayRowsDensity.of(columns.size)
  val changedWord = stringResource(R.string.shifts_changed_day)
  fun changedAt(index: Int) = changed.getOrElse(index) { false }
  val words = shiftWords()
  val togetherWord = stringResource(R.string.together_day)
  val todayWord = stringResource(R.string.today)
  val isToday = day == today
  Column(modifier) {
  Row(
    Modifier.fillMaxWidth()
      .height(IntrinsicSize.Min)
      .heightIn(min = 36.dp)
      .dayMarks(band = colors.accentContainer.takeIf { together }, frame = colors.accentDefault.takeIf { picked }, inset = TODAY_BAR + 3.dp, vertical = 3.dp)
      .then(if (onPick != null) Modifier.clickable(role = Role.Button) { onPick(day) } else Modifier)
      .clearAndSetSemantics {
        contentDescription =
          spokenGroupDay(
            day.spokenText(todayWord.takeIf { isToday }, day.holidayName(country)),
            togetherWord.takeIf { together },
            columns.mapIndexed { index, column ->
              val said = spokenShift(column.name, shifts[index]?.pattern?.name, shifts[index]?.change, words, blanks[index] ?: Blanks.Unentered)
              if (changedAt(index)) "${said ?: column.name}、$changedWord" else said
            },
          )
        if (onPick != null) selected = picked
      },
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Box(Modifier.width(TODAY_BAR).fillMaxHeight().then(if (isToday) Modifier.background(colors.accentDefault) else Modifier))
    DateLabel(day, isToday, country)
    if (sideways != null) {
      if (columns.isNotEmpty()) Cell(columns[0], shifts[0], blanks[0], words, density, together, changedAt(0), Modifier.width(density.columnWidth!!))
      Row(Modifier.weight(1f).sideways(sideways, colors.separator)) {
        for (index in 1 until columns.size) {
          Cell(columns[index], shifts[index], blanks[index], words, density, together, changedAt(index), Modifier.width(density.columnWidth!!))
        }
      }
    } else {
      columns.forEachIndexed { index, column -> Cell(column, shifts[index], blanks[index], words, density, together, changedAt(index), Modifier.column(this, density)) }
    }
  }
  HorizontalDivider(color = colors.separator)
  }
}

@Composable
private fun DateLabel(day: LocalDate, isToday: Boolean, country: String) {
  val colors = LocalThemeColors.current
  val week = LocalDeviceSettings.current.device.week
  val tone = if (isToday) colors.accentDefault else weekdayColor(day.weekday, day.holidayName(country) != null, week, colors.textPrimary)
  Row(Modifier.width(DATE_WIDTH - TODAY_BAR).padding(start = 9.dp)) {
    Text(day.dayOfMonth.toString(), Modifier.alignByBaseline(), style = PochicalTextStyles.caption, fontWeight = if (isToday) FontWeight.ExtraBold else FontWeight.SemiBold, color = tone)
    Text(weekdayLetter(day.weekday), Modifier.alignByBaseline().padding(start = 3.dp), fontSize = 9.sp, color = tone)
  }
}

@Composable
private fun Cell(
  column: DayColumn,
  shift: MemberShift?,
  blank: Blanks?,
  words: ShiftWords,
  density: DayRowsDensity,
  together: Boolean,
  changed: Boolean,
  modifier: Modifier,
) {
  val colors = LocalThemeColors.current
  val tiled = shift?.pattern?.countsAsOff == true && !together
  Row(
    modifier.heightIn(min = 36.dp).dayMarks(band = colors.accentContainer.takeIf { tiled }, frame = null, inset = 3.dp, vertical = 3.dp).padding(horizontal = 4.dp),
    horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    if (shift != null) {
      MemberMark(shift, column.look, 16.dp)
      if (density == DayRowsDensity.Names) {
        Text(shift.pattern.name, Modifier.weight(1f, fill = false), fontSize = 11.sp, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
      }
      // A day changed, after the shift, as 1人ずつ dots its date.
      if (changed) Box(Modifier.size(6.dp).background(colors.accentDefault, CircleShape))
    } else {
      // 未入力, or its dot without names; 休み for a blank day off; nothing for one of plans.
      val said = if (blank == Blanks.Unentered && density != DayRowsDensity.Names) "・" else words.blank(blank ?: Blanks.Unentered)
      if (said != null) Text(said, fontSize = 10.sp, color = colors.textDisabled, maxLines = 1)
    }
  }
}

/**
 * The part of a table of many columns that scrolls sideways, every row and the heading on one [state], so
 * they move together; with no overscroll of its own, which would move the row under the finger
 * apart from the rest, and an edge at its start while others pass under the pinned columns.
 */
private fun Modifier.sideways(state: ScrollState, edge: Color): Modifier =
  drawWithContent {
      drawContent()
      if (state.value > 0) drawLine(edge, Offset.Zero, Offset(0f, size.height), strokeWidth = 1.dp.toPx())
    }
    .horizontalScroll(state, overscrollEffect = null)
