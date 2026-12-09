import { dayRules } from "@pochical/design/days";
import { fitsCalendarName, isId } from "@pochical/design/values";

import { Calendar_Blanks } from "./gen/pochical/v1/sync_pb";
import type { Calendar, Change } from "./gen/pochical/v1/sync_pb";

// A person's calendars (#1314, spec/sync-protocol.md, Calendars). "" is
// the id of the calendar there was before calendars, which every day,
// pattern and order from before then is of; an app of protocol 2 knows no
// other, and groups are shown it alone so far. It is otherwise as any
// other: renamed, its blanks set and deleted alike.
export const OWN_CALENDAR = "";

/** Whether an id can be a calendar's: "" or an id as the apps make them. */
export const isCalendarId = (id: string): boolean =>
  id === OWN_CALENDAR || isId(id);

const BLANKS: ReadonlySet<number> = new Set([
  Calendar_Blanks.UNSPECIFIED,
  Calendar_Blanks.OFF,
  Calendar_Blanks.NONE,
]);

/** Whether a シフトの期間 is one the apps can page by: none, or 1 to 28. */
const fitsPeriod = (start: number | undefined): boolean =>
  start === undefined || (start >= 1 && start <= dayRules.periodLastStart);

/**
 * Whether a calendar fits what the apps can show: its name
 * (spec/vectors/fits.json, calendarName), blanks they know, a set of
 * plans named by an id or none, and a シフトの期間 every month has.
 */
export const fitsCalendar = ({
  blanks,
  name,
  periodStartDay,
  planSet,
}: Calendar): boolean =>
  fitsCalendarName(name) &&
  BLANKS.has(blanks) &&
  (planSet === "" || isId(planSet)) &&
  fitsPeriod(periodStartDay);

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
