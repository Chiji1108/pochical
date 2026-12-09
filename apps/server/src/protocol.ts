import { OWN_CALENDAR } from "./calendars";
import type { Change } from "./gen/pochical/v1/sync_pb";

/**
 * Socket protocol versions the server accepts. Native apps cannot be
 * updated over the air, so old builds keep connecting for months; raise
 * MIN only when a wire change cannot be handled for older clients.
 */
// 2: a preference's value is its key's message (PreferenceValue.message);
// an older build's JSON field would read as the preference cleared.
export const MIN_PROTOCOL_VERSION = 2;
// 3: calendars (spec/sync-protocol.md, Calendars): values of calendars
// other than "" and the calendars themselves, which a socket below it is
// never sent (`readsChange`).
export const CURRENT_PROTOCOL_VERSION = 3;

/** The protocol whose apps read calendars. */
const CALENDARS_PROTOCOL = 3;

/** The calendar a change's value is of, for the kinds that are of one. */
const calendarOf = ({ kind }: Change): string | undefined => {
  if (
    kind.case === "day" ||
    kind.case === "pattern" ||
    kind.case === "patternOrder" ||
    kind.case === "repeatOrders"
  ) {
    return kind.value.calendarId;
  }
  if (kind.case === "memberDay") {
    return kind.value.day?.calendarId;
  }
  if (kind.case === "memberPattern") {
    return kind.value.pattern?.calendarId;
  }
  if (kind.case === "memberRepeatOrders") {
    return kind.value.orders?.calendarId;
  }
  return undefined;
};

/** The kinds of change that are calendars themselves. */
const CALENDAR_KINDS: ReadonlySet<Change["kind"]["case"]> = new Set([
  "calendar",
  "calendarOrder",
  "calendarShares",
  "memberCalendar",
]);

/**
 * Whether an app of `protocolVersion` is sent the change: below
 * CALENDARS_PROTOCOL, which knows only the calendar there was before
 * calendars, the values of "" alone and none of the calendars' own kinds,
 * so it never shows another calendar's days as its own.
 */
export const readsChange = (protocolVersion: number, change: Change): boolean =>
  protocolVersion >= CALENDARS_PROTOCOL ||
  (!CALENDAR_KINDS.has(change.kind.case) &&
    (calendarOf(change) ?? OWN_CALENDAR) === OWN_CALENDAR);
