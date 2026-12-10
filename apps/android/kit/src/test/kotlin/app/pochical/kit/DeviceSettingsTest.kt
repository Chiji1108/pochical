package app.pochical.kit

import androidx.datastore.core.DataStore
import app.pochical.design.Theme
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DeviceSettingsTest {
  @get:Rule val folder = TemporaryFolder()

  private val file by lazy { File(folder.root, "device-settings.v2.json") }

  /** Where an app before 1.7.0 kept the settings. */
  private val fileV1 by lazy { File(folder.root, "device-settings.json") }

  /** Runs `use` on a store opened anew on the file, as the app does when it starts again, then closes it. */
  private suspend fun <T> withStore(use: suspend (DataStore<DeviceSettings>) -> T): T {
    val job = Job()
    try {
      return use(deviceSettingsStore({ File(folder.root, it) }, CoroutineScope(job + Dispatchers.IO)))
    } finally {
      job.cancelAndJoin()
    }
  }

  private suspend fun readAgain(): DeviceSettings = withStore { it.settings.first() }

  @Test
  fun aDeviceNeverSetShowsPochicalAsThePhoneIs() = runTest {
    assertEquals(DeviceSettings(), readAgain())
    assertEquals(Theme.Pochical, readAgain().theme)
  }

  @Test
  fun whatIsSetIsKeptForTheNextStart() = runTest {
    withStore { store ->
      store.updateData { it.copy(chosenThemeId = Theme.Sakura.id, appearance = Appearance.Dark) }
    }

    val kept = readAgain()
    assertEquals(Theme.Sakura, kept.theme)
    assertEquals(Appearance.Dark, kept.appearance)
  }

  @Test
  fun remindersStartWithTheEveningBeforeAndAreKeptOfEachKind() = runTest {
    assertEquals(Reminder.defaults, readAgain().reminders)
    val reminders =
      listOf(
        Reminder("reminder-0", on = false, kind = Reminder.Kind.DayBefore("20:30")),
        Reminder("reminder-1", skips = mapOf(ORIGINAL_CALENDAR to listOf("off"), "oshi" to listOf("live")), kind = Reminder.Kind.BeforeStart(90)),
      )
    withStore { store -> store.updateData { it.copy(reminders = reminders) } }

    assertEquals(reminders, readAgain().reminders)
  }

  @Test
  fun remindersThisAppCannotReadAreTheDefaultsAndTheRestIsKept() = runTest {
    file.writeText("""{"appearance":"dark","reminders":[{"id":"r","kind":{"type":"atSunrise"}}]}""")

    val kept = readAgain()
    assertEquals(Reminder.defaults, kept.reminders)
    assertEquals(Appearance.Dark, kept.appearance)
  }

  @Test
  fun aThemeThisAppDoesNotKnowIsPochicalAndKeptAsItCame() = runTest {
    file.writeText("""{"theme":"aurora","appearance":"light"}""")

    val kept = readAgain()
    assertEquals(Theme.Pochical, kept.theme)
    assertEquals("aurora", kept.chosenThemeId)
    assertEquals(Appearance.Light, kept.appearance)
  }

  @Test
  fun aSettingMissingTakesItsDefault() = runTest {
    file.writeText("""{"theme":"matcha"}""")

    assertEquals(DeviceSettings(Theme.Matcha.id, Appearance.System), readAgain())
  }

  @Test
  fun anAppearanceThisAppDoesNotKnowLeavesTheThemeAsItWas() = runTest {
    file.writeText("""{"theme":"sakura","appearance":"auto"}""")

    assertEquals(DeviceSettings(Theme.Sakura.id, Appearance.System), readAgain())
  }

  @Test
  fun aFileThatCannotBeReadIsTheDefaults() = runTest {
    file.writeText("not json")

    assertEquals(DeviceSettings(), readAgain())
  }

  @Test
  fun onlyWhatWasChosenIsKept() = runTest {
    withStore { store -> store.updateData { it.copy(chosenWeek = ChosenWeek(start = 1, sunday = true), appearance = Appearance.Dark) } }

    val kept = Json.parseToJsonElement(file.readText()).jsonObject
    assertEquals(Json.parseToJsonElement("""{"start":1,"sunday":true}"""), kept["week"])
    assertEquals(null, kept["theme"])
    assertEquals(ChosenWeek(start = 1, sunday = true), readAgain().chosenWeek)
  }

  @Test
  fun theOneCalendarShownBeforeSeveralWereIsReadAsThoseShown() = runTest {
    file.writeText("""{"appearance":"dark","shownCalendar":"oshi"}""")
    assertEquals(DeviceSettings(appearance = Appearance.Dark, shownCalendars = listOf(CalendarId.Own("oshi"))), readAgain())

    // Kept as several from then on, and the one of before read no more.
    withStore { store -> store.updateData { it.copy(shownCalendars = listOf(CalendarId.original, CalendarId.Own("oshi"), CalendarId.Others("g", "owner", ""))) } }
    assertEquals("""["","oshi","g/owner/"]""", Json.parseToJsonElement(file.readText()).jsonObject["shownCalendars"].toString())
    assertEquals(listOf(CalendarId.original, CalendarId.Own("oshi"), CalendarId.Others("g", "owner", "")), readAgain().shownCalendars)
  }

  @Test
  fun settingsKeptBefore170AreReadOnceWhatIsNotTheDefaultChosen() = runTest {
    // As an app before 1.7.0 wrote them, every field: a week from Monday and a blank day off chosen.
    fileV1.writeText(
      """
      {"theme":"pochical","appearance":"dark",
       "look":{"style":"icon","fill":true,"colored":true,
         "icon":{"names":false,"off":"highlight","offs":{"p1":"blank"}},
         "emoji":{"names":false,"off":"mark","offs":{}},"badge":{"names":true,"off":"mark","offs":{}}},
       "week":{"start":1,"sunday":true,"saturday":true,"holiday":true},
       "period":{"start":1},"heading":{"english":false,"surprise":true,"sky":null},
       "picture":{"options":{"names":true,"off":"highlight","offs":{}},"dark":true},
       "calendarAdd":{"chosen":{"p2":true},"notes":false,"people":true},
       "deviceCalendar":7,"reminderOffered":true,
       "reminders":[{"id":"reminder-1","on":true,"skip":["off"],"kind":{"type":"beforeStart","minutes":90}}]}
      """
    )

    val kept = readAgain()
    assertEquals(
      DeviceSettings(
        appearance = Appearance.Dark,
        chosenLook = ChosenLook(icon = ChosenMarkOptions(offs = mapOf("p1" to OffLook.Blank)), badge = ChosenMarkOptions(names = true)),
        chosenWeek = ChosenWeek(start = 1),
        chosenHeading = ChosenHeading(surprise = true),
        chosenPicture = ChosenPicture(dark = true),
        chosenCalendarAdd = ChosenCalendarAdd(calendars = mapOf(ORIGINAL_CALENDAR to mapOf("p2" to true)), people = true),
        deviceCalendar = 7,
        reminderOffered = true,
        // What a reminder skipped before calendars is of the calendar there was then.
        reminders = listOf(Reminder("reminder-1", skips = mapOf(ORIGINAL_CALENDAR to listOf("off")), kind = Reminder.Kind.BeforeStart(90))),
      ),
      kept,
    )
    // The shape's 休みの見せ方 of a day off not set is its default, not what was kept as `off`.
    assertEquals(OffLook.Mark, kept.look.options.offLook("p3"))
    // Left where it was, and read no more once the settings are kept in their own shape.
    withStore { store -> store.updateData { it.copy(chosenWeek = ChosenWeek(start = 2)) } }
    assertTrue(fileV1.exists())
    assertEquals(ChosenWeek(start = 2), readAgain().chosenWeek)
  }

  @Test
  fun settingsKeptBefore170ThatCannotBeReadAreTheDefaults() = runTest {
    fileV1.writeText("not json")

    assertEquals(DeviceSettings(), readAgain())
  }
}
