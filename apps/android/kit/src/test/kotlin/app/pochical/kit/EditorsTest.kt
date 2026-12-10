package app.pochical.kit

import app.pochical.v1.Calendar
import app.pochical.v1.Change
import app.pochical.v1.DayField
import app.pochical.v1.EditorEdits
import app.pochical.v1.RefusedSend
import app.pochical.v1.acked
import app.pochical.v1.calendarEditors
import app.pochical.v1.calendarShare
import app.pochical.v1.calendarShares
import app.pochical.v1.calendarValue
import app.pochical.v1.change
import app.pochical.v1.dayValue
import app.pochical.v1.hiddenCalendar
import app.pochical.v1.hiddenCalendars
import app.pochical.v1.hlc
import app.pochical.v1.member
import app.pochical.v1.memberCalendar
import app.pochical.v1.memberDay
import app.pochical.v1.memberPattern
import app.pochical.v1.memberPatternOrder
import app.pochical.v1.membership
import app.pochical.v1.pattern
import app.pochical.v1.patternOrder
import app.pochical.v1.patternValue
import app.pochical.v1.refusedSend
import app.pochical.v1.calendarIds
import java.time.LocalDate
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

private val october: LocalDate = LocalDate.parse("2026-10-01")

/** さくら's "" calendar, which the tests' person edits in the group "g". */
private val sakuras = CalendarId.Others("g", "sakura", ORIGINAL_CALENDAR)

private fun memberOf(userId: String, at: Long, everyoneEdits: Boolean = false) = change {
  cursor = 1
  member = member {
    this.userId = userId
    displayName = userId
    joinedAtMs = at
    if (everyoneEdits) editedCalendars += calendarShare { editors = calendarEditors { everyone = true } }
  }
}

private fun sakurasDay(date: String, value: String, clock: Long) = change {
  memberDay = memberDay {
    userId = "sakura"
    day = dayValue {
      this.date = date
      field = DayField.DAY_FIELD_PATTERN
      this.value = value
      hlc = hlc {
        physicalMs = clock
        deviceId = "elsewhere"
      }
    }
  }
}

private fun sakurasPattern(id: String) = change {
  memberPattern = memberPattern {
    userId = "sakura"
    pattern = patternValue {
      this.id = id
      pattern = pattern { name = id }
    }
  }
}

/** Calendars of others the person edits in a group (spec/sync-protocol.md, Editors), and the calendars on home. */
@RunWith(RobolectricTestRunner::class)
class EditorsTest {
  private val database = testDatabase()
  private val edits = OwnEdits(database) { 1_000_000 }

  @After fun close() = database.close()

  private suspend fun inG(vararg changes: Change) = database.write {
    claim("me")
    takeMembership(change { membership = membership { groupId = "g"; name = "家族"; joinedAtMs = 1 } })
    take(listOf(memberOf("me", 5), memberOf("sakura", 1, everyoneEdits = true)) + changes, "g")
  }

  private suspend fun calendar(id: CalendarId = sakuras) = database.ownCalendar(id).first()

  private suspend fun shifts() = calendar().own.map { (day, own) -> day.toString() to own.shift }.toMap()

  private suspend fun sent() = database.read { editorFrames("g", 0) }.first.map { it.editorEdits }

  private suspend fun refuse(id: String) = database.write {
    val acked = acked {
      opIds += id
      refused += refusedSend {
        opId = id
        reason = RefusedSend.Reason.REASON_NOT_AN_EDITOR
      }
    }
    acknowledgeEditor(acked, "g").ended
  }

  /** さくら's "" calendar, kept off home, is now [toOwner]'s, as the group says. */
  private suspend fun sakurasMoved(toOwner: String, id: String) {
    inG(memberOf("yuki", 7, everyoneEdits = true))
    edits.setOffHome(sakuras, true)
    database.write {
      take(
        listOf(
          change { memberCalendar = memberCalendar { userId = "sakura"; calendar = calendarValue { movedToUser = toOwner; movedToCalendar = id } } },
          change {
            member = member {
              userId = toOwner
              displayName = toOwner
              joinedAtMs = 7
              shownCalendars = calendarIds { ids += id }
              editedCalendars += calendarShare { calendarId = id; editors = calendarEditors { everyone = true } }
            }
          },
          change { memberCalendar = memberCalendar { userId = toOwner; calendar = calendarValue { this.id = id; calendar = Calendar.getDefaultInstance() } } },
        ),
        "g",
      )
    }
  }

  @Test
  fun aCalendarWhoseOwnerChangedIsHiddenAndShownAsItWas() = runTest {
    sakurasMoved("yuki", "moved")
    val now = CalendarId.Others("g", "yuki", "moved")
    val calendars = database.calendars().first()
    assertEquals(false, calendars.single { it.id == now }.onHome)
    assertEquals(listOf(now), database.moves().first().followed(listOf(sakuras), calendars.map { it.id }))
    // Put back on home as what it is now, nothing of what it was left kept.
    edits.setOffHome(now, false)
    assertEquals(true, database.calendars().first().single { it.id == now }.onHome)
  }

  @Test
  fun aHiddenCalendarGivenToThePersonStaysHiddenOnceTheyLeaveItsGroup() = runTest {
    inG()
    val mine = checkNotNull(edits.makeCalendar("Aさん"))
    edits.setOffHome(sakuras, true)
    val moved = change { memberCalendar = memberCalendar { userId = "sakura"; calendar = calendarValue { movedToUser = "me"; movedToCalendar = mine.id } } }
    database.write { take(listOf(moved), "g") }
    assertEquals(false, database.calendars().first().single { it.id == mine }.onHome)
    database.write { leaveGroup("g") }
    assertEquals(false, database.calendars().first().single { it.id == mine }.onHome)
  }

  @Test
  fun leavingAsksAboutTheCalendarsOthersEditThere() = runTest {
    inG()
    val other = checkNotNull(edits.makeCalendar("さくら"))
    edits.setShown("g", other, true)
    assertEquals(emptyList<CalendarLeft>(), database.leavingAsks("g").first())
    edits.setEditors("g", other, Editors(people = listOf(Editors.Editor("sakura", 1))))
    val (calendar, people) = database.leavingAsks("g").first().single()
    assertEquals(other to listOf("sakura"), calendar.id to people.map { it.userId })
    assertEquals(listOf("sakura"), database.newOwners(other).first().map { it.userId })
    // The new owner is named no more, and the old one is.
    assertEquals(listOf("me"), database.editorsAfter("me", other.id, "sakura").first().single().people.map { it.userId })
  }

  @Test
  fun anothersCalendarIsListedAfterTheirOwnWithItsOwner() = runTest {
    inG()
    val calendars = database.calendars().first()
    assertEquals(listOf(CalendarId.original, sakuras), calendars.map { it.id })
    assertEquals(CalendarOwner("sakura", ""), calendars.last().owner)
    // With no period of its own said it pages by the month, never by the viewer's of before.
    assertEquals(ShiftPeriod(), calendars.last().period(ShiftPeriod(15)))
    assertEquals(listOf(CalendarId.original), calendars.own.map { it.id })
  }

  @Test
  fun aCalendarWhoseValueHasNotComeIsNotListed() = runTest {
    inG()
    val shown = change {
      member = member {
        userId = "sakura"
        displayName = "sakura"
        joinedAtMs = 1
        shownCalendars = calendarIds { ids += "plans" }
        editedCalendars += calendarShare {
          calendarId = "plans"
          editors = calendarEditors { everyone = true }
        }
      }
    }
    database.write { take(listOf(shown), "g") }
    assertEquals(listOf(CalendarId.original), database.calendars().first().map { it.id })
    val value = change {
      memberCalendar = memberCalendar {
        userId = "sakura"
        calendar = calendarValue {
          id = "plans"
          calendar = Calendar.newBuilder().setName("推し活").setPeriodStartDay(15).build()
        }
      }
    }
    database.write { take(listOf(value), "g") }
    val plans = database.calendars().first().last()
    assertEquals("推し活", plans.name)
    assertEquals(ShiftPeriod(15), plans.period(ShiftPeriod()))
  }

  @Test
  fun theirPatternsAreInTheirOrder() = runTest {
    val order = change {
      memberPatternOrder = memberPatternOrder {
        userId = "sakura"
        order = patternOrder { ids += listOf("b", "a") }
      }
    }
    inG(sakurasPattern("a"), sakurasPattern("b"), order)
    assertEquals(listOf("b", "a"), calendar().patterns.map { it.id })
  }

  @Test
  fun anEditShowsAtOnceInTheGroupAndWaitsForItsSocketAlone() = runTest {
    inG(sakurasPattern("day"))
    edits.enter(sakuras, "day", october)
    assertEquals(mapOf("2026-10-01" to "day"), shifts())
    // The group's table shows it alike, and the person's own calendar and outbox have none of it.
    val table = database.values().groupMembers("g", october, october).first().first { it.userId == "sakura" }.calendars.single()
    assertEquals("day", table.days.shown(october, october)[october]?.shift)
    assertEquals(sakuras, table.kept.id)
    assertTrue(table.mayEnter)
    assertEquals(emptyMap<LocalDate, OwnDay>(), calendar(CalendarId.original).own)
    assertEquals(0, database.read { outbox() }.size)
    assertEquals(setOf("g"), database.read { groupsToSend(0) }.value)
    val edit = sent().single()
    assertEquals("sakura", edit.ownerId)
    assertEquals("day", edit.dayEdits.editsList.single().value.value)
  }

  @Test
  fun theirOwnDaysShowAtOnceInTheGroupsShownThem() = runTest {
    inG()
    edits.savePattern(CalendarId.original, "after", markedPattern("明け"))
    edits.savePattern(CalendarId.original, "night", markedPattern("夜勤") { nextDay = "after" })
    edits.enter(CalendarId.original, "night", october)
    suspend fun mine(calendar: CalendarId = CalendarId.original) =
      database.read { listOf(october, october.plusDays(1)).map { memberDay("g", "me", calendar.id, it.toString())?.pattern } }
    assertEquals(listOf("night", "after"), mine())
    // Cleared there as here.
    edits.enter(CalendarId.original, null, october)
    assertEquals(null, mine().first())
    // None of a calendar the group is not shown.
    val plans = checkNotNull(edits.makeCalendar("推し活"))
    edits.enter(plans, "night", october)
    assertEquals(listOf(null, null), mine(plans))
  }

  @Test
  fun aMemoIsThePersonsOwnOfTheDate() = runTest {
    inG()
    edits.setNote("2026-10-01", "歯医者")
    assertEquals("歯医者", calendar().note(october))
  }

  @Test
  fun whatTheGroupSaysIsLeftWhileANewerEditWaits() = runTest {
    inG(sakurasPattern("day"), sakurasPattern("night"), sakurasDay("2026-10-01", "day", clock = 10))
    edits.enter(sakuras, "night", october)
    val mine = sent().single().dayEdits.editsList.single()
    // One set before it, as by its owner meanwhile, is on its way to lose to it.
    database.write { take(listOf(sakurasDay("2026-10-01", "day", clock = 20), sakurasDay("2026-10-02", "day", clock = 20)), "g") }
    assertEquals(mapOf("2026-10-01" to "night", "2026-10-02" to "day"), shifts())
    // The same clock is the edit itself, taken; a newer one won.
    val taken = change {
      memberDay = memberDay {
        userId = "sakura"
        day = mine.value
      }
    }
    database.write { take(listOf(taken), "g") }
    assertEquals("night", shifts()["2026-10-01"])
    database.write { take(listOf(sakurasDay("2026-10-01", "day", clock = 2_000_000)), "g") }
    assertEquals("day", shifts()["2026-10-01"])
    // The next edit orders after it.
    edits.enter(sakuras, "night", october)
    assertEquals("night", shifts()["2026-10-01"])
    assertTrue(sent().single().dayEdits.editsList.last().value.hlc.physicalMs >= 2_000_000)
  }

  @Test
  fun aNewJobsOrderTakesTheDaysBackAsTheServerWill() = runTest {
    inG(sakurasPattern("day"), sakurasDay("2026-09-30", "day", 10), sakurasDay("2026-10-02", "day", 10))
    edits.setRepeatOrders(sakuras, listOf(RepeatOrder(listOf("day"), october, holidayCountry = "JP")), clearFrom = "2026-10-01")
    assertEquals(mapOf("2026-09-30" to "day"), shifts())
    database.write { take(listOf(sakurasDay("2026-10-03", "day", 20)), "g") }
    assertEquals(mapOf("2026-09-30" to "day"), shifts())
    assertEquals("2026-10-01", sent().first().repeatOrdersEdits.editsList.single().clearFrom)
  }

  @Test
  fun theDaysANewJobsOrderTookBackComeAgainWhereItDidNotStand() = runTest {
    inG(sakurasPattern("day"), sakurasDay("2026-10-02", "day", 10))
    edits.enter(sakuras, "day", october)
    val entered = database.read { editorOutbox("g") }.map { it.opId }
    assertEquals(false, database.write { acknowledgeEditor(acked { opIds += entered }, "g") }.takenAgain)
    edits.setRepeatOrders(sakuras, listOf(RepeatOrder(listOf("day"), october, holidayCountry = "JP")), clearFrom = "2026-10-01")
    assertEquals(emptyMap<String, String?>(), shifts())

    // The owner's newer order stood, so the group sends nothing of the days.
    val sent = database.read { editorOutbox("g") }.map { it.opId }
    assertEquals(EditorAcked(ended = emptySet(), takenAgain = true), database.write { acknowledgeEditor(acked { opIds += sent }, "g") })
    assertEquals(0L, database.read { cursorOf("g") })
    inG(sakurasPattern("day"), sakurasDay("2026-10-02", "day", 10))
    assertEquals(mapOf("2026-10-02" to "day"), shifts())
  }

  @Test
  fun framesAreRunsOfOneKindAndCalendarWithTheFinishLast() = runTest {
    val yukis = CalendarId.Others("g", "yuki", ORIGINAL_CALENDAR)
    inG(memberOf("yuki", 2, everyoneEdits = true), sakurasPattern("day"))
    edits.enter(sakuras, "day", october)
    edits.enter(sakuras, "day", october.plusDays(1))
    edits.enter(yukis, "day", october)
    edits.finishEntering(yukis)
    edits.orderPatterns(sakuras, listOf("day"))
    edits.finishEntering(sakuras)
    assertEquals(
      listOf(
        "sakura" to EditorEdits.KindCase.DAY_EDITS,
        "yuki" to EditorEdits.KindCase.DAY_EDITS,
        "yuki" to EditorEdits.KindCase.ENTRY_FINISHED,
        "sakura" to EditorEdits.KindCase.PATTERN_EDITS,
        "sakura" to EditorEdits.KindCase.ENTRY_FINISHED,
      ),
      sent().map { it.ownerId to it.kindCase },
    )
    assertEquals(2, sent().first().dayEdits.editsCount)
  }

  @Test
  fun anEditRefusedIsTakenBackWithAllThatWaitForItsCalendar() = runTest {
    val yukis = CalendarId.Others("g", "yuki", ORIGINAL_CALENDAR)
    inG(memberOf("yuki", 2, everyoneEdits = true), sakurasPattern("day"))
    edits.enter(sakuras, "day", october)
    edits.enter(sakuras, "day", october.plusDays(1))
    edits.enter(yukis, "day", october)
    assertEquals(setOf(sakuras), refuse(sent().first().dayEdits.getEdits(0).opId))
    // The group comes again from the start; another's edits still wait, and show.
    assertEquals(listOf("yuki"), sent().map { it.ownerId })
    inG(memberOf("yuki", 2, everyoneEdits = true), sakurasPattern("day"))
    assertEquals(emptyMap<String, String>(), shifts())
    assertEquals(setOf(october), calendar(yukis).own.keys)
  }

  @Test
  fun aResetKeepsTheGroupUntilItsCatchUpReplacesItAndShowsWhatWaits() = runTest {
    inG(sakurasPattern("day"), sakurasDay("2026-10-02", "day", 10))
    edits.enter(sakuras, "day", october)
    database.write { deleteGroupCursor("g") }
    // Until the catch-up, the calendar is listed and shows what it did: no page on it closes.
    assertEquals(listOf(CalendarId.original, sakuras), database.calendars().first().map { it.id })
    assertEquals(mapOf("2026-10-01" to "day", "2026-10-02" to "day"), shifts())
    inG(sakurasPattern("day"), sakurasDay("2026-10-03", "day", 10))
    assertEquals(mapOf("2026-10-01" to "day", "2026-10-03" to "day"), shifts())
  }

  @Test
  fun anEditNotTheirsToMakeWritesNothing() = runTest {
    inG(memberOf("sakura", 1, everyoneEdits = false))
    edits.enter(sakuras, "day", october)
    edits.finishEntering(sakuras)
    assertEquals(null, edits.deletePattern(sakuras, "day"))
    // What is its owner's alone is never edited, though they may enter it.
    inG()
    edits.renameCalendar(sakuras, "だめ")
    edits.setPeriod(sakuras, ShiftPeriod(15))
    edits.setShown("g", sakuras, false)
    assertEquals(false, edits.deleteCalendar(sakuras))
    assertEquals(0, sent().size)
    assertEquals(0, database.read { outbox() }.size)
  }

  @Test
  fun leavingTheGroupAndSigningOutDropWhatWaits() = runTest {
    inG(sakurasPattern("day"))
    edits.enter(sakuras, "day", october)
    database.write { leaveGroup("g") }
    assertEquals(0, database.read { allEditorOutbox() }.size)
    inG(sakurasPattern("day"))
    edits.enter(sakuras, "day", october)
    edits.setOffHome(sakuras, true)
    database.write { eraseUserData() }
    assertEquals(0, database.read { allEditorOutbox() }.size)
    assertEquals(0, database.read { hiddenCalendars() }.size)
  }

  @Test
  fun editsStampedFarAheadTakeNewClocksWithTheRest() = runTest {
    inG(sakurasPattern("day"))
    OwnEdits(database) { 9_000_000_000 }.enter(sakuras, "day", october)
    database.write { restamp(2_000) }
    assertEquals(2_000L, sent().single().dayEdits.editsList.single().value.hlc.physicalMs)
  }

  @Test
  fun aCalendarKeptOffHomeIsStillListed() = runTest {
    inG()
    edits.setOffHome(sakuras, true)
    assertEquals(listOf(true, false), database.calendars().first().map { it.onHome })
    val sent = database.read { frames(0) }.first.single().calendarEdits.editsList.single().hidden
    assertEquals(listOf(hiddenCalendar { ownerId = "sakura" }), sent.calendarsList)
    edits.setOffHome(sakuras, false)
    assertEquals(listOf(true, true), database.calendars().first().map { it.onHome })
    // As another device keeps them, one naming a calendar gone hiding nothing.
    val elsewhere = change { hiddenCalendars = hiddenCalendars { calendars += listOf(hiddenCalendar {}, hiddenCalendar { calendarId = "gone" }) } }
    database.write {
      acknowledge(outbox().map { it.opId })
      takeOwn(elsewhere)
    }
    assertEquals(listOf(false, true), database.calendars().first().map { it.onHome })
  }

  @Test
  fun theEditorsAreSetWithTheShareAndGoWithIt() = runTest {
    inG()
    val kept = change {
      calendarShares = calendarShares {
        groupId = "g"
        calendars += calendarShare { notifyChanges = false }
      }
    }
    database.write { takeOwn(kept) }
    suspend fun share() = database.values().calendarShares("g").first().share(ORIGINAL_CALENDAR)
    val picked = Editors(people = listOf(Editors.Editor("sakura", 1)))
    edits.setEditors("g", CalendarId.original, picked)
    assertEquals(picked, share()?.editing)
    assertEquals(false, share()?.notifyChanges)
    edits.setEditors("g", CalendarId.original, Editors.none)
    assertEquals(false, share()?.hasEditors())
    edits.setEditors("g", CalendarId.original, Editors(everyone = true))
    edits.setShown("g", CalendarId.original, false)
    edits.setShown("g", CalendarId.original, true)
    assertEquals(Editors.none, share()?.editing)
  }
}

/** The editor's edits on the group's socket. */
@RunWith(RobolectricTestRunner::class)
class EditorSocketTest {
  private val server = FakeServer()
  private val phone = Device(server)

  @After
  fun closeAll() {
    phone.close()
    server.close()
  }

  /** In the group "g" as さくら's editor, what it holds caught up and nothing holding its socket after. */
  private suspend fun editing() {
    phone.account.foreground()
    withTimeout(10_000) { phone.current() }
    server.membership("g")
    server.groupValue("g", memberOf(server.userId, 5))
    server.groupValue("g", memberOf("sakura", 1, everyoneEdits = true))
    server.groupValue("g", sakurasPattern("day"))
    val hold = phone.account.hold("g")
    eventually { calendar().patterns.isNotEmpty() && phone.database.calendars().first().size == 2 }
    hold.release()
  }

  private suspend fun calendar() = phone.database.ownCalendar(sakuras).first()

  private suspend fun members() = phone.database.read { groupMembers("g") }.size

  private suspend fun waiting() = phone.database.read { allEditorOutbox() }.size

  @Test
  fun editsGoOnTheGroupsSocketWithNoPageHoldingIt() = runBlocking {
    editing()
    val edits = OwnEdits(phone.database)
    edits.enter(sakuras, "day", october)
    edits.finishEntering(sakuras)
    eventually { waiting() == 0 }
    assertEquals(listOf(EditorEdits.KindCase.DAY_EDITS, EditorEdits.KindCase.ENTRY_FINISHED), server.editorFrames.map { it.kindCase })
    assertEquals(setOf(october), calendar().own.keys)
  }

  @Test
  fun refusedTheGroupIsTakenAgainAndItIsSaid() = runBlocking {
    editing()
    // Someone else's calendar is listed all along, so nothing holding the group for it lets go.
    val listed = CopyOnWriteArrayList<Int>()
    val watching = launch(Dispatchers.Default) { phone.database.calendars().collect { listed += it.size } }
    server.refuseEditors = true
    val ended = async(start = CoroutineStart.UNDISPATCHED) { phone.account.editingEnded.first() }
    val hold = phone.account.hold("g")
    OwnEdits(phone.database).enter(sakuras, "day", october)
    assertEquals(setOf(sakuras), withTimeout(10_000) { ended.await() })
    assertEquals(0, waiting())
    // The group comes again, without the day.
    eventually { calendar().own.isEmpty() }
    assertEquals(listOf("day"), calendar().patterns.map { it.id })
    assertEquals(setOf(2), listed.toSet())
    watching.cancel()
    hold.release()
  }

  @Test
  fun aCatchUpFromTheStartInSeveralFramesIsTakenWhole() = runBlocking {
    editing()
    val socket = phone.account.chatSocket("g").filterNotNull().first()
    withTimeout(10_000) { socket.state.first { it == SocketState.Closed } }
    // Its members come last, as those whose values changed latest do.
    server.groupValue("g", memberOf(server.userId, 5))
    server.groupValue("g", memberOf("sakura", 1, everyoneEdits = true))
    server.groupValue("g", memberOf("yuki", 2))
    server.splitGroupCatchUps()
    phone.database.write { deleteGroupCursor("g") }
    val hold = phone.account.hold("g")
    // All but the last frame have come: what the device held still shows.
    withTimeout(10_000) { socket.state.first { it is SocketState.CatchingUp } }
    delay(300)
    assertEquals(0L, phone.database.read { cursorOf("g") })
    assertEquals(2, members())
    assertEquals(2, phone.database.calendars().first().size)
    server.releaseCatchUp()
    eventually { phone.database.read { cursorOf("g") } > 0 }
    assertEquals(3, members())
    hold.release()
  }
}
