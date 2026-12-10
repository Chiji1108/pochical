package app.pochical.kit

import android.database.sqlite.SQLiteDatabase
import app.pochical.v1.Calendar
import app.pochical.v1.CalendarShare
import app.pochical.v1.CalendarShares
import app.pochical.v1.Change
import app.pochical.v1.ClientFrame
import app.pochical.v1.DayField
import app.pochical.v1.calendarIds
import app.pochical.v1.calendarShare
import app.pochical.v1.calendarShares
import app.pochical.v1.calendarValue
import app.pochical.v1.change
import app.pochical.v1.dayValue
import app.pochical.v1.member
import app.pochical.v1.memberCalendar
import app.pochical.v1.memberDay
import app.pochical.v1.memberPattern
import app.pochical.v1.memberRepeatOrders
import app.pochical.v1.membership
import app.pochical.v1.patternOrder
import app.pochical.v1.patternValue
import app.pochical.v1.repeatOrder
import app.pochical.v1.repeatOrders
import app.pochical.design.ReadyPatterns
import app.pochical.design.SyncLimits
import java.io.File
import java.time.LocalDate
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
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
// person's days reads the calendar it is given, each calendar's value is sent whole, and calendars
// are made, ordered and deleted.
@RunWith(RobolectricTestRunner::class)
class CalendarsTest {
  private val database = testDatabase()
  private val edits = OwnEdits(database)
  private val october = LocalDate.parse("2026-10-01")

  @After fun close() = database.close()

  @Test
  fun eachCalendarReadsItsOwnDaysPatternsAndOrders() = runTest {
    database.write {
      take(calendarChanges(ORIGINAL_CALENDAR, "2026-10-05", "day") + calendarChanges(OTHER, "2026-10-06", "live"))
      take(listOf(change { repeatOrders = ordersOf(OTHER, "2026-11-01", "live") }))
      take(listOf(change { day = dayOf(OTHER, "2026-10-07", "live").toBuilder().setField(DayField.DAY_FIELD_PEOPLE).setValue("someone").build() }))
    }
    val calendar = database.ownCalendar().first()
    assertEquals(listOf("day"), calendar.patterns.map { it.id })
    assertEquals(listOf(LocalDate.parse("2026-10-05")), calendar.shown(october, october.plusMonths(2)).keys.toList())
    assertEquals(emptyList<RepeatOrder>(), calendar.orders)
    // 今月のお休み, 次の休み, the widgets and the reminders read the calendar they are given.
    assertEquals(1, calendar.summary(october, LocalDate.parse("2026-10-31")).daysOff)
    assertEquals(LocalDate.parse("2026-10-05"), calendar.nextDayOff(october))
    val dayBefore = Reminder("r", kind = Reminder.Kind.DayBefore("21:00"))
    assertEquals(listOf(LocalDate.parse("2026-10-05")), dayBefore.firings(ORIGINAL_CALENDAR, calendar, october, october.plusMonths(2)).map { it.shiftDay })
    assertEquals(null, calendar.widgetDay(LocalDate.parse("2026-10-06"), calendar.shown(october, october.plusDays(9)), Week(), false).pattern)
    // What the screens read by themselves.
    val values = database.values()
    assertEquals(listOf("2026-10-05"), values.days("2026-10-01", "2026-10-31").first().map { it.date })
    assertEquals(listOf("day"), values.patterns().first().map { it.id })
    // 一緒に働く人 are the account's, counted on the days of every calendar.
    assertEquals(listOf("someone"), values.dayPeople().first())
    val other = database.ownCalendar(CalendarId.Own(OTHER)).first()
    assertEquals(listOf("live"), other.patterns.map { it.id })
    assertEquals(listOf("2026-11-01"), other.orders.map { it.start.toString() })
    assertEquals(setOf(LocalDate.parse("2026-10-06")), other.shown(october, LocalDate.parse("2026-10-31")).keys)
    // What signing in with an account in use weighs is every calendar's, as the server counts an account's.
    assertEquals(Holdings(shiftDays = 2, repeating = true), database.write { holdings() })
  }

  @Test
  fun theCalendarsAGroupIsShownAreKeptAsTheyCame() = runTest {
    val shares = calendarShares {
      groupId = "g"
      calendars += calendarShare {}
      calendars += calendarShare { calendarId = OTHER; notifyChanges = false }
    }
    database.write { takeOwn(change { calendarShares = shares }) }
    assertEquals(shares, database.read { calendarShares("g") }.shares("g"))
  }

  /** Someone in the group "g" with days in their "" calendar and in [OTHER], a calendar of plans, showing it [shown]. */
  private suspend fun aya(shown: List<String>?) =
    database.write {
      val changes =
        listOf(
          change {
            member = member {
              userId = "u"
              displayName = "あや"
              joinedAtMs = 1
              shown?.let { shownCalendars = calendarIds { ids += it } }
            }
          },
          change { memberDay = memberDay { userId = "u"; day = dayOf(ORIGINAL_CALENDAR, "2026-10-05", "night") } },
          change { memberDay = memberDay { userId = "u"; day = dayOf(OTHER, "2026-10-06", "live") } },
          change {
            memberPattern = memberPattern {
              userId = "u"
              pattern = patternValue { calendarId = OTHER; id = "live"; pattern = markedPattern("ライブ") }
            }
          },
          change { memberRepeatOrders = memberRepeatOrders { userId = "u"; orders = ordersOf(OTHER, "2026-10-01", "live") } },
          change {
            memberCalendar = memberCalendar {
              userId = "u"
              calendar = calendarValue { id = OTHER; calendar = Calendar.newBuilder().setName("推し活").setBlanks(Calendar.Blanks.BLANKS_NONE).build() }
            }
          },
        )
      take(changes, groupId = "g")
    }

  private suspend fun ayasCalendars() = database.values().groupMembers("g", october, LocalDate.parse("2026-10-31")).first().single().calendars

  @Test
  fun eachCalendarAMemberShowsIsARowOfItsOwnDays() = runTest {
    aya(listOf(OTHER, ORIGINAL_CALENDAR))
    val (shifts, plans) = ayasCalendars()
    assertEquals(ORIGINAL_CALENDAR to false, shifts.kept.id.id to shifts.named)
    assertEquals(setOf(LocalDate.parse("2026-10-05")), shifts.days.own.keys)
    assertEquals(emptyList<PatternRow>(), shifts.days.patterns)
    assertEquals(emptyList<RepeatOrder>(), shifts.days.orders)
    assertEquals(OTHER to true, plans.kept.id.id to plans.named)
    assertEquals("推し活", plans.kept.name)
    assertEquals(setOf(LocalDate.parse("2026-10-06")), plans.days.own.keys)
    assertEquals(listOf("live"), plans.days.patterns.map { it.id })
    assertEquals(1, plans.days.orders.size)
    assertEquals(Blanks.None, plans.days.blanks)
  }

  @Test
  fun aMemberNotSaidToShowAnyShowsTheirShiftsAlone() = runTest {
    aya(null)
    assertEquals(listOf(ORIGINAL_CALENDAR), ayasCalendars().map { it.kept.id.id })
    assertEquals(false, database.values().members("g").first().single().onlyLooks)
  }

  @Test
  fun aMemberWhoShowsNoneOnlyLooks() = runTest {
    aya(emptyList())
    assertEquals(emptyList<ShownCalendar>(), ayasCalendars())
    assertEquals(true, database.values().members("g").first().single().onlyLooks)
  }

  @Test
  fun aCalendarShownWhoseValueHasNotComeHasNoRowYet() = runTest {
    aya(listOf(ORIGINAL_CALENDAR, "baito"))
    assertEquals(listOf(ORIGINAL_CALENDAR), ayasCalendars().map { it.kept.id.id })
  }

  /** The person is in the group "g", which their server says is shown [shares], or says nothing of. */
  private suspend fun inG(shares: CalendarShares? = null) =
    database.write { take(listOfNotNull(change { membership = membership { groupId = "g"; name = "家族" } }, shares?.let { change { calendarShares = it } })) }

  private suspend fun shown() = database.values().calendarShares("g").first()

  /** What is sent of the group's calendars, whole. */
  private suspend fun sentShares() = database.write { frames(after = 0) }.first.flatMap { it.calendarEdits.editsList }.filter { it.hasShares() }.map { it.shares }

  @Test
  fun aGroupIsShownTheOriginalCalendarUntilSaidOtherwise() = runTest {
    inG()
    val share = checkNotNull(shown().share(ORIGINAL_CALENDAR))
    assertEquals(true, KeptCalendar.original.tells(share))
    assertEquals(null, shown().share(OTHER))
  }

  @Test
  fun aCalendarShownIsSentWithTheRestAsKept() = runTest {
    inG(calendarShares { groupId = "g"; calendars += calendarShare { notifyChanges = false } })
    val oshi = checkNotNull(edits.makeCalendar("推し活", ReadyPatterns.planSets.first()))
    edits.setShown("g", oshi, true)
    edits.setShown("g", oshi, true)
    val sent = sentShares().single()
    assertEquals("g", sent.groupId)
    assertTrue(sent.hasHlc())
    assertEquals(listOf(calendarShare { notifyChanges = false }, calendarShare { calendarId = oshi.id }), sent.calendarsList)
    assertEquals(sent.calendarsList, shown().calendarsList)
    // Plans newly shown are not told of, until turned on.
    val calendar = database.calendars().first().last()
    assertEquals(false, calendar.tells(checkNotNull(shown().share(oshi.id))))
    edits.setTells("g", oshi, true)
    assertEquals(true, calendar.tells(checkNotNull(shown().share(oshi.id))))
    assertEquals(false, KeptCalendar.original.tells(checkNotNull(shown().share(ORIGINAL_CALENDAR))))
  }

  @Test
  fun aCalendarHiddenIsShownAgainWithNothingSet() = runTest {
    inG(calendarShares { groupId = "g"; calendars += calendarShare { notifyChanges = false } })
    edits.setShown("g", CalendarId.original, false)
    assertEquals(emptyList<CalendarShare>(), shown().calendarsList)
    // One not shown has nothing to tell.
    edits.setTells("g", CalendarId.original, true)
    assertEquals(emptyList<CalendarShare>(), shown().calendarsList)
    edits.setShown("g", CalendarId.original, true)
    assertEquals(listOf(calendarShare {}), shown().calendarsList)
  }

  @Test
  fun aGroupThePersonIsNotInIsShownNothing() = runTest {
    edits.setShown("g", CalendarId.original, false)
    assertEquals(emptyList<CalendarShares>(), sentShares())
  }

  @Test
  fun blanksAreTheCalendarsValueSentWholeAndWriteNothingOnTheDays() = runTest {
    database.write {
      takeOwn(change { calendar = calendarValue { id = ORIGINAL_CALENDAR; calendar = Calendar.newBuilder().setName("シフト").setPlanSet("kept").build() } })
      take(calendarChanges(ORIGINAL_CALENDAR, "2026-10-01", "day") + listOf(change { day = dayOf(ORIGINAL_CALENDAR, "2026-10-05", "day") }))
    }
    edits.setBlanks(CalendarId.original, Blanks.Off)
    val calendar = database.ownCalendar().first()
    assertEquals(Blanks.Off, calendar.blanks)
    assertEquals(Blanks.Off, calendar.blank(LocalDate.parse("2026-10-03")))
    assertEquals(Blanks.Unentered, calendar.blank(LocalDate.parse("2026-10-06")))
    assertEquals(2, calendar.shown(october, LocalDate.parse("2026-10-31")).size)
    // One edit, of the calendar alone.
    val frames = database.write { frames(after = 0) }.first
    assertEquals(listOf(ClientFrame.KindCase.CALENDAR_EDITS), frames.map { it.kindCase })
    val sent = frames.single().calendarEdits.editsList.single().calendar
    assertEquals(ORIGINAL_CALENDAR, sent.id)
    assertEquals(Calendar.Blanks.BLANKS_OFF, sent.calendar.blanks)
    assertEquals("シフト", sent.calendar.name)
    assertEquals("kept", sent.calendar.planSet)
    assertTrue(sent.hasHlc())
    // The same again sends nothing more.
    edits.setBlanks(CalendarId.original, Blanks.Off)
    assertEquals(1, database.write { outbox() }.size)
  }

  @Test
  fun theOriginalCalendarIsKeptUntilDeleted() = runTest {
    assertEquals(listOf(CalendarId.original), database.calendars().first().map { it.id })
    database.write {
      takeOwn(change { calendar = calendarValue { id = OTHER; calendar = Calendar.newBuilder().setName("推し活").build() } })
      takeOwn(change { calendar = calendarValue { id = ORIGINAL_CALENDAR; calendar = Calendar.newBuilder().setBlanks(Calendar.Blanks.BLANKS_OFF).build() } })
    }
    assertEquals(listOf(CalendarId.original, CalendarId.Own(OTHER)), database.calendars().first().map { it.id })
    database.write { takeOwn(change { calendar = calendarValue { id = ORIGINAL_CALENDAR } }) }
    assertEquals(listOf(CalendarId.Own(OTHER)), database.calendars().first().map { it.id })
  }

  @Test
  fun aCalendarOfPlansIsMadeWithItsPlansAndGoesLast() = runTest {
    val oshi = ReadyPatterns.planSets.first()
    val id = checkNotNull(edits.makeCalendar("推し活", oshi))
    assertTrue(isId(id.id) && id.id == id.id.lowercase())
    val calendars = database.calendars().first()
    assertEquals(listOf(CalendarId.original, id), calendars.map { it.id })
    val made = calendars.last()
    assertEquals("推し活", made.name)
    assertEquals(Blanks.None, made.blanks)
    assertEquals("oshi", made.value.planSet)
    assertEquals(false, made.reminds)
    assertEquals(false, made.addsToDeviceCalendar)
    assertEquals(oshi.patterns.map { it.id }, database.ownCalendar(id).first().patterns.map { it.id })
    // Its value goes before what it holds, and the calendars' order after.
    val frames = database.write { frames(after = 0) }.first
    assertEquals(
      listOf(ClientFrame.KindCase.CALENDAR_EDITS, ClientFrame.KindCase.PATTERN_EDITS, ClientFrame.KindCase.CALENDAR_EDITS),
      frames.map { it.kindCase },
    )
    assertEquals(id.id, frames.first().calendarEdits.editsList.single().calendar.id)
    assertTrue(frames[1].patternEdits.editsList.all { (if (it.hasPattern()) it.pattern.calendarId else it.order.calendarId) == id.id })
    assertEquals(listOf(ORIGINAL_CALENDAR, id.id), frames.last().calendarEdits.editsList.single().order.idsList)
    // A calendar of shifts starts with none, its blank days not entered.
    val shifts = checkNotNull(edits.makeCalendar("けんた"))
    assertEquals(Blanks.Unentered, database.calendars().first().last().blanks)
    assertEquals(emptyList<PatternRow>(), database.ownCalendar(shifts).first().patterns)
  }

  @Test
  fun aCalendarOfShiftsIsMadeWithItsJobAtOnceOrNotAtAll() = runTest {
    val job = FirstJob(readyCopies(listOf("day", "night", "off")), listOf("day", "night", "off"), october, october, "JP")
    val id = checkNotNull(edits.makeCalendar("けんた", job = job))
    val made = database.ownCalendar(id).first()
    assertEquals(listOf("day", "night", "off"), made.patterns.map { it.id })
    assertEquals(listOf(listOf("day", "night", "off")), made.orders.map { it.sequence })
    // A job the server would refuse makes no calendar either.
    assertEquals(null, edits.makeCalendar("あや", job = job.copy(sequence = List(SyncLimits.sequence + 1) { "day" })))
    assertEquals(listOf(CalendarId.original, id), database.calendars().first().map { it.id })
  }

  @Test
  fun noCalendarIsMadePastTheLimitOrUnderANameRefused() = runTest {
    assertEquals(null, edits.makeCalendar(" "))
    repeat(SyncLimits.calendars - 1) { assertTrue(edits.makeCalendar("c$it") != null) }
    assertEquals(null, edits.makeCalendar("one more"))
    assertEquals(SyncLimits.calendars, database.calendars().first().size)
  }

  @Test
  fun theLastCalendarIsNeverDeleted() = runTest {
    assertEquals(false, edits.deleteCalendar(CalendarId.original))
    val other = checkNotNull(edits.makeCalendar("推し活"))
    assertEquals(true, edits.deleteCalendar(CalendarId.original))
    assertEquals(listOf(other), database.calendars().first().map { it.id })
    assertEquals(false, edits.deleteCalendar(other))
    // A calendar deleted is edited no more: nothing brings it back.
    edits.renameCalendar(CalendarId.original, "シフト")
    edits.setBlanks(CalendarId.original, Blanks.Off)
    assertEquals(listOf(other), database.calendars().first().map { it.id })
  }

  @Test
  fun anEditOfACalendarDeletedWritesNothing() = runTest {
    // As a page bound to it saves after another device deleted it: nothing lands, here or in another.
    val other = checkNotNull(edits.makeCalendar("けんた"))
    edits.savePattern(other, "day", markedPattern("日勤"))
    assertEquals(true, edits.deleteCalendar(other))
    val written = database.write { outbox() }.size
    edits.setDay(other, "2026-10-10", DayField.DAY_FIELD_PATTERN, "day")
    edits.setDays(other, mapOf(october to ShownDay("day")))
    edits.enter(other, "day", october)
    edits.fill(other, listOf(october), "day")
    assertEquals(null, edits.savePattern(other, "night", markedPattern("夜勤")))
    assertEquals(null, edits.deletePattern(other, "day"))
    edits.orderPatterns(other, listOf("day"))
    edits.putOrder(other, RepeatOrder(listOf("day"), october, holidayCountry = "JP"))
    assertEquals(false, edits.moveOrder(other, october, october.plusDays(1)))
    edits.removeOrder(other, october)
    edits.setHolidaysOff(other, true, start = october)
    assertEquals(false, edits.changeJob(other, readyCopies(listOf("night")), listOf("night"), october, october, "JP"))
    edits.begin(other, readyCopies(listOf("night")), listOf("night"), october, october, "JP")
    edits.setBlanks(other, Blanks.Off)
    assertEquals(written, database.write { outbox() }.size)
    assertEquals(listOf(CalendarId.original), database.calendars().first().map { it.id })
    assertEquals(emptyList<PatternRow>(), database.ownCalendar(CalendarId.original).first().patterns)
  }

  @Test
  fun aCalendarsSwitchesAndNameAreItsValueSentWhole() = runTest {
    database.write {
      takeOwn(change { calendar = calendarValue { id = ORIGINAL_CALENDAR; calendar = Calendar.newBuilder().setName("シフト").setPlanSet("kept").build() } })
    }
    edits.setReminds(CalendarId.original, false)
    edits.setAddsToDeviceCalendar(CalendarId.original, false)
    edits.renameCalendar(CalendarId.original, "仕事")
    val kept = database.calendars().first().single()
    assertEquals(false, kept.reminds)
    assertEquals(false, kept.addsToDeviceCalendar)
    val sent = database.write { frames(after = 0) }.first.single().calendarEdits.editsList.last().calendar.calendar
    assertEquals("仕事", sent.name)
    assertEquals("kept", sent.planSet)
    assertEquals(false, sent.remind)
    assertEquals(false, sent.addToDeviceCalendar)
  }

  @Test
  fun aCalendarMadeWithNoPeriodAskedKeepsTheMonth() = runTest {
    val order = FirstJob(readyCopies(listOf("day", "off")), listOf("day", "off"), october, october, "JP")
    for (id in listOf(edits.makeCalendar("推し活", ReadyPatterns.planSets.first()), edits.makeCalendar("けんた", job = order), edits.makeCalendar("あや"))) {
      val value = database.calendars().first().single { it.id == id }.value
      // In the value it is made with, so the account's of before is never read for it.
      assertTrue(value.hasPeriodStartDay())
      assertEquals(1, value.periodStartDay)
    }
    val sent = database.write { frames(after = 0) }.first.flatMap { it.calendarEdits.editsList }.filter { it.hasCalendar() }
    assertTrue(sent.all { it.calendar.calendar.periodStartDay == 1 })
  }

  @Test
  fun aCalendarsPeriodIsItsValueSentWholeAndItsJobSetsIt() = runTest {
    database.write {
      takeOwn(change { calendar = calendarValue { id = ORIGINAL_CALENDAR; calendar = Calendar.newBuilder().setName("シフト").setRemind(false).build() } })
    }
    edits.setPeriod(CalendarId.original, ShiftPeriod(15))
    // A day no month has is no period at all.
    assertThrows(IllegalArgumentException::class.java) { ShiftPeriod(29) }
    assertThrows(IllegalArgumentException::class.java) { ShiftPeriod(0) }
    assertEquals(ShiftPeriod(15), database.calendars().first().single().period(ShiftPeriod(21)))
    val sent = database.write { frames(after = 0) }.first.single().calendarEdits.editsList.last().calendar.calendar
    assertEquals(15, sent.periodStartDay)
    assertEquals("シフト", sent.name)
    assertEquals(false, sent.remind)
    // はじめの設定, カレンダーを追加 and 新しい仕事にする set the period of the calendar they set up alone.
    val roster = FirstJob(readyCopies(listOf("day", "off")), emptyList(), october, october, "JP", ShiftPeriod(20))
    val other = checkNotNull(edits.makeCalendar("けんた", job = roster))
    assertEquals(ShiftPeriod(20), database.ownCalendar(other).first().period(ShiftPeriod()))
    edits.changeJob(other, readyCopies(listOf("day", "off")), emptyList(), october, october, "JP", ShiftPeriod(1))
    edits.begin(CalendarId.original, readyCopies(listOf("day", "off")), emptyList(), october, october, "JP", ShiftPeriod(25))
    assertEquals(listOf(ShiftPeriod(25), ShiftPeriod(1)), database.calendars().first().map { it.period(ShiftPeriod(21)) })
  }

  @Test
  fun theCalendarsAreOrdered() = runTest {
    val other = checkNotNull(edits.makeCalendar("推し活"))
    edits.orderCalendars(listOf(other, CalendarId.original))
    assertEquals(listOf(other, CalendarId.original), database.calendars().first().map { it.id })
    // One the server would refuse is not kept.
    edits.orderCalendars(listOf(other, other))
    assertEquals(listOf(other, CalendarId.original), database.calendars().first().map { it.id })
  }

  @Test
  fun aNewJobsOrderTakesBackTheDaysOfItsOwnCalendarAlone() = runTest {
    val other = checkNotNull(edits.makeCalendar("けんた"))
    for (calendar in listOf(CalendarId.original, other)) {
      edits.savePattern(calendar, "day", markedPattern("日勤"))
      edits.setDay(calendar, "2026-10-10", DayField.DAY_FIELD_PATTERN, "day")
    }
    edits.changeJob(other, readyCopies(listOf("night")), listOf("night"), october, october, "JP")
    assertEquals("day", database.read { day(ORIGINAL_CALENDAR, "2026-10-10") }?.pattern)
    assertEquals(null, database.read { day(other.id, "2026-10-10") }?.pattern)
  }
}

@Serializable
private data class CalendarVectors(
  val shown: List<Shown>,
  val together: List<Together>,
  val checked: List<Checked>,
  val widget: List<Widget>,
  val fixed: List<Fixed>,
  val switches: List<Switches>,
  val period: List<PeriodCase>,
  val notify: List<Notify>,
  val memberRows: List<MemberRows>,
  val mayEdit: List<MayEdit>,
  val home: List<Home>,
  val followed: List<Followed>,
  val newOwners: List<NewOwners>,
  val editorsAfter: List<After>,
  val leaving: List<Leaving>,
) {
  @Serializable data class Move(val owner: String?, val calendar: String, val toOwner: String, val toCalendar: String)

  @Serializable
  data class Followed(override val name: String, val me: String, val moves: List<Move>, val calendar: Owned, val expected: Owned) : VectorCase

  @Serializable data class Members(val id: String, val members: List<String>)

  @Serializable data class Person(val person: String, val group: String)

  @Serializable
  data class NewOwners(override val name: String, val me: String, val own: Int, val groups: List<Members>, val expected: List<Person>) : VectorCase

  @Serializable
  data class After(
    override val name: String,
    val members: List<String>,
    val editors: List<String>,
    val everyone: Boolean,
    val from: String,
    val to: String,
    val expected: Edits,
  ) : VectorCase

  @Serializable data class Edits(val everyone: Boolean, val people: List<String>)

  @Serializable data class GroupEditors(val id: String, val calendars: Map<String, List<String>>)

  @Serializable data class Asked(val calendar: String, val people: List<Person>)

  @Serializable
  data class Leaving(override val name: String, val me: String, val own: List<String>, val groups: List<GroupEditors>, val expected: List<Asked>) : VectorCase

  @Serializable
  data class MayEdit(override val name: String, val editors: Editors?, val member: Editors.Editor, val expected: Boolean) : VectorCase

  @Serializable data class Owned(val owner: String?, val calendar: String)

  @Serializable data class Editing(val id: String, val editable: List<Owned>)

  @Serializable data class OnHome(val owner: String?, val calendar: String, val group: String?)

  @Serializable
  data class Home(override val name: String, val own: List<String>, val groups: List<Editing>, val hidden: List<Owned>, val expected: List<OnHome>) : VectorCase

  @Serializable
  data class Shown(override val name: String, val kept: List<String>, val order: List<String>, val expected: List<String>) : VectorCase

  @Serializable
  data class Together(override val name: String, val kept: List<String>, val order: List<String>, val picked: List<String>?, val expected: List<String>) :
    VectorCase

  @Serializable
  data class Checked(
    override val name: String,
    val kept: List<String>,
    val order: List<String>,
    val picked: List<String>,
    val tapped: String,
    val expected: List<String>,
  ) : VectorCase

  @Serializable
  data class Widget(override val name: String, val kept: List<String>, val order: List<String>, val picked: String?, val expected: String) :
    VectorCase

  @Serializable
  data class Fixed(override val name: String, val kept: Map<String, String>, val order: List<String>, val expected: String) : VectorCase

  @Serializable data class On(val remind: Boolean, val deviceCalendar: Boolean)

  @Serializable
  data class Switches(override val name: String, val blanks: String, val remind: Boolean?, val deviceCalendar: Boolean?, val expected: On) :
    VectorCase

  @Serializable
  data class PeriodCase(override val name: String, val blanks: String, val periodStartDay: Int?, val account: Int?, val expected: Int) : VectorCase

  @Serializable data class Notify(override val name: String, val blanks: String, val set: Boolean?, val expected: Boolean) : VectorCase

  @Serializable data class Shared(val id: String, val blanks: String)

  @Serializable data class Row(val id: String, val named: Boolean)

  @Serializable data class MemberRows(override val name: String, val shown: List<Shared>, val expected: List<Row>) : VectorCase
}

// spec/vectors/calendars.json: how the apps list the person's calendars and pick one.
class CalendarVectorsTest {
  private val cases = vectors<CalendarVectors>("calendars")

  @Test fun shown() = cases.shown.checkEach({ it.expected }) { shownCalendars(it.kept, it.order) }

  @Test fun together() = cases.together.checkEach({ it.expected }) { calendarsTogether(it.picked, shownCalendars(it.kept, it.order)) }

  @Test fun checked() = cases.checked.checkEach({ it.expected }) { calendarsChecked(it.tapped, it.picked, shownCalendars(it.kept, it.order)) }

  @Test fun widget() = cases.widget.checkEach({ it.expected }) { calendarPicked(it.picked, shownCalendars(it.kept, it.order)) }

  @Test
  fun fixed() =
    cases.fixed.checkEach({ it.expected }) { case ->
      val shown = shownCalendars(case.kept.keys, case.order).map { KeptCalendar(CalendarId.Own(it), Calendar.newBuilder().setBlanks(blanksOf(case.kept.getValue(it)).wire).build()) }
      fixedCalendar(shown).id
    }

  @Test
  fun switches() =
    cases.switches.checkEach({ it.expected }) { case ->
      val blanks = blanksOf(case.blanks)
      CalendarVectors.On(switchOn(blanks, case.remind), switchOn(blanks, case.deviceCalendar))
    }

  @Test
  fun period() =
    cases.period.checkEach({ it.expected }) { case ->
      val value = Calendar.newBuilder().setBlanks(blanksOf(case.blanks).wire).apply { case.periodStartDay?.let { periodStartDay = it } }.build()
      KeptCalendar(CalendarId.Own("c"), value).period(ChosenPeriod(case.account).resolved).start
    }

  @Test
  fun tells() =
    cases.notify.checkEach({ it.expected }) { case ->
      kept("c", case.blanks).tells(calendarShare { case.set?.let { notifyChanges = it } })
    }

  @Test
  fun memberRows() =
    cases.memberRows.checkEach({ it.expected }) { case ->
      memberRows(case.shown.map { kept(it.id, it.blanks) }) { OwnCalendar(emptyList(), emptyMap(), emptyList(), blanks = it.blanks) }
        .map { CalendarVectors.Row(it.kept.id.id, it.named) }
    }

  @Test fun mayEdit() = cases.mayEdit.checkEach({ it.expected }) { mayEdit(it.editors, it.member.userId, it.member.joinedAtMs) }

  @Test
  fun home() =
    cases.home.checkEach({ it.expected }) { case ->
      val editable = case.groups.flatMap { group -> group.editable.map { CalendarId.Others(group.id, checkNotNull(it.owner), it.calendar) } }
      val hidden = case.hidden.mapTo(HashSet()) { HiddenCalendarRow(it.owner.orEmpty(), it.calendar) }
      homeCalendars(case.own.map(CalendarId::Own), editable, hidden).map {
        val others = it as? CalendarId.Others
        CalendarVectors.OnHome(others?.ownerId, it.id, others?.groupId)
      }
    }

  @Test
  fun followed() =
    cases.followed.checkEach({ it.expected }) { case ->
      val moves = CalendarMoves(case.moves.map { MemberCalendarRow("g", it.owner.orEmpty(), it.calendar, byteArrayOf(), it.toOwner, it.toCalendar) }, case.me)
      val now = moves.followed(HiddenCalendarRow(case.calendar.owner.orEmpty(), case.calendar.calendar))
      CalendarVectors.Owned(now.ownerId.ifEmpty { null }, now.calendarId)
    }

  @Test
  fun newOwners() =
    cases.newOwners.checkEach({ it.expected }) { case ->
      newOwners(case.me, case.own, case.groups.map { it.id to it.members }).map { CalendarVectors.Person(it.person, it.group) }
    }

  @Test
  fun editorsAfter() =
    // Everyone stays everyone, with no one named.
    cases.editorsAfter.filterNot { it.everyone }.checkEach({ it.expected.people }) { editorsAfter(it.members, it.editors, it.from, it.to) }

  @Test
  fun leaving() =
    cases.leaving.checkEach({ it.expected }) { case ->
      leavingAsks(case.own, case.groups.map { it.id to it.calendars }).map { (id, people) ->
        CalendarVectors.Asked(id, people.map { CalendarVectors.Person(it.person, it.group) })
      }
    }

  private fun kept(id: String, blanks: String) = KeptCalendar(CalendarId.Own(id), Calendar.newBuilder().setBlanks(blanksOf(blanks).wire).build())

  /** Blanks as blanks.json names them. */
  private fun blanksOf(name: String) =
    when (name) {
      "off" -> Blanks.Off
      "none" -> Blanks.None
      else -> Blanks.Unentered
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
        assertEquals(ORIGINAL_CALENDAR, day("2026-10-01")?.calendarId)
        assertEquals(listOf(ORIGINAL_CALENDAR), patterns().map { it.calendarId })
        assertEquals(listOf(ORIGINAL_CALENDAR), repeatOrders().map { it.calendarId })
      }
      val member = values().groupMembers("g", LocalDate.parse("2026-10-01"), LocalDate.parse("2026-10-31")).first().single()
      val shifts = member.calendars.single().days
      assertEquals(listOf("night"), shifts.patterns.map { it.id })
      assertEquals(setOf(LocalDate.parse("2026-10-02")), shifts.own.keys)
      assertEquals(1, shifts.orders.size)
      assertEquals(null, values().members("g").first().single().shownCalendars)
      close()
    }
  }

  @Test
  fun theCalendarsShownKeptAsIdsAreThoseShownAfterWithNothingSet() = runTest {
    val context = RuntimeEnvironment.getApplication()
    val file = context.getDatabasePath("pochical.db").apply { parentFile?.mkdirs() }
    SQLiteDatabase.openOrCreateDatabase(file, null).use { old ->
      schema(13).forEach(old::execSQL)
      old.execSQL("""INSERT INTO calendarShares (groupId, calendarIds) VALUES ('a', '["","plans"]'), ('b', '[]')""")
      old.version = 13
    }
    AppDatabase.open(context).run {
      val a = values().calendarShares("a").first()
      assertEquals("a", a.groupId)
      assertEquals(listOf(ORIGINAL_CALENDAR, OTHER), a.calendarsList.map { it.calendarId })
      assertEquals(false, a.calendarsList.any { it.hasNotifyChanges() })
      assertEquals(emptyList<CalendarShare>(), values().calendarShares("b").first().calendarsList)
      close()
    }
  }
}
