package app.pochical.kit

import app.pochical.v1.CalendarAddPreference
import app.pochical.v1.CalendarAddPreferenceV2
import app.pochical.v1.HeadingPreference
import app.pochical.v1.HeadingPreferenceV2
import app.pochical.v1.LookPreference
import app.pochical.v1.LookPreferenceV2
import app.pochical.v1.MarkOptionsV2
import app.pochical.v1.PeriodPreference
import app.pochical.v1.PeriodPreferenceV2
import app.pochical.v1.ThemePreference
import app.pochical.v1.ThemePreferenceV2
import app.pochical.v1.WeekPreference
import app.pochical.v1.WeekPreferenceV2
import app.pochical.v1.calendarAddPicks
import app.pochical.v1.calendarAddPreferenceV2
import app.pochical.v1.headingPreferenceV2
import app.pochical.v1.lookPreferenceV2
import app.pochical.v1.markOptionsV2
import app.pochical.v1.periodPreferenceV2
import app.pochical.v1.themePreferenceV2
import app.pochical.v1.weekPreferenceV2
import com.google.protobuf.GeneratedMessageLite
import com.google.protobuf.InvalidProtocolBufferException
import app.pochical.v1.MarkOptions as MarkOptionsV1
import app.pochical.v1.MarkStyle as MarkStyleMessage
import app.pochical.v1.OffLook as OffLookMessage

/**
 * One part of [DeviceSettings] kept with the account (spec/sync-protocol.md, Preferences): its key,
 * `<name>.v2`, and the message its value is, [M], written and read in one place so a key never goes
 * as one message and is read as another; and how the value an app before 1.7.0 kept under `<name>`,
 * as [V], is read while the account holds none under the key. Taking a value fails on one this app
 * cannot read (a name it has none of, a number out of its range), which leaves the device's own.
 */
class PreferencePart<M : GeneratedMessageLite<M, *>, V : GeneratedMessageLite<V, *>>(
  name: String,
  /** The message's default instance, which names it and parses it. */
  private val type: M,
  private val write: DeviceSettings.() -> M,
  private val take: DeviceSettings.(M) -> DeviceSettings,
  private val typeV1: V,
  private val takeV1: DeviceSettings.(V) -> DeviceSettings,
) {
  val key = "$name.v2"

  /** The key an app before 1.7.0 kept the part under, never written now. */
  val keyV1 = name

  /** The message's full name, as proto/pochical/v1/preferences.proto names it. */
  val message: String
    get() = type.fullName

  val messageV1: String
    get() = typeV1.fullName

  fun encode(settings: DeviceSettings): ByteArray = settings.write().toByteArray()

  /**
   * [settings] with the part [preferences] holds taken, under [key], else under [keyV1]; null while
   * they hold neither, or a value this app cannot read.
   */
  fun adopt(settings: DeviceSettings, preferences: Map<String, ByteArray>): DeviceSettings? =
    try {
      preferences[key]?.let { settings.take(type.parserForType.parseFrom(it)) }
        ?: preferences[keyV1]?.let { settings.takeV1(typeV1.parserForType.parseFrom(it)) }
    } catch (_: UnreadablePreference) {
      null
    } catch (_: InvalidProtocolBufferException) {
      null
    }
}

/** A message's full name: its class's, in the proto package. */
private val GeneratedMessageLite<*, *>.fullName: String
  get() = "pochical.v1.${javaClass.simpleName}"

/** A preference holding what this app has no name for, or a number out of its range, as an app newer than it may write. */
class UnreadablePreference(message: String) : Exception(message)

/** The marks' look, which goes to the user's groups too (spec/sync-protocol.md, Profile). */
private val lookPart =
  PreferencePart(
    "look",
    LookPreferenceV2.getDefaultInstance(),
    { chosenLook.message },
    { copy(chosenLook = ChosenLook(it)) },
    LookPreference.getDefaultInstance(),
    { copy(chosenLook = ChosenLookV1(it).fromV1()) },
  )

/** The look the account keeps among [preferences], null while it keeps none or one this app cannot read. */
internal fun accountLook(preferences: Map<String, ByteArray>): Look? = lookPart.adopt(DeviceSettings(), preferences)?.look

/** The parts kept with the account, by key; 外観 and a picture's light or dark are the device's own. */
val preferenceParts: List<PreferencePart<*, *>> =
  listOf(
    PreferencePart(
      "theme",
      ThemePreferenceV2.getDefaultInstance(),
      { themePreferenceV2 { chosenThemeId?.let { id = it } } },
      { copy(chosenThemeId = chosen(it.hasId(), it.id)) },
      ThemePreference.getDefaultInstance(),
      { copy(chosenThemeId = themeIdFromV1(it.id)) },
    ),
    lookPart,
    PreferencePart(
      "week",
      WeekPreferenceV2.getDefaultInstance(),
      { chosenWeek.message },
      { copy(chosenWeek = ChosenWeek(it)) },
      WeekPreference.getDefaultInstance(),
      { copy(chosenWeek = ChosenWeek(weekStart(it.start), it.sunday, it.saturday, it.holiday).fromV1()) },
    ),
    PreferencePart(
      "period",
      PeriodPreferenceV2.getDefaultInstance(),
      { periodPreferenceV2 { chosenPeriod.start?.let { startDay = it } } },
      { copy(chosenPeriod = ChosenPeriod(chosen(it.hasStartDay()) { periodStart(it.startDay) })) },
      PeriodPreference.getDefaultInstance(),
      // 0, the message's zero, is the month itself (1日〜末日), which starts on the 1st.
      { copy(chosenPeriod = ChosenPeriod(if (it.startDay == 0) 1 else periodStart(it.startDay, 2)).fromV1()) },
    ),
    PreferencePart(
      "heading",
      HeadingPreferenceV2.getDefaultInstance(),
      { chosenHeading.message },
      { copy(chosenHeading = ChosenHeading(chosen(it.hasEnglish(), it.english), chosen(it.hasSurprise(), it.surprise), chosen(it.hasSky(), it.sky))) },
      HeadingPreference.getDefaultInstance(),
      { copy(chosenHeading = ChosenHeading(it.english, it.surprise, chosen(it.hasSky(), it.sky)).fromV1()) },
    ),
    PreferencePart(
      "picture",
      MarkOptionsV2.getDefaultInstance(),
      { chosenPicture.options.message },
      { copy(chosenPicture = chosenPicture.copy(options = ChosenMarkOptions(it))) },
      MarkOptionsV1.getDefaultInstance(),
      { copy(chosenPicture = chosenPicture.copy(options = ChosenMarkOptionsV1(it)).fromV1()) },
    ),
    PreferencePart(
      "calendarAdd",
      CalendarAddPreferenceV2.getDefaultInstance(),
      { chosenCalendarAdd.message },
      { copy(chosenCalendarAdd = ChosenCalendarAdd(picksOf(it), chosen(it.hasNotes(), it.notes), chosen(it.hasPeople(), it.people))) },
      CalendarAddPreference.getDefaultInstance(),
      // The picks from before calendars are those of the calendar there was then, "".
      {
        val picks = if (it.chosenMap.isEmpty()) emptyMap() else mapOf(ORIGINAL_CALENDAR to it.chosenMap)
        copy(chosenCalendarAdd = ChosenCalendarAdd(picks, it.notes, it.people).fromV1())
      },
    ),
  )

/** The parts kept with the account, each its key's message encoded. */
val DeviceSettings.preferences: Map<String, ByteArray>
  get() = preferenceParts.associate { it.key to it.encode(this) }

/** The parts [preferences] holds; a key this app has none of, or a value it cannot read, leaves the device's own. */
fun DeviceSettings.adopting(preferences: Map<String, ByteArray>): DeviceSettings =
  preferenceParts.fold(this) { settings, part -> part.adopt(settings, preferences) ?: settings }

/** The keys whose value differs between [before] and this. */
fun DeviceSettings.preferencesChanged(before: DeviceSettings): Map<String, ByteArray> {
  val old = before.preferences
  return preferences.filter { (key, value) -> !value.contentEquals(old[key]) }
}

/** A field of a V2 message: its value when the person chose it, which [has] says, else null. */
/**
 * 入れるシフト's picks of each calendar: `calendars`, and the picks as the test builds of 1.7.0 kept
 * them before calendars (`chosen`, never written again) as the "" calendar's while it has none of
 * its own (spec/vectors/preferences.json, takenAs).
 */
private fun picksOf(message: CalendarAddPreferenceV2): Map<String, Map<String, Boolean>> {
  val picks = message.calendarsMap.mapValues { (_, picks) -> picks.chosenMap }
  @Suppress("DEPRECATION") val before = message.chosenMap
  return if (before.isEmpty() || ORIGINAL_CALENDAR in picks) picks else picks + (ORIGINAL_CALENDAR to before)
}

private fun <T> chosen(has: Boolean, value: T): T? = if (has) value else null

private inline fun <T> chosen(has: Boolean, value: () -> T): T? = if (has) value() else null

private fun unreadable(message: String): Nothing = throw UnreadablePreference(message)

private fun weekStart(start: Int) = start.takeIf { it in 0..6 } ?: unreadable("A week starts on day $start")

/** A period's first day, [from] the first a value may name. */
private fun periodStart(start: Int, from: Int = ShiftPeriod.STARTS.first) =
  start.takeIf { it in from..ShiftPeriod.STARTS.last } ?: unreadable("A period starts on the ${start}th")

private inline fun <reified E : Enum<E>> known(id: String, ids: (E) -> String): E =
  enumValues<E>().find { ids(it) == id } ?: unreadable("No ${E::class.simpleName} is named $id")

private val MarkStyle.message: MarkStyleMessage
  get() =
    when (this) {
      MarkStyle.Icon -> MarkStyleMessage.MARK_STYLE_ICON
      MarkStyle.Emoji -> MarkStyleMessage.MARK_STYLE_EMOJI
      MarkStyle.Badge -> MarkStyleMessage.MARK_STYLE_BADGE
    }

private val MarkStyleMessage.kept: MarkStyle
  get() =
    when (this) {
      MarkStyleMessage.MARK_STYLE_ICON -> MarkStyle.Icon
      MarkStyleMessage.MARK_STYLE_EMOJI -> MarkStyle.Emoji
      MarkStyleMessage.MARK_STYLE_BADGE -> MarkStyle.Badge
      MarkStyleMessage.MARK_STYLE_UNSPECIFIED, MarkStyleMessage.UNRECOGNIZED -> unreadable("A shape this app does not know")
    }

private val OffLook.message: OffLookMessage
  get() =
    when (this) {
      OffLook.Highlight -> OffLookMessage.OFF_LOOK_HIGHLIGHT
      OffLook.Mark -> OffLookMessage.OFF_LOOK_MARK
      OffLook.Blank -> OffLookMessage.OFF_LOOK_BLANK
    }

private val OffLookMessage.kept: OffLook
  get() =
    when (this) {
      OffLookMessage.OFF_LOOK_HIGHLIGHT -> OffLook.Highlight
      OffLookMessage.OFF_LOOK_MARK -> OffLook.Mark
      OffLookMessage.OFF_LOOK_BLANK -> OffLook.Blank
      OffLookMessage.OFF_LOOK_UNSPECIFIED, OffLookMessage.UNRECOGNIZED -> unreadable("A day off's look this app does not know")
    }

private val ChosenMarkOptions.message: MarkOptionsV2
  get() = markOptionsV2 {
    this@message.names?.let { names = it }
    // Sorted, so options unchanged encode the same and are not sent again.
    offs.putAll(this@message.offs.toSortedMap().mapValues { it.value.message })
  }

private fun ChosenMarkOptions(message: MarkOptionsV2) =
  ChosenMarkOptions(chosen(message.hasNames(), message.names), message.offsMap.mapValues { it.value.kept })

/** An app before 1.7.0's options, every field written; its `off` was a copy of the default no one could choose, so it is not read. */
private fun ChosenMarkOptionsV1(message: MarkOptionsV1) =
  ChosenMarkOptions(message.names, message.offsMap.mapValues { known(it.value, OffLook::id) })

private val ChosenLook.message: LookPreferenceV2
  get() = lookPreferenceV2 {
    this@message.style?.let { style = it.message }
    this@message.fill?.let { fill = it }
    this@message.colored?.let { colored = it }
    // A shape with nothing chosen is left out, as the account's own default is.
    this@message.icon.takeIf { it != ChosenMarkOptions() }?.let { icon = it.message }
    this@message.emoji.takeIf { it != ChosenMarkOptions() }?.let { emoji = it.message }
    this@message.badge.takeIf { it != ChosenMarkOptions() }?.let { badge = it.message }
  }

private fun ChosenLook(message: LookPreferenceV2) =
  ChosenLook(
    style = chosen(message.hasStyle()) { message.style.kept },
    fill = chosen(message.hasFill(), message.fill),
    colored = chosen(message.hasColored(), message.colored),
    icon = ChosenMarkOptions(message.icon),
    emoji = ChosenMarkOptions(message.emoji),
    badge = ChosenMarkOptions(message.badge),
  )

private fun ChosenLookV1(message: LookPreference) =
  ChosenLook(
    style = known(message.style, MarkStyle::id),
    fill = message.fill,
    colored = message.colored,
    icon = ChosenMarkOptionsV1(message.icon),
    emoji = ChosenMarkOptionsV1(message.emoji),
    badge = ChosenMarkOptionsV1(message.badge),
  )

private val ChosenWeek.message: WeekPreferenceV2
  get() = weekPreferenceV2 {
    this@message.start?.let { start = it }
    this@message.sunday?.let { sunday = it }
    this@message.saturday?.let { saturday = it }
    this@message.holiday?.let { holiday = it }
  }

private fun ChosenWeek(message: WeekPreferenceV2) =
  ChosenWeek(
    start = chosen(message.hasStart()) { weekStart(message.start) },
    sunday = chosen(message.hasSunday(), message.sunday),
    saturday = chosen(message.hasSaturday(), message.saturday),
    holiday = chosen(message.hasHoliday(), message.holiday),
  )

private val ChosenHeading.message: HeadingPreferenceV2
  get() = headingPreferenceV2 {
    this@message.english?.let { english = it }
    this@message.surprise?.let { surprise = it }
    this@message.sky?.let { sky = it }
  }

private val ChosenCalendarAdd.message: CalendarAddPreferenceV2
  get() = calendarAddPreferenceV2 {
    for ((calendar, picked) in this@message.calendars.toSortedMap()) calendars.put(calendar, calendarAddPicks { chosen.putAll(picked.toSortedMap()) })
    this@message.notes?.let { notes = it }
    this@message.people?.let { people = it }
  }
