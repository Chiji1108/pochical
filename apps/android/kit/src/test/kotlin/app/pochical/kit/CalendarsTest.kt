package app.pochical.kit

import android.database.sqlite.SQLiteDatabase
import app.pochical.v1.Calendar
import app.pochical.v1.Change
import app.pochical.v1.ClientFrame
import app.pochical.v1.DayField
import app.pochical.v1.calendarValue
import app.pochical.v1.change
import app.pochical.v1.dayValue
import app.pochical.v1.member
import app.pochical.v1.memberDay
import app.pochical.v1.memberPattern
import app.pochical.v1.memberRepeatOrders
import app.pochical.v1.patternOrder
import app.pochical.v1.patternValue
import app.pochical.v1.repeatOrder
import app.pochical.v1.repeatOrders
import java.io.File
import java.time.LocalDate
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

private const val OTHER = "plans"

/** A day's pattern of [calendarId], as the server sends it. */
private fun dayOf(calendarId: String, date: String, pattern: String) = dayValue {
  this.calendarId = calendarId
  this.date = date
  field = DayField.DAY_FIELD_PATTERN
  value = pattern
}

/** What the server sends of [calendarId]: a day, a pattern counting as off, its order and an order repeating it. */
private fun calendarChanges(calendarId: String, date: String, pattern: String): List<Change> =
  listOf(
    change { day = dayOf(calendarId, date, pattern) },
    change {
      this.pattern = patternValue {
        this.calendarId = calendarId
        id = pattern
        this.pattern = markedPattern(pattern) { countsAsOff = true }
      }
    },
    change {
      patternOrder = patternOrder {
        this.calendarId = calendarId
        ids += pattern
      }
    },
  )

private fun ordersOf(calendarId: String, start: String, pattern: String) = repeatOrders {
  this.calendarId = calendarId
  orders += repeatOrder {
    this.start = start
    sequence += pattern
    holidayCountry = "JP"
  }
}

// The user's calendars on the device (spec/sync-protocol.md, Calendars): every reader of the
// person's own days reads the base calendar, "" for now, and the "" calendar's blank days are its
// value's, sent whole.
@RunWith(RobolectricTestRunner::class)
class CalendarsTest {
  private val database = testDatabase()
  private val edits = OwnEdits(database)
  private val october = LocalDate.parse("2026-10-01")

  @After fun close() = database.close()

  @Test
  fun anotherCalendarsDaysAndPatternsShowNowhereTheBaseCalendarIsRead() = runTest {
    database.write {
      take(calendarChanges(BASE_CALENDAR, "2026-10-05", "day") + calendarChanges(OTHER, "2026-10-06", "live"))
      take(listOf(change { repeatOrders = ordersOf(OTHER, "2026-11-01", "live") }))
      take(listOf(change { day = dayOf(OTHER, "2026-10-07", "live").toBuilder().setField(DayField.DAY_FIELD_PEOPLE).setValue("someone").build() }))
    }
    val calendar = database.ownCalendar().first()
    assertEquals(listOf("day"), calendar.patterns.map { it.id })
    assertEquals(listOf(LocalDate.parse("2026-10-05")), calendar.shown(october, october.plusMonths(2)).keys.toList())
    assertEquals(emptyList<RepeatOrder>(), calendar.orders)
    // 今月のお休み, 次の休み, the widgets and the reminders read that calendar.
    assertEquals(1, calendar.summary(october, LocalDate.parse("2026-10-31")).daysOff)
    assertEquals(LocalDate.parse("2026-10-05"), calendar.nextDayOff(october))
    val dayBefore = Reminder("r", kind = Reminder.Kind.DayBefore("21:00"))
    assertEquals(listOf(LocalDate.parse("2026-10-05")), dayBefore.firings(calendar, october, october.plusMonths(2)).map { it.shiftDay })
    assertEquals(null, calendar.widgetDay(LocalDate.parse("2026-10-06"), calendar.shown(october, october.plusDays(9)), Week(), false).pattern)
    // What the screens read by themselves.
    val values = database.values()
    assertEquals(listOf("2026-10-05"), values.days("2026-10-01", "2026-10-31").first().map { it.date })
    assertEquals(listOf("day"), values.patterns().first().map { it.id })
    assertEquals(emptyList<String>(), values.dayPeople().first())
    // What signing in with an account in use weighs is every calendar's, as the server counts an account's.
    assertEquals(Holdings(shiftDays = 2, repeating = true), database.write { holdings() })
  }

  @Test
  fun aMembersOtherCalendarShowsNowhereInTheGroup() = runTest {
    database.write {
      val changes =
        listOf(
          change { member = member { userId = "u"; displayName = "あや"; joinedAtMs = 1 } },
          change { memberDay = memberDay { userId = "u"; day = dayOf(BASE_CALENDAR, "2026-10-05", "night") } },
          change { memberDay = memberDay { userId = "u"; day = dayOf(OTHER, "2026-10-06", "live") } },
          change {
            memberPattern = memberPattern {
              userId = "u"
              pattern = patternValue { calendarId = OTHER; id = "live"; pattern = markedPattern("ライブ") }
            }
          },
          change { memberRepeatOrders = memberRepeatOrders { userId = "u"; orders = ordersOf(OTHER, "2026-10-01", "live") } },
        )
      take(changes, groupId = "g")
    }
    val calendar = database.values().groupMembers("g", october, LocalDate.parse("2026-10-31")).first().single().calendar
    assertEquals(emptyList<PatternRow>(), calendar.patterns)
    assertEquals(emptyList<RepeatOrder>(), calendar.orders)
    assertEquals(setOf(LocalDate.parse("2026-10-05")), calendar.own.keys)
  }

  @Test
  fun blanksAreTheCalendarsValueSentWholeAndWriteNothingOnTheDays() = runTest {
    database.write {
      takeOwn(change { calendar = calendarValue { id = BASE_CALENDAR; calendar = Calendar.newBuilder().setName("シフト").setPlanSet("kept").build() } })
      take(calendarChanges(BASE_CALENDAR, "2026-10-01", "day") + listOf(change { day = dayOf(BASE_CALENDAR, "2026-10-05", "day") }))
    }
    edits.setBlanks(Blanks.Off)
    val calendar = database.ownCalendar().first()
    assertEquals(Blanks.Off, calendar.blanks)
    assertEquals(Blanks.Off, calendar.blank(LocalDate.parse("2026-10-03")))
    assertEquals(Blanks.Unentered, calendar.blank(LocalDate.parse("2026-10-06")))
    assertEquals(2, calendar.shown(october, LocalDate.parse("2026-10-31")).size)
    // One edit, of the calendar alone.
    val frames = database.write { frames(after = 0) }.first
    assertEquals(listOf(ClientFrame.KindCase.CALENDAR_EDITS), frames.map { it.kindCase })
    val sent = frames.single().calendarEdits.editsList.single().calendar
    assertEquals(BASE_CALENDAR, sent.id)
    assertEquals(Calendar.Blanks.BLANKS_OFF, sent.calendar.blanks)
    assertEquals("シフト", sent.calendar.name)
    assertEquals("kept", sent.calendar.planSet)
    assertTrue(sent.hasHlc())
    // The same again sends nothing more.
    edits.setBlanks(Blanks.Off)
    assertEquals(1, database.write { outbox() }.size)
  }

  @Test
  fun aCalendarDeletedReadsAsOneWithNothingSet() = runTest {
    database.write {
      takeOwn(change { calendar = calendarValue { id = BASE_CALENDAR; calendar = Calendar.newBuilder().setBlanks(Calendar.Blanks.BLANKS_OFF).build() } })
      takeOwn(change { calendar = calendarValue { id = BASE_CALENDAR } })
    }
    assertEquals(Blanks.Unentered, database.ownCalendar().first().blanks)
  }
}

/**
 * A database as the version before calendars left it, migrated as the app opens it: every row kept
 * is the "" calendar's, nothing rewritten (AppDatabase).
 */
@RunWith(RobolectricTestRunner::class)
class CalendarsMigrationTest {
  /** The statements that make version [version]'s tables, as Room exported its schema. */
  private fun schema(version: Int): List<String> {
    val database = Json.parseToJsonElement(File("schemas/app.pochical.kit.AppDatabase/$version.json").readText()).jsonObject.getValue("database").jsonObject
    val tables =
      database.getValue("entities").jsonArray.flatMap { entity ->
        val table = entity.jsonObject.getValue("tableName").jsonPrimitive.content
        val indices = entity.jsonObject["indices"]?.jsonArray.orEmpty().map { it.jsonObject.getValue("createSql").jsonPrimitive.content }
        (listOf(entity.jsonObject.getValue("createSql").jsonPrimitive.content) + indices).map { it.replace("\${TABLE_NAME}", table) }
      }
    return tables + database.getValue("setupQueries").jsonArray.map { it.jsonPrimitive.content }
  }

  @Test
  fun everyRowKeptBeforeCalendarsIsTheEmptyCalendars() = runTest {
    val context = RuntimeEnvironment.getApplication()
    val file = context.getDatabasePath("pochical.db").apply { parentFile?.mkdirs() }
    SQLiteDatabase.openOrCreateDatabase(file, null).use { old ->
      schema(12).forEach(old::execSQL)
      old.execSQL("INSERT INTO days (date, pattern, note) VALUES ('2026-10-01', 'day', 'memo')")
      old.execSQL(
        "INSERT INTO patterns (id, name, emoji, symbol, icon, color, countsAsOff, archived) VALUES ('day', '日勤', '☀️', '日', 'sun', 1, 0, 0)"
      )
      old.execSQL("INSERT INTO patternOrder (position, patternId) VALUES (0, 'day')")
      old.execSQL("INSERT INTO repeatOrders (position, start, sequence, holidaysOff, holidayCountry) VALUES (0, '2026-11-01', 'day', 0, 'JP')")
      old.execSQL(
        "INSERT INTO groupMembers (groupId, userId, displayName, joinedAtMs, `left`, deleted, ownName, photoId, ownPhoto, markStyle, markFill) " +
          "VALUES ('g', 'u', 'あや', 1, 0, 0, 0, '', 0, '', 1)"
      )
      old.execSQL("INSERT INTO memberDays (groupId, userId, date, pattern) VALUES ('g', 'u', '2026-10-02', 'night')")
      old.execSQL(
        "INSERT INTO memberPatterns (groupId, userId, id, name, emoji, symbol, icon, color, countsAsOff, archived) " +
          "VALUES ('g', 'u', 'night', '夜勤', '🌙', '夜', 'moon', 2, 0, 0)"
      )
      old.execSQL(
        "INSERT INTO memberOrders (groupId, userId, position, start, sequence, holidaysOff, holidayCountry) VALUES ('g', 'u', 0, '2026-11-01', 'night', 0, 'JP')"
      )
      old.version = 12
    }
    AppDatabase.open(context).run {
      val calendar = ownCalendar().first()
      assertEquals(listOf("day"), calendar.patterns.map { it.id })
      assertEquals("memo", calendar.note(LocalDate.parse("2026-10-01")))
      assertEquals(listOf("2026-11-01"), calendar.orders.map { it.start.toString() })
      assertEquals(Blanks.Unentered, calendar.blanks)
      read {
        assertEquals(BASE_CALENDAR, day("2026-10-01")?.calendarId)
        assertEquals(listOf(BASE_CALENDAR), patterns().map { it.calendarId })
        assertEquals(listOf(BASE_CALENDAR), repeatOrders().map { it.calendarId })
      }
      val member = values().groupMembers("g", LocalDate.parse("2026-10-01"), LocalDate.parse("2026-10-31")).first().single()
      assertEquals(listOf("night"), member.calendar.patterns.map { it.id })
      assertEquals(setOf(LocalDate.parse("2026-10-02")), member.calendar.own.keys)
      assertEquals(1, member.calendar.orders.size)
      assertEquals(null, values().members("g").first().single().shownCalendars)
      close()
    }
  }
}
