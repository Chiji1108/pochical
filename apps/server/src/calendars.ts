import { fitsCalendarName, isId } from "@pochical/design/values";

import { Calendar_Blanks } from "./gen/pochical/v1/sync_pb";
import type { Calendar, Change } from "./gen/pochical/v1/sync_pb";

// A person's calendars (#1314, spec/sync-protocol.md, Calendars). "" is
// the id of the calendar there was before calendars, which every day,
// pattern and order from before then is of; an app of protocol 2 knows no
// other.
export const OWN_CALENDAR = "";

/**
 * Whether the User DO takes edits of the calendar: "" alone, until an
 * account keeps calendars of its own making. An edit of any other is
 * acknowledged and dropped, as one of a calendar no longer held.
 */
export const holdsCalendar = (calendarId: string): boolean =>
  calendarId === OWN_CALENDAR;

const BLANKS: ReadonlySet<number> = new Set([
  Calendar_Blanks.UNSPECIFIED,
  Calendar_Blanks.OFF,
  Calendar_Blanks.NONE,
]);

/**
 * Whether a calendar fits what the apps can show: its name
 * (spec/vectors/fits.json, calendarName), blanks they know, and a set of
 * plans named by an id or none.
 */
export const fitsCalendar = ({ blanks, name, planSet }: Calendar): boolean =>
  fitsCalendarName(name) &&
  BLANKS.has(blanks) &&
  (planSet === "" || isId(planSet));

/** The calendar a change's value is of, for the kinds that are of one. */
export const calendarOf = (kind: Change["kind"]): string | undefined => {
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
