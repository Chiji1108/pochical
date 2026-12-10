package app.pochical.kit

import androidx.datastore.core.CorruptionException
import androidx.datastore.core.DataMigration
import androidx.datastore.core.DataStore
import androidx.datastore.core.DataStoreFactory
import androidx.datastore.core.Serializer
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import app.pochical.design.Days
import app.pochical.design.Theme
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.decodeFromStream
import kotlinx.serialization.json.encodeToStream

/**
 * What the person set for their own screens, kept on the device, as iOS's DeviceSettings and
 * /design's device settings are. The parts that are the person's own liking are kept with the
 * account too (Preferences.kt); 外観, the reminders and a picture's light or dark stay with the device.
 *
 * Of those parts it keeps only what the person chose, as an editor's settings file does
 * (spec/sync-protocol.md, Preferences): each is a `Chosen` part, a field null until chosen, and the
 * screens and widgets read it resolved ([look], [week], ...), a field not chosen as the app's own
 * default, which is the resolved part's own ([Look], [Week], ...) and nowhere else, so a better
 * default reaches everyone who never chose.
 */
@Serializable
data class DeviceSettings(
  /** The テーマ's id, as /design's preset, kept as it came so one this app does not know survives. */
  @SerialName("theme") val chosenThemeId: String? = null,
  val appearance: Appearance = Appearance.System,
  @SerialName("look") val chosenLook: ChosenLook = ChosenLook(),
  @SerialName("week") val chosenWeek: ChosenWeek = ChosenWeek(),
  /**
   * シフトの期間 as the account kept it before each calendar had its own (period.v2): taken as the
   * account holds it and never changed on the device, so never sent again ([accountPeriod]).
   */
  @SerialName("period") val chosenPeriod: ChosenPeriod = ChosenPeriod(),
  @SerialName("heading") val chosenHeading: ChosenHeading = ChosenHeading(),
  /** How a month saved as a picture looks, apart from the app's own look. */
  @SerialName("picture") val chosenPicture: ChosenPicture = ChosenPicture(),
  /** What 端末カレンダーに追加 puts in besides the shifts, as last left. */
  @SerialName("calendarAdd") val chosenCalendarAdd: ChosenCalendarAdd = ChosenCalendarAdd(),
  /**
   * The person's calendars カレンダー shows, checked in the calendar menu, the device's own as a view is
   * (spec/calendar.md, Calendars); none, or all of them deleted, shows the first of their order
   * ([calendarsTogether]).
   */
  val shownCalendars: List<String>? = null,
  /**
   * The device's calendar 端末カレンダーに追加 put events in last, picked first next time, and the one
   * 自動で反映 writes to; the device's own, as its calendars are.
   */
  val deviceCalendar: Long? = null,
  /**
   * 自動で反映 (spec/calendar.md, Reflecting automatically): the days ahead are kept in
   * [deviceCalendar] as they change. The device's own.
   */
  val calendarReflects: Boolean = false,
  /** これからも自動で反映しますか？ was asked, or its switch used: never asked again. */
  val calendarReflectAsked: Boolean = false,
  /**
   * The user whose days 自動で反映 last kept in the calendar: once the device is another's, theirs
   * are taken out of the days kept.
   */
  val calendarReflectedBy: String? = null,
  /**
   * Reminders of the person's shifts, sent by this device on its own, so kept with it rather than
   * the account: on every device they would go off on each (spec/sync-protocol.md).
   */
  @Serializable(with = KeptReminders::class) val reminders: List<Reminder> = Reminder.defaults,
  /** The reminders were offered once, after shifts were first entered; never again, whatever the answer. */
  val reminderOffered: Boolean = false,
  /**
   * A repeating order was set up (新しい仕事にする): it fills the days without ポチポチ入力, so the
   * calendar offers the reminders as it next shows.
   */
  val reminderOfferWaiting: Boolean = false,
  /**
   * Android 13's question whether the app may notify was turned down for good, refused once more
   * after being refused before: only the system's settings turn notifications on now.
   */
  val notificationsRefused: Boolean = false,
  /** Android 13's question whether the app may notify was put once at least, whatever the answer. */
  val notificationsAsked: Boolean = false,
) {
  /** The テーマ in use; one not chosen, or no longer known, is the app's own. */
  val theme: Theme
    get() = Theme.entries.find { it.id == chosenThemeId } ?: DEFAULT_THEME

  val look: Look
    get() = chosenLook.resolved

  val week: Week
    get() = chosenWeek.resolved

  /**
   * The account's シフトの期間 of before, period.v2, which a calendar with none of its own pages by
   * (KeptCalendar.period): read, never written.
   */
  val accountPeriod: ShiftPeriod
    get() = chosenPeriod.resolved

  val heading: Heading
    get() = chosenHeading.resolved

  val picture: PictureLook
    get() = chosenPicture.resolved

  val calendarAdd: CalendarAdd
    get() = chosenCalendarAdd.resolved
}

/** 外観 (/design's Appearance): following the phone, or always light or dark. A テーマ drawn dark wins over it. */
@Serializable
enum class Appearance {
  @SerialName("system") System,
  @SerialName("light") Light,
  @SerialName("dark") Dark,
}

/** How a pattern's mark is drawn: its icon, its emoji or its letter on a tile. */
@Serializable
enum class MarkStyle {
  @SerialName("icon") Icon,
  @SerialName("emoji") Emoji,
  @SerialName("badge") Badge;

  /** Its name as the account keeps it. */
  val id: String
    get() = name.lowercase()
}

/**
 * How a day off shows: on a tint of its color (強調), as a mark alone (印だけ), or left blank
 * (空白), faint again while entering and in a day's week.
 */
@Serializable
enum class OffLook {
  @SerialName("highlight") Highlight,
  @SerialName("mark") Mark,
  @SerialName("blank") Blank;

  /** Its name as the account keeps it. */
  val id: String
    get() = name.lowercase()
}

/**
 * How the person's own month draws days in one shape (/design's CalendarOptions), as it shows: the
 * shift's name under its mark, and how each pattern that counts as off shows, so 休み can be left
 * blank while 有休 is tinted; a pattern the person has not set shows as [off], the shape's, or the
 * picture's, own. Every shape starts with days off as their mark alone (印だけ), so the month's color
 * is the days at work; 強調 is chosen in スタイル.
 */
data class MarkOptions(
  val names: Boolean = false,
  val off: OffLook = OffLook.Mark,
  val offs: Map<String, OffLook> = emptyMap(),
) {
  /** How the days of the pattern [id] show, when it counts as off. */
  fun offLook(id: String): OffLook = offs[id] ?: off
}

/**
 * The marks' look (/design's スタイル), as it shows: the shape, an icon's fill, whether each shift
 * keeps its own color (色分け) or all take the テーマ's (ワントーン), and the options kept for each
 * shape, so each finds its own as it was left.
 */
data class Look(
  val style: MarkStyle = MarkStyle.Icon,
  /** Filled (塗り) or outlined (線); icons alone have the choice. */
  val fill: Boolean = true,
  val colored: Boolean = true,
  val icon: MarkOptions = MarkOptions(),
  val emoji: MarkOptions = MarkOptions(),
  val badge: MarkOptions = MarkOptions(),
) {
  /** The options of the shape in use. */
  val options: MarkOptions
    get() = style.of(icon, emoji, badge)

  /** The options of the shape in use changed by [change]. */
  fun withOptions(change: (MarkOptions) -> MarkOptions): Look =
    when (style) {
      MarkStyle.Icon -> copy(icon = change(icon))
      MarkStyle.Emoji -> copy(emoji = change(emoji))
      MarkStyle.Badge -> copy(badge = change(badge))
    }
}

/** The one of [icon], [emoji] and [badge] that is this shape's. */
private fun <T> MarkStyle.of(icon: T, emoji: T, badge: T): T =
  when (this) {
    MarkStyle.Icon -> icon
    MarkStyle.Emoji -> emoji
    MarkStyle.Badge -> badge
  }

/**
 * The calendar's week (設定 > スタイル, kept with the account), as it shows: the day it starts on,
 * 0 for Sunday through 6 for Saturday, and whether Sundays and Saturdays color the weekdays' heading
 * and holidays their date.
 */
data class Week(
  val start: Int = 0,
  val sunday: Boolean = true,
  val saturday: Boolean = true,
  val holiday: Boolean = true,
) {
  /**
   * The weekday of the week's [column], 0 its first, counted from the day it starts on
   * (spec/vectors/month.json, columns).
   */
  fun weekdayAt(column: Int): Int = (start + column) % 7

  /**
   * How [weekday] is colored, a national [holiday] when the day is one: Sundays and holidays in
   * Sunday's color, Saturdays in theirs, each unless turned off (spec/vectors/month.json, tones).
   */
  fun tone(weekday: Int, holiday: Boolean = false): DayTone =
    when {
      (holiday && this.holiday) || (weekday == 0 && sunday) -> DayTone.Holiday
      weekday == 6 && saturday -> DayTone.Saturday
      else -> DayTone.Plain
    }
}

/** How a weekday's name, or a day's date, is colored as the カレンダー settings have it ([Week.tone]). */
enum class DayTone { Holiday, Saturday, Plain }

/**
 * シフトの期間 (spec/calendar.md, The shift period), as it shows: the day of the month a page starts
 * on, 1 for the month itself, else 2 to [Days.periodLastStart]. No other can be made, so none is
 * ever kept or sent: a value read from elsewhere is checked against [STARTS] first.
 */
data class ShiftPeriod(val start: Int = 1) {
  init {
    require(start in STARTS) { "A period starts on the ${start}th" }
  }

  companion object {
    val STARTS = 1..Days.periodLastStart
  }
}

/**
 * The calendar's month heading, as it shows: 月と曜日 in Japanese or English, and what a tap on the
 * month's name does, with おたのしみ's sky (/design's monthName, monthTap and sky).
 */
data class Heading(
  /** 月と曜日 set to English: months as Sep, weekdays as Thu. */
  val english: Boolean = false,
  /** A tap on the month's name lights おたのしみ's sky rather than picking a month. */
  val surprise: Boolean = false,
  /** Which sky is up, kept until the next tap; none until the name is first tapped. */
  val sky: String? = null,
)

/**
 * How a month saved as a picture looks (/design's ImageOptions), as it shows: it goes to people who
 * do not know the marks, so names start on, and days off are shown, since they could not tell an
 * empty day from one not entered. Light or dark is the screen's until picked.
 */
data class PictureLook(
  val options: MarkOptions = MarkOptions(names = true, off = OffLook.Highlight),
  /** Dark, light, or none to follow the screen. */
  val dark: Boolean? = null,
)

/**
 * What 端末カレンダーに追加 puts in (spec/calendar.md), as it shows: the patterns picked otherwise
 * than they start, of each calendar by its id, the day's memo and those on it, the last two off
 * until turned on.
 */
data class CalendarAdd(
  val calendars: Map<String, Map<String, Boolean>> = emptyMap(),
  val notes: Boolean = false,
  val people: Boolean = false,
)

/** The テーマ until the person chooses one. */
private val DEFAULT_THEME = Theme.Pochical

/** The テーマ an app before 1.7.0 kept, every field written: null, not chosen, when it is the default. */
internal fun themeIdFromV1(id: String?): String? = id.chosenOver(BeforeV17.THEME)

/**
 * The defaults of apps before 1.7.0, written once and never changed: a value they kept, every field
 * written, is chosen only where it differs from these (spec/vectors/preferences.json, fromV1), so a
 * default changed later does not read their copies of the old one as chosen.
 */
private object BeforeV17 {
  const val THEME = "pochical"
  val STYLE = MarkStyle.Icon
  const val FILL = true
  const val COLORED = true
  /** Every shape's シフト名. */
  const val NAMES = false
  const val WEEK_START = 0
  const val SUNDAY = true
  const val SATURDAY = true
  const val HOLIDAY = true
  /** The month itself. */
  const val PERIOD_START = 1
  const val ENGLISH = false
  const val SURPRISE = false
  const val PICTURE_NAMES = true
  const val NOTES = false
  const val PEOPLE = false
}

/** Of a value read as an app before 1.7.0 kept it, every field written: null, not chosen, when it is the [default]. */
private fun <T> T?.chosenOver(default: T): T? = takeIf { it != default }

/**
 * What the person chose of [MarkOptions], each field null until chosen: the shift's name under its
 * mark, and 休みの見せ方 of each pattern they set, a look the same as the default kept all the same.
 */
@Serializable
data class ChosenMarkOptions(
  val names: Boolean? = null,
  val offs: Map<String, OffLook> = emptyMap(),
) {
  /** The options as they show, what was not chosen as [default] has it. */
  fun resolved(default: MarkOptions): MarkOptions = MarkOptions(names ?: default.names, default.off, default.offs + offs)

  /**
   * Sets how the days of the pattern [id] show, and drops the patterns no longer among
   * [offPatterns], so what is kept with the account does not grow with each pattern ever deleted.
   */
  fun withOffLook(look: OffLook, id: String, offPatterns: Collection<String>): ChosenMarkOptions =
    copy(offs = offs.filterKeys { it in offPatterns } + (id to look))

  /** As an app before 1.7.0 kept them, whose names were [namesDefault] until chosen. */
  internal fun fromV1(namesDefault: Boolean) = ChosenMarkOptions(names.chosenOver(namesDefault), offs)
}

/** What the person chose of [Look], each field null until chosen, and each shape's options. */
@Serializable
data class ChosenLook(
  val style: MarkStyle? = null,
  val fill: Boolean? = null,
  val colored: Boolean? = null,
  val icon: ChosenMarkOptions = ChosenMarkOptions(),
  val emoji: ChosenMarkOptions = ChosenMarkOptions(),
  val badge: ChosenMarkOptions = ChosenMarkOptions(),
) {
  val resolved: Look
    get() =
      Look().let {
        Look(style ?: it.style, fill ?: it.fill, colored ?: it.colored, icon.resolved(it.icon), emoji.resolved(it.emoji), badge.resolved(it.badge))
      }

  /** The options of the shape in use changed by [change]. */
  fun withOptions(change: (ChosenMarkOptions) -> ChosenMarkOptions): ChosenLook =
    when (resolved.style) {
      MarkStyle.Icon -> copy(icon = change(icon))
      MarkStyle.Emoji -> copy(emoji = change(emoji))
      MarkStyle.Badge -> copy(badge = change(badge))
    }

  /**
   * Sets how the days of the pattern [id] show in the shape in use, and drops from every shape the
   * patterns no longer among [offPatterns].
   */
  fun withOffLook(look: OffLook, id: String, offPatterns: Collection<String>): ChosenLook {
    fun ChosenMarkOptions.kept() = copy(offs = offs.filterKeys { it in offPatterns })
    return copy(icon = icon.kept(), emoji = emoji.kept(), badge = badge.kept())
      .withOptions { it.withOffLook(look, id, offPatterns) }
  }

  internal fun fromV1() =
    ChosenLook(
      style.chosenOver(BeforeV17.STYLE),
      fill.chosenOver(BeforeV17.FILL),
      colored.chosenOver(BeforeV17.COLORED),
      icon.fromV1(BeforeV17.NAMES),
      emoji.fromV1(BeforeV17.NAMES),
      badge.fromV1(BeforeV17.NAMES),
    )
}

/** What the person chose of [Week], each field null until chosen. */
@Serializable
data class ChosenWeek(
  val start: Int? = null,
  val sunday: Boolean? = null,
  val saturday: Boolean? = null,
  val holiday: Boolean? = null,
) {
  val resolved: Week
    get() = Week().let { Week(start ?: it.start, sunday ?: it.sunday, saturday ?: it.saturday, holiday ?: it.holiday) }

  internal fun fromV1() =
    ChosenWeek(
      start.chosenOver(BeforeV17.WEEK_START),
      sunday.chosenOver(BeforeV17.SUNDAY),
      saturday.chosenOver(BeforeV17.SATURDAY),
      holiday.chosenOver(BeforeV17.HOLIDAY),
    )
}

/** What the person chose of [ShiftPeriod]: the day a page starts on, null until chosen. */
@Serializable
data class ChosenPeriod(val start: Int? = null) {
  val resolved: ShiftPeriod
    get() = ShiftPeriod(start?.takeIf { it in ShiftPeriod.STARTS } ?: ShiftPeriod().start)

  internal fun fromV1() = ChosenPeriod(start.chosenOver(BeforeV17.PERIOD_START))
}

/** What the person chose of [Heading], each field null until chosen. */
@Serializable
data class ChosenHeading(
  val english: Boolean? = null,
  val surprise: Boolean? = null,
  val sky: String? = null,
) {
  val resolved: Heading
    get() = Heading().let { Heading(english ?: it.english, surprise ?: it.surprise, sky ?: it.sky) }

  internal fun fromV1() = ChosenHeading(english.chosenOver(BeforeV17.ENGLISH), surprise.chosenOver(BeforeV17.SURPRISE), sky)
}

/** What the person chose of [PictureLook]: its options, and light or dark, the device's own. */
@Serializable
data class ChosenPicture(
  val options: ChosenMarkOptions = ChosenMarkOptions(),
  val dark: Boolean? = null,
) {
  val resolved: PictureLook
    get() = PictureLook().let { PictureLook(options.resolved(it.options), dark ?: it.dark) }

  internal fun fromV1() = copy(options = options.fromV1(BeforeV17.PICTURE_NAMES))
}

/**
 * What the person chose of [CalendarAdd], each field null until chosen, and each pattern they
 * picked otherwise than it starts, of each calendar by its id (spec/calendar.md: a calendar's
 * patterns are its own).
 */
@Serializable
data class ChosenCalendarAdd(
  val calendars: Map<String, Map<String, Boolean>> = emptyMap(),
  val notes: Boolean? = null,
  val people: Boolean? = null,
) {
  val resolved: CalendarAdd
    get() = CalendarAdd().let { CalendarAdd(it.calendars + calendars, notes ?: it.notes, people ?: it.people) }

  internal fun fromV1() = copy(notes = notes.chosenOver(BeforeV17.NOTES), people = people.chosenOver(BeforeV17.PEOPLE))
}

/**
 * The settings as an app before 1.7.0 kept them, every field written: a preference the same as that
 * app's default ([BeforeV17]) read as not chosen (spec/sync-protocol.md, Preferences), the device's own as they
 * were.
 */
internal fun DeviceSettings.fromV1() =
  copy(
    chosenThemeId = themeIdFromV1(chosenThemeId),
    chosenLook = chosenLook.fromV1(),
    chosenWeek = chosenWeek.fromV1(),
    chosenPeriod = chosenPeriod.fromV1(),
    chosenHeading = chosenHeading.fromV1(),
    chosenPicture = chosenPicture.fromV1(),
    chosenCalendarAdd = chosenCalendarAdd.fromV1(),
  )

/**
 * The device settings, kept in the folder [file] gives each file of, asked for as DataStore first
 * reads, off the main thread. A setting missing from what was kept, or one this app cannot read, is
 * not chosen, and a file that cannot be read at all is the defaults, as on iOS.
 *
 * They are kept in [FILE], holding only what was chosen. The settings an app before 1.7.0 kept, in
 * [FILE_V1] with every field written, are read while there is none in [FILE] (fromV1), and
 * left there.
 */
fun deviceSettingsStore(
  file: (name: String) -> File,
  scope: CoroutineScope = CoroutineScope(Dispatchers.IO + SupervisorJob()),
): DataStore<DeviceSettings> {
  val kept = file(FILE)
  return DataStoreFactory.create(
    serializer = DeviceSettingsSerializer,
    corruptionHandler = ReplaceFileCorruptionHandler { DeviceSettings() },
    migrations = listOf(KeptBefore17(file(FILE_V1)) { !kept.exists() }),
    scope = scope,
    produceFile = { kept },
  )
}

private const val FILE = "device-settings.v2.json"
private const val FILE_V1 = "device-settings.json"

/** The settings an app before 1.7.0 kept in [file], read while [due]. */
private class KeptBefore17(private val file: File, private val due: () -> Boolean) : DataMigration<DeviceSettings> {
  override suspend fun shouldMigrate(currentData: DeviceSettings) = due() && file.exists()

  override suspend fun migrate(currentData: DeviceSettings): DeviceSettings =
    try {
      file.inputStream().use { DeviceSettingsSerializer.decode(it) }.fromV1()
    } catch (e: SerializationException) {
      // Settings no app reads are no one's: the defaults, as a file of the new shape that cannot be read.
      currentData
    }

  override suspend fun cleanUp() {}
}

/** The settings as kept, the defaults while the disk cannot be read, as DataStore's data says to. */
val DataStore<DeviceSettings>.settings: Flow<DeviceSettings>
  get() = data.catch { if (it is IOException) emit(DeviceSettings()) else throw it }

private object DeviceSettingsSerializer : Serializer<DeviceSettings> {
  /** What was not chosen is left out, as null; the device's own settings are written whole. */
  val json = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    encodeDefaults = true
    explicitNulls = false
  }

  override val defaultValue = DeviceSettings()

  override suspend fun readFrom(input: InputStream): DeviceSettings =
    try {
      decode(input)
    } catch (e: SerializationException) {
      throw CorruptionException("The device settings are not JSON this app reads", e)
    }

  /**
   * The settings in [input], those kept before calendars read as the calendar there was then's
   * (`""`, spec/sync-protocol.md, Calendars): 入れるシフト's picks (`calendarAdd.chosen`), and what
   * each reminder skips (`reminders[].skip`); and the one calendar kept as shown before several
   * were (`shownCalendar`) as those shown, it alone.
   */
  fun decode(input: InputStream): DeviceSettings {
    val kept = json.decodeFromStream<JsonElement>(input)
    return json.decodeFromJsonElement(if (kept is JsonObject) kept.beforeCalendars().beforeSeveralShown() else kept)
  }

  private fun JsonObject.beforeCalendars(): JsonObject {
    fun JsonElement.byCalendar(old: String, new: String) =
      if (this is JsonObject && old in this && new !in this) JsonObject(this - old + (new to JsonObject(mapOf(ORIGINAL_CALENDAR to getValue(old))))) else this
    val add = get("calendarAdd")?.byCalendar("chosen", "calendars")
    val reminders = (get("reminders") as? JsonArray)?.let { list -> JsonArray(list.map { it.byCalendar("skip", "skips") }) }
    return JsonObject(this + listOfNotNull(add?.let { "calendarAdd" to it }, reminders?.let { "reminders" to it }))
  }

  private fun JsonObject.beforeSeveralShown(): JsonObject {
    val one = get("shownCalendar")
    return if (one == null || "shownCalendars" in this) this else JsonObject(this + ("shownCalendars" to JsonArray(listOf(one))))
  }

  override suspend fun writeTo(t: DeviceSettings, output: OutputStream) {
    json.encodeToStream(t, output)
  }
}
