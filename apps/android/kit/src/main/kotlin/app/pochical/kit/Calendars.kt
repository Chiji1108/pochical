package app.pochical.kit

import app.pochical.v1.Calendar
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json

// The user's calendars as the device keeps them (spec/sync-protocol.md, Calendars): each one's
// value, their order and which each group is shown, as the server sent them, and the edit the
// device makes of them so far, the base calendar's blank days.

private val idsSerializer = ListSerializer(String.serializer())

/** Calendar ids as a row keeps them, a JSON array, so "" and none are told apart. */
internal fun calendarIdsJson(ids: List<String>): String = Json.encodeToString(idsSerializer, ids)

/** The calendar as the row keeps it. */
val CalendarRow.value: Calendar
  get() = Calendar.parseFrom(calendar)

/** What the calendar's blank days mean. */
val CalendarRow.blanks: Blanks
  get() = Blanks.of(value.blanks)

/** What the blank days of the member's calendar mean. */
val MemberCalendarRow.blanks: Blanks
  get() = Blanks.of(Calendar.parseFrom(calendar).blanks)
