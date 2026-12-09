package app.pochical.widgets

import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import androidx.datastore.preferences.core.Preferences
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.compose
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.state.getAppWidgetState
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.ContentScale
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.state.PreferencesGlanceStateDefinition
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.pochical.MainActivity
import app.pochical.PochicalApplication
import app.pochical.R
import app.pochical.calendar.fullText
import app.pochical.calendar.holidayCountry
import app.pochical.calendar.holidayName
import app.pochical.calendar.shortMonth
import app.pochical.calendar.weekdayName
import app.pochical.design.Theme
import app.pochical.design.ThemeColors
import app.pochical.kit.DayTone
import app.pochical.kit.DeviceSettings
import app.pochical.kit.OffLook
import app.pochical.kit.OwnCalendar
import app.pochical.kit.WidgetDay
import app.pochical.kit.dayLink
import app.pochical.kit.dayName
import app.pochical.kit.weekday
import app.pochical.mark
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZonedDateTime
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map

// The pieces every kind of widget draws days with (iOS's WidgetParts.swift; /design's
// design-widgets.tsx): the colors, a day's mark or dash and its name, a day off's look, the memo's
// stroke, the words a day is written and read in, and where a tap opens the app.

/**
 * The widget's colors (spec/widgets.md, Colors): the ground and words the wallpaper's (Material
 * You, Glance's own), and what carries meaning the テーマ's, light or dark as the launcher draws.
 */
class WidgetColors(theme: Theme) {
  private val light = theme.colors(dark = false)
  private val dark = theme.colors(dark = true)

  private fun of(role: (ThemeColors) -> Color): ColorProvider = ColorProvider(day = role(light), night = role(dark))

  val ground: ColorProvider
    @Composable get() = GlanceTheme.colors.surface

  val words: ColorProvider
    @Composable get() = GlanceTheme.colors.onSurface

  val secondary: ColorProvider
    @Composable get() = GlanceTheme.colors.onSurfaceVariant

  /** Lines: Glance's roles have no outlineVariant, and surfaceVariant is the nearest to it. */
  val line: ColorProvider
    @Composable get() = GlanceTheme.colors.surfaceVariant

  /** Quieter than secondary words: a dash's, and a weekday's without a color of its own. */
  val quiet: ColorProvider
    @Composable get() = GlanceTheme.colors.outline

  /** Today's date and frame: the calendar's accent, as the marks keep the テーマ's. */
  val accent = of { it.accentDefault }
  val accentFrame = of { it.accentFocus }
  val holiday = of { it.calendarHoliday }
  val saturday = of { it.calendarSaturday }
  val noteMarker = of { it.calendarNoteMarker }

  /** A day off in the group's tables: the テーマ's light tint, whatever the pattern. */
  val groupTint = of { it.accentContainer }

  fun mark(slot: Int) = of { it.mark(slot).color }

  fun markTint(slot: Int) = of { it.mark(slot).tint }

  /** A memo's stroke on a day off's tile: the tile's color a step deeper. */
  fun noteOnTint(slot: Int) = of { it.mark(slot).noteOnTint }

  /** A weekday's color over a column of days: Sunday's and Saturday's as the person colors them, else quiet. */
  @Composable
  fun weekday(tone: DayTone): ColorProvider =
    when (tone) {
      DayTone.Holiday -> holiday
      DayTone.Saturday -> saturday
      DayTone.Plain -> quiet
    }
}

/** What a widget is drawn from: the entry, and the settings it is drawn in. */
class Drawn(val entry: WidgetEntry, val settings: DeviceSettings, val faces: WidgetFaces = WidgetFaces()) {
  val colors = WidgetColors(settings.theme)
  val look = settings.look
  val english = settings.heading.english
  val words = WidgetWords(english)

  /** Shift names under the marks, as the person's calendar shows them. */
  val named = look.options.names

  /** Where a day opens: the group's table set to someone or a group, else the calendar the widget reads. */
  fun link(day: LocalDate): String = entry.with?.let { groupLink(it.groupId, day) } ?: dayLink(day, entry.calendar)
}


/** The group's table at a day, or its top, where whose days make it count can be seen. */
fun groupLink(groupId: String, day: LocalDate? = null) = "pochical://group/$groupId" + (day?.let { "/day/$it" } ?: "")

/** Opens the app on [link], as a tap on a widget does. */
fun open(context: Context, link: String): Action =
  actionStartActivity(Intent(Intent.ACTION_VIEW, link.toUri(), context, MainActivity::class.java))

/** The modifier that opens [link] on a tap. */
@Composable
fun GlanceModifier.opening(link: String): GlanceModifier = clickable(open(LocalContext.current, link))

/** The shapes a widget fills ([Fill]), white for the launcher to tint. */
object WidgetShape {
  /** A tile: a day off's, a day both are off. */
  val tile = ImageProvider(R.drawable.widget_tile)

  /** A day off's tile in a grid of days, inside its day by the room between days. */
  val dayTile = ImageProvider(R.drawable.widget_day_tile)

  /** Today's frame, round a tile's edge. */
  val frame = ImageProvider(R.drawable.widget_frame)

  /** A circle: a face's, behind its letter. */
  val round = ImageProvider(R.drawable.widget_round)

  /** A memo's stroke under a date. */
  val noteStroke = ImageProvider(R.drawable.widget_note_stroke)
}

/**
 * [shape] (WidgetShape, or a picture) in [color], filling the Box it comes first in, behind what
 * follows it. Glance's cornerRadius rounds a view only by clipping it to its outline, which a
 * picture of the widget drawn without the GPU leaves square: the picker's pictures before Android
 * 15 (WidgetPreviewImages) and its generated previews where a launcher draws them so (#1044). A
 * drawable's shape is round wherever the widget is drawn. It goes in a Box the widget has anyway;
 * a view with none takes the shape as its background (GlanceModifier.background), which Glance
 * draws in a Box round the view, the one it puts round a view that opens something (#1059).
 */
@Composable
fun Fill(shape: ImageProvider, color: ColorProvider) {
  Image(shape, contentDescription = null, GlanceModifier.fillMaxSize(), contentScale = ContentScale.FillBounds, colorFilter = ColorFilter.tint(color))
}

/** The modifier that reads a whole day aloud as one, in [words]' language. */
fun GlanceModifier.spoken(day: WidgetDay, words: WidgetWords): GlanceModifier = semantics { contentDescription = words.spoken(day) }

/**
 * Every kind of widget: the person's own days, read from the kit's database when the widget is
 * drawn and again as they change while Glance keeps its session, in the size the launcher gives it
 * (Glance's LocalSize), the next midnight asked for. [chooses] is who a widget may be set to
 * (spec/widgets.md, 次の休み with someone or a group), kept in its Glance state; [previews] the
 * sizes the picker's preview is drawn at.
 */
abstract class PochicalWidget(
  internal val chooses: Choosing = Choosing.Nobody,
  previews: Set<DpSize>,
) : GlanceAppWidget() {
  override val sizeMode: SizeMode = SizeMode.Exact

  override val stateDefinition = PreferencesGlanceStateDefinition

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val sources = (context.applicationContext as PochicalApplication).widgetSources
    val country = holidayCountry()
    // What is there now, so the first drawing is whole; then again as it changes, while the
    // session runs.
    val state = getAppWidgetState(context, stateDefinition, id)
    val calendar = sources.calendar(state[WidgetCalendar.KEY]).first()
    val settings = sources.settings.first()
    val firstChoice = choiceIn(state)
    val firstRead = Companion(firstChoice, firstChoice?.let { sources.values.companion(it, LocalDate.now()).first() })
    provideContent {
      // The calendar picked for it (spec/widgets.md, カレンダー), read again as it is picked anew.
      val picked = currentState<Preferences>()[WidgetCalendar.KEY]
      val shownCalendar by remember(picked) { sources.calendar(picked) }.collectAsState(calendar)
      // The next turn, asked for again as the calendar changes while the session runs.
      LaunchedEffect(shownCalendar) { WidgetDayReceiver.schedule(context, sources.everyCalendar.first()) }
      val shownSettings by sources.settings.collectAsState(settings)
      val at by remember(shownCalendar) { moments { turn(shownCalendar.days, it) } }.collectAsState(ZonedDateTime.now())
      val today = at.toLocalDate()
      val choice = choiceIn(currentState())
      val read by
        remember(choice, today) {
          choice?.let { picked -> sources.values.companion(picked, today).map { Companion(picked, it) } } ?: flowOf(Companion(null, null))
        }
          .collectAsState(firstRead)
      // Read for another choice than the one now kept: the person's own days until it is.
      val companion = read.companion.takeIf { read.choice == choice }
      // Their photos apart from their days, drawn as they come and fetched again only for other
      // photos: the days never wait on a face, which is its letter until then.
      val photos = companion?.let { WidgetPhotos.of(it, ownFace = chooses == Choosing.People) }
      val faces by remember(photos) { flow { emit(photos?.let { widgetFaces(context, it) } ?: WidgetFaces()) } }.collectAsState(WidgetFaces())
      val drawn =
        remember(shownCalendar, shownSettings, at, read, faces) {
          // Now, not `at`, which is only when it is drawn again by itself.
          val entry = entryNow(shownCalendar, shownSettings, country, companion)
          // Picked, but no longer there: what the widget shows changes only when the person changes it.
          val gone = choice != null && read.choice == choice && companion == null
          Drawn(entry.copy(pickAgain = choice?.groupId?.takeIf { gone }), shownSettings, faces.takeIf { it.photos == photos } ?: WidgetFaces())
        }
      Framed(drawn)
    }
  }

  /** The entry at the moment it is drawn, whatever brought it, with [companion] whom the widget is set to. */
  internal fun entryNow(calendar: PickedCalendar, settings: DeviceSettings, country: String, companion: WidgetCompanion?): WidgetEntry =
    calendar.days.widgetEntry(ZonedDateTime.now(), settings.week, { it.holidayName(country) != null }, companion).copy(calendar = calendar.id)

  /** The picker's generated preview (Android 15 on): the sample week, in the person's settings. */
  override val previewSizeMode = SizeMode.Responsive(previews)

  /** The size the kind is placed at first (its provider's target cells), the smallest it offers: its picture's before Android 15. */
  val pickerSize: DpSize = previews.minBy { it.width.value * it.height.value }

  override suspend fun providePreview(context: Context, widgetCategory: Int) {
    val settings = (context.applicationContext as PochicalApplication).widgetSources.settings.first()
    val drawn = Drawn(sampleWidgetEntry(ZonedDateTime.now(), settings.week), settings)
    provideContent { Framed(drawn) }
  }

  /**
   * This kind drawn from [drawn] at [size], as the launcher would show it, for the style pages'
   * preview of the home screen (spec/widgets.md): Glance composes it into the views a widget is.
   */
  suspend fun preview(context: Context, drawn: Drawn, size: DpSize): RemoteViews =
    object : GlanceAppWidget() {
      override val sizeMode: SizeMode = SizeMode.Exact

      override suspend fun provideGlance(context: Context, id: GlanceId) = provideContent { Framed(drawn) }
    }
      .compose(context, size = size)

  @Composable
  private fun Framed(drawn: Drawn) {
    GlanceTheme {
      Box(GlanceModifier.fillMaxSize().background(drawn.colors.ground).padding(WIDGET_MARGIN)) { Content(drawn) }
    }
  }

  /** Who the widget is set to, as [state] keeps it; groups themselves only where they may be picked. */
  private fun choiceIn(state: Preferences): WidgetChoice? =
    when (chooses) {
      Choosing.Nobody -> null
      Choosing.People -> WidgetChoice.of(state[WidgetChoice.KEY]) as? WidgetChoice.Member
      Choosing.PeopleAndGroups -> WidgetChoice.of(state[WidgetChoice.KEY])
    }

  @Composable protected abstract fun Content(drawn: Drawn)

  /** When this kind next changes by itself after [at], of [calendar]: the next midnight, unless it says the hour. */
  open fun turn(calendar: OwnCalendar, at: ZonedDateTime): ZonedDateTime = nextMidnight(at)

  /** Who a kind of widget can be set to. */
  enum class Choosing { Nobody, People, PeopleAndGroups }

  /** Who [choice] is, as last read. */
  private data class Companion(val choice: WidgetChoice?, val companion: WidgetCompanion?)
}

/** A phone's 2×2, 4×2 and 4×4, the sizes a kind's preview is drawn at among those it offers (/design's android families). */
val SMALL = DpSize(179.dp, 202.dp)
val MEDIUM = DpSize(373.dp, 202.dp)
val LARGE = DpSize(373.dp, 415.dp)

/** The room Material keeps between a widget's edge and what is in it. */
val WIDGET_MARGIN = 16.dp

/** The room inside a widget, its size less the margins round it. */
val innerSize: DpSize
  @Composable get() = LocalSize.current.let { DpSize(it.width - WIDGET_MARGIN * 2, it.height - WIDGET_MARGIN * 2) }

/** How a day off shows, following 休みの見せ方 for its pattern as the calendar does. */
class OffDrawing(day: WidgetDay, drawn: Drawn, inWeek: Boolean) {
  /** On its pattern's tile (強調). */
  val tile: Boolean

  /** Its mark faint (空白, in a week of days) or none (空白). */
  val faint: Boolean
  val hidden: Boolean

  init {
    val look = day.pattern?.takeIf { day.off }?.let { drawn.look.options.offLook(it.id) }
    tile = look == OffLook.Highlight
    faint = look == OffLook.Blank && inWeek
    hidden = look == OffLook.Blank && !inWeek
  }
}

/** A day's slot in the テーマ's shift colors: its pattern's, the テーマ's own in ワントーン. */
fun Drawn.slot(day: WidgetDay): Int = if (look.colored) day.pattern?.color ?: 0 else 0

/** A day off's tile color: its pattern's tint. */
fun Drawn.tileColor(day: WidgetDay): ColorProvider = colors.markTint(slot(day))

/** A memo's stroke under a day's date, on its tile when it is on one. */
fun Drawn.strokeColor(day: WidgetDay, onTile: Boolean): ColorProvider = if (onTile) colors.noteOnTint(slot(day)) else colors.noteMarker

/**
 * A day's mark, or a quiet dash where nothing is entered, and nothing on a blank day that is off
 * or of a calendar of plans; with names on, the name small under it,
 * the two one group. [reserve] keeps the name's line on a day without one, so the marks of a row
 * stay level. In the middle of [modifier]'s room, where it has more than it takes. [onItsTile], a
 * day off drawn on its tile (shiftParts).
 *
 * The mark is its pictures, one for each color, the name drawn in the one of secondary words'
 * color, laid over each other in one Box, which is the room: a month draws 42, and a Box of its own
 * and a line of words for each would take it near the 500 views Glance gives a widget (#1059).
 */
@Composable
fun DayMark(
  day: WidgetDay,
  drawn: Drawn,
  size: Dp,
  faint: Boolean = false,
  named: Boolean = false,
  reserve: Boolean = false,
  large: Boolean = false,
  onItsTile: Boolean = false,
  modifier: GlanceModifier = GlanceModifier,
) {
  val pattern = day.pattern
  val name = if (named) pattern?.let { dayName(it.name) } ?: " ".takeIf { reserve } else null
  val nameSp = if (large) 11f else 9f
  val parts =
    if (pattern != null) {
      shiftParts(pattern, size, day.timeChange, drawn.look, drawn.colors, faint, name, nameSp, onItsTile)
    } else {
      nothingParts(size, drawn.colors, name, nameSp, dash = day.notEntered)
    }
  Box(modifier, contentAlignment = Alignment.Center) { MarkParts(parts) }
}

/**
 * A memo's stroke under what this modifies, the calendar's highlighter, when [noted]: the lower part
 * of its box, a little wider than it, drawn behind it. Glance draws a background picture in a Box
 * round the view, which is all the stroke takes.
 */
fun GlanceModifier.noteStroke(noted: Boolean, color: ColorProvider): GlanceModifier =
  if (noted) padding(horizontal = 3.dp).background(WidgetShape.noteStroke, colorFilter = ColorFilter.tint(color)) else this

/** Text in a widget, one line unless said. */
@Composable
fun Words(text: String, color: ColorProvider, size: TextUnit, bold: Boolean = false, modifier: GlanceModifier = GlanceModifier, center: Boolean = false, maxLines: Int = 1) {
  Text(
    text,
    modifier,
    style =
      TextStyle(
        color = color,
        fontSize = size,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
        textAlign = if (center) TextAlign.Center else null,
      ),
    maxLines = maxLines,
  )
}

/** Before anything is entered: where the days will come from, in the middle of the widget's room. */
@Composable
fun FirstRun(drawn: Drawn) {
  Box(GlanceModifier.fillMaxSize().opening(dayLink(drawn.entry.date, drawn.entry.calendar)), contentAlignment = Alignment.Center) {
    Words(drawn.words.firstRun, drawn.colors.secondary, 13.sp, center = true, maxLines = 2)
  }
}

/** The widgets' few words in Japanese or English (/design's useWords), as 月と曜日 sets. */
class WidgetWords(val english: Boolean) {
  /** A date as a widget names a day: 9月24日(木), or Thu, Sep 24. */
  fun date(day: LocalDate): String =
    if (english) "${weekdayName(day.weekday, true)}, ${shortMonth(day)} ${day.dayOfMonth}" else day.fullText

  /** A date short, as a widget heads one day: 9月24日, Sep 24. */
  fun shortDate(day: LocalDate): String = if (english) "${shortMonth(day)} ${day.dayOfMonth}" else "${day.monthValue}月${day.dayOfMonth}日"

  private fun shortMonth(day: LocalDate) = YearMonth.from(day).shortMonth(true)

  /** The month small before the first column's date: 9/, or Sep. */
  fun columnMonth(day: LocalDate): String = if (english) "${shortMonth(day)} " else "${day.monthValue}/"

  /** When a day comes: 今日, 明日, else how many days on. */
  fun inDays(count: Int): String =
    when {
      english -> if (count == 0) "Today" else if (count == 1) "Tomorrow" else "in $count days"
      else -> if (count == 0) "今日" else if (count == 1) "明日" else "${count}日後"
    }

  /** The whole day read aloud: its date, the shift and its hours (休み for a blank day off, nothing for one of plans), and a memo. */
  fun spoken(day: WidgetDay): String {
    val memo = if (day.noted) (if (english) "memo" else "メモあり") else null
    return listOfNotNull(date(day.date), shift(day, if (english) "No shift" else "予定なし"), day.time, memo).joinToString(if (english) ", " else "、")
  }

  /** Someone's day beside the person's read aloud: their name and its shift, as [shift] says it, 未入力 where they have not entered it. */
  fun spokenTheirs(name: String, day: WidgetDay?): String {
    val shift = if (day == null) notEntered else shift(day, notEntered)
    return listOfNotNull(if (english) name else "${name}さん", shift).joinToString(if (english) ", " else "、")
  }

  private val notEntered = if (english) "not entered" else "未入力"

  /** A day's shift in words: its pattern's name, 休み for a blank day off, nothing for one of plans, [unentered] where nothing is entered. */
  private fun shift(day: WidgetDay, unentered: String): String? =
    day.pattern?.name
      ?: when {
        day.notEntered -> unentered
        day.off -> if (english) "Day off" else "休み"
        else -> null
      }

  val tomorrow = if (english) "Tomorrow" else "明日"
  val nothingYet = if (english) "Nothing yet" else "まだ入っていません"
  val firstRun = if (english) "Shifts you enter\nshow here" else "シフトを入れると\nここに出ます"
}

/** The words a day says under its mark: what changed, 予定なし where nothing is entered, else nothing. */
val WidgetDay.news: String?
  get() = if (notEntered) "予定なし" else change
