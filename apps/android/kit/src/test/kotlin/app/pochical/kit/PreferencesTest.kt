package app.pochical.kit

import app.pochical.v1.MarkStyle as MarkStyleMessage
import app.pochical.v1.OffLook as OffLookMessage
import app.pochical.v1.MarkOptionsV2
import app.pochical.v1.calendarAddPicks
import app.pochical.v1.calendarAddPreference
import app.pochical.v1.calendarAddPreferenceV2
import app.pochical.v1.headingPreference
import app.pochical.v1.headingPreferenceV2
import app.pochical.v1.lookPreference
import app.pochical.v1.lookPreferenceV2
import app.pochical.v1.markOptions
import app.pochical.v1.periodPreference
import app.pochical.v1.periodPreferenceV2
import app.pochical.v1.themePreference
import app.pochical.v1.themePreferenceV2
import app.pochical.v1.weekPreference
import app.pochical.v1.weekPreferenceV2
import com.google.protobuf.MessageLite
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

@Serializable
private data class PreferenceVectors(
  val messages: Map<String, String>,
  val messagesV1: Map<String, String>,
  val defaults: Map<String, JsonObject>,
  val roundTrips: List<Case>,
  val takenAs: List<V1Case>,
  val unreadable: List<Case>,
  val fromV1: List<V1Case>,
  val unreadableV1: List<Case>,
) {
  @Serializable data class Case(override val name: String, val key: String, val value: JsonObject) : VectorCase

  @Serializable
  data class V1Case(override val name: String, val key: String, val value: JsonObject, val expected: JsonObject) : VectorCase
}

private val preferenceVectors = vectors<PreferenceVectors>("preferences")

private fun JsonObject.bool(name: String) = this[name]?.jsonPrimitive?.boolean

private fun JsonObject.int(name: String) = this[name]?.jsonPrimitive?.int

private fun JsonObject.string(name: String) = this[name]?.jsonPrimitive?.content

private fun JsonObject.map(name: String) = this[name]?.jsonObject.orEmpty()

/** An enum of the JSON form: its name, or a number where the name is one the app does not know. */
private fun JsonElement.enumNumber(byName: (String) -> Int): Int = jsonPrimitive.intOrNull ?: byName(jsonPrimitive.content)

private fun optionsV2(json: JsonObject): MarkOptionsV2 =
  MarkOptionsV2.newBuilder()
    .apply {
      json.bool("names")?.let { names = it }
      json.map("offs").forEach { (id, look) -> putOffsValue(id, look.enumNumber { OffLookMessage.valueOf(it).number }) }
    }
    .build()

/** A key's value as the vectors write it, in the JSON form of the message with .v2 the key names, a field left out not set. */
private fun messageV2(key: String, json: JsonObject): MessageLite? =
  when (key) {
    "theme.v2" -> themePreferenceV2 { json.string("id")?.let { id = it } }
    "look.v2" ->
      lookPreferenceV2 {
        json["style"]?.let { styleValue = it.enumNumber { name -> MarkStyleMessage.valueOf(name).number } }
        json.bool("fill")?.let { fill = it }
        json.bool("colored")?.let { colored = it }
        json["icon"]?.let { icon = optionsV2(it.jsonObject) }
        json["emoji"]?.let { emoji = optionsV2(it.jsonObject) }
        json["badge"]?.let { badge = optionsV2(it.jsonObject) }
      }
    "week.v2" ->
      weekPreferenceV2 {
        json.int("start")?.let { start = it }
        json.bool("sunday")?.let { sunday = it }
        json.bool("saturday")?.let { saturday = it }
        json.bool("holiday")?.let { holiday = it }
      }
    "period.v2" -> periodPreferenceV2 { json.int("startDay")?.let { startDay = it } }
    "heading.v2" ->
      headingPreferenceV2 {
        json.bool("english")?.let { english = it }
        json.bool("surprise")?.let { surprise = it }
        json.string("sky")?.let { sky = it }
      }
    "picture.v2" -> optionsV2(json)
    "calendarAdd.v2" ->
      calendarAddPreferenceV2 {
        // As the test builds of 1.7.0 kept the picks, before calendars.
        @Suppress("DEPRECATION") chosen.putAll(json.map("chosen").mapValues { it.value.jsonPrimitive.boolean })
        for ((calendar, picks) in json.map("calendars")) {
          calendars.put(calendar, calendarAddPicks { chosen.putAll(picks.jsonObject.map("chosen").mapValues { it.value.jsonPrimitive.boolean }) })
        }
        json.bool("notes")?.let { notes = it }
        json.bool("people")?.let { people = it }
      }
    else -> null
  }

private fun optionsV1(json: JsonElement?) = markOptions {
  val options = json?.jsonObject ?: return@markOptions
  names = options.bool("names") ?: false
  off = options.string("off").orEmpty()
  offs.putAll(options.map("offs").mapValues { it.value.jsonPrimitive.content })
}

/** A key's value as an app before 1.7.0 wrote it, in the JSON form of the message without V2 the key names, a zero left out. */
private fun messageV1(key: String, json: JsonObject): MessageLite? =
  when (key) {
    "theme" -> themePreference { id = json.string("id").orEmpty() }
    "look" ->
      lookPreference {
        style = json.string("style").orEmpty()
        fill = json.bool("fill") ?: false
        colored = json.bool("colored") ?: false
        icon = optionsV1(json["icon"])
        emoji = optionsV1(json["emoji"])
        badge = optionsV1(json["badge"])
      }
    "week" ->
      weekPreference {
        start = json.int("start") ?: 0
        sunday = json.bool("sunday") ?: false
        saturday = json.bool("saturday") ?: false
        holiday = json.bool("holiday") ?: false
      }
    "period" -> periodPreference { startDay = json.int("startDay") ?: 0 }
    "heading" ->
      headingPreference {
        english = json.bool("english") ?: false
        surprise = json.bool("surprise") ?: false
        json.string("sky")?.let { sky = it }
      }
    "picture" -> optionsV1(json)
    "calendarAdd" ->
      calendarAddPreference {
        chosen.putAll(json.map("chosen").mapValues { it.value.jsonPrimitive.boolean })
        notes = json.bool("notes") ?: false
        people = json.bool("people") ?: false
      }
    else -> null
  }

/** A value as the account holds it: its key's message encoded, and for a key the app has none of, any bytes. */
private fun encoded(key: String, value: JsonObject): ByteArray =
  (messageV2(key, value) ?: messageV1(key, value))?.toByteArray() ?: value.toString().toByteArray()

class PreferencesTest {
  @Test
  fun eachKeyIsTheMessageItNames() {
    assertEquals(preferenceVectors.messages, preferenceParts.associate { it.key to it.message })
    assertEquals(preferenceVectors.messagesV1, preferenceParts.associate { it.keyV1 to it.messageV1 })
  }

  @Test
  fun aDeviceWhereNothingWasSetHoldsEachKeysDefault() {
    assertEquals(expected(preferenceVectors.defaults), held(DeviceSettings()))
  }

  @Test
  fun aPreferenceTakenIsHeldAgain() {
    preferenceVectors.roundTrips.checkEach(
      expected = { expected(preferenceVectors.defaults + (it.key to it.value)) },
      actual = { held(DeviceSettings().adopting(mapOf(it.key to encoded(it.key, it.value)))) },
    )
  }

  @Test
  fun aPreferenceIsHeldAsItIsTaken() {
    preferenceVectors.takenAs.checkEach(
      expected = { expected(preferenceVectors.defaults + (it.key to it.expected)) },
      actual = { held(DeviceSettings().adopting(mapOf(it.key to encoded(it.key, it.value)))) },
    )
  }

  @Test
  fun aPreferenceTheDeviceCannotTakeLeavesItsOwn() {
    // The account holds each key's last value of roundTrips, as the device does once it took them.
    val account = preferenceVectors.roundTrips.associate { it.key to encoded(it.key, it.value) }
    val taken = DeviceSettings().adopting(account)
    preferenceVectors.unreadable.checkEach(
      expected = { taken },
      actual = { taken.adopting(account + (it.key to encoded(it.key, it.value))) },
    )
  }

  @Test
  fun aPreferenceOfAnAppBefore170IsReadAsChosenWhereItIsNotTheDefault() {
    preferenceVectors.fromV1.checkEach(
      expected = { messageV2("${it.key}.v2", it.expected) },
      actual = { held(DeviceSettings().adopting(mapOf(it.key to encoded(it.key, it.value))))["${it.key}.v2"] },
    )
  }

  @Test
  fun anUnreadablePreferenceOfAnAppBefore170LeavesTheDevicesOwn() {
    preferenceVectors.unreadableV1.checkEach(
      expected = { DeviceSettings() },
      actual = { DeviceSettings().adopting(mapOf(it.key to encoded(it.key, it.value))) },
    )
  }

  @Test
  fun onlyTheKeysAChangeTouchesAreSent() {
    val before = DeviceSettings()
    val after = before.copy(chosenThemeId = "zen", appearance = Appearance.Dark, chosenPicture = before.chosenPicture.copy(dark = true))
    assertEquals(setOf("theme.v2"), after.preferencesChanged(before).keys)
  }

  @Test
  fun aChoiceTheSameAsTheDefaultIsKept() {
    val before = DeviceSettings()
    val after = before.copy(chosenWeek = ChosenWeek(sunday = true), chosenLook = before.chosenLook.withOffLook(OffLook.Mark, "off", listOf("off")))
    assertEquals(before.week, after.week)
    assertEquals(before.look.options.offLook("off"), after.look.options.offLook("off"))
    assertEquals(setOf("week.v2", "look.v2"), after.preferencesChanged(before).keys)
  }

  /** Each key's value as the device holds it, read as the key's message. */
  private fun held(settings: DeviceSettings): Map<String, MessageLite> =
    settings.preferences.mapValues { (key, bytes) -> messageV2(key, JsonObject(emptyMap()))!!.parserForType.parseFrom(bytes) }

  /** Each key's value of [json], as the key's message. */
  private fun expected(json: Map<String, JsonObject>): Map<String, MessageLite> =
    json.mapValues { (key, value) -> messageV2(key, value)!! }
}
