import { dayRules } from "@pochical/design/days";
import { fitsCalendarName, isId } from "@pochical/design/values";

import { Calendar_Blanks } from "./gen/pochical/v1/sync_pb";
import type {
  Calendar,
  CalendarEditors,
  Change,
} from "./gen/pochical/v1/sync_pb";

// A person's calendars (#1314, spec/sync-protocol.md, Calendars). "" is
// the id of the calendar there was before calendars, which every day,
// pattern and order from before then is of; an app of protocol 2 knows no
// other, and a group is shown it alone until the person chooses for it. It
// is otherwise as any other: renamed, its blanks set and deleted alike.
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

/**
 * The calendars in the order the apps list them
 * (spec/vectors/calendars.json, shown): those `order` names that are
 * `kept`, in its order, then those it does not name by id, "" first.
 */
export const calendarsInOrder = (
  kept: ReadonlySet<string>,
  order: readonly string[]
): string[] => {
  const named = new Set(order.filter((id) => kept.has(id)));
  return [...named, ...[...kept].filter((id) => !named.has(id)).toSorted()];
};

/**
 * Whether a calendar's changes are said in a group shown it
 * (spec/vectors/calendars.json, notify): as set for the two, else so but
 * for a calendar of plans.
 */
export const tellsGroup = (
  blanks: Calendar_Blanks,
  set: boolean | undefined
): boolean => set ?? blanks !== Calendar_Blanks.NONE;

/**
 * The rows a member has in a group's tables (spec/vectors/calendars.json,
 * memberRows), of the calendars they show it in their order: their shifts,
 * the first calendar of shifts, said as the member alone, then the others,
 * each `named`: said by its own name.
 */
export const memberRows = (
  shown: readonly { blanks: Calendar_Blanks; id: string }[]
): { id: string; named: boolean }[] => {
  const shifts = shown.find(({ blanks }) => blanks !== Calendar_Blanks.NONE);
  return [
    ...(shifts === undefined ? [] : [{ id: shifts.id, named: false }]),
    ...shown
      .filter(({ id }) => id !== shifts?.id)
      .map(({ id }) => ({ id, named: true })),
  ];
};

/** A calendar's name as groups say it: シフト or 予定 for one with none. */
export const calendarName = ({ blanks, name }: Calendar): string => {
  if (name !== "") {
    return name;
  }
  return blanks === Calendar_Blanks.NONE ? "予定" : "シフト";
};

/**
 * The calendar a change is of, for the kinds that are of one: a value
 * within it, or the calendar itself.
 */
export const calendarOf = (kind: Change["kind"]): string | undefined => {
  if (kind.case === "calendar") {
    return kind.value.id;
  }
  if (kind.case === "memberCalendar") {
    return kind.value.calendar?.id;
  }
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
  if (kind.case === "memberPatternOrder") {
    return kind.value.order?.calendarId;
  }
  if (kind.case === "memberRepeatOrders") {
    return kind.value.orders?.calendarId;
  }
  return undefined;
};

/**
 * Whether someone of a group may edit a calendar of another's there
 * (spec/vectors/calendars.json, mayEdit): everyone in it, or the people
 * picked, each as of the joining they were picked in.
 */
export const mayEdit = (
  editors: CalendarEditors | undefined,
  member: { joinedAtMs: number; userId: string }
): boolean =>
  editors !== undefined &&
  (editors.everyone ||
    editors.people.some(
      ({ joinedAtMs, userId }) =>
        userId === member.userId && Number(joinedAtMs) === member.joinedAtMs
    ));
