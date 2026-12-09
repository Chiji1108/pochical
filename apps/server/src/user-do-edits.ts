import { create } from "@bufbuild/protobuf";
import { COWORKERS_MAX, syncLimits } from "@pochical/design/limits";
import {
  fitsCoworkerName,
  fitsPatternOrder,
  isId,
  isIdList,
} from "@pochical/design/values";
import { and, asc, count, eq, gte, inArray, isNotNull } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { fitsCalendar } from "./calendars";
import { fitsField } from "./day-values";
import { CalendarSchema } from "./gen/pochical/v1/sync_pb";
import type {
  CalendarValue,
  Change,
  CoworkerOrder,
  CoworkerValue,
  DayValue,
  PatternOrder,
  PatternValue,
  PreferenceValue,
  RepeatOrdersEdit,
} from "./gen/pochical/v1/sync_pb";
import { clockAfter } from "./hlc";
import type { Clock } from "./hlc";
import { hasDeviceClock } from "./ids";
import { givesWay, heldBackBy, ORDER_FIELDS } from "./order-clears";
import type { Floor } from "./order-clears";
import { fitsClearFrom, fitsCoworkerOrder, fitsOrders } from "./order-values";
import { fitsPattern } from "./pattern-values";
import { fitsPreference } from "./preference-values";
import {
  calendars,
  coworkerOrder,
  coworkers,
  dayFields,
  orderClears,
  patternOrder,
  patterns,
  preferences,
  repeatOrders,
} from "./user-do-schema";
import {
  calendarChange,
  clockColumns,
  clockOfHlc,
  clockOfRow,
  coworkerChange,
  coworkerOrderChange,
  dayChange,
  encodeCalendar,
  encodeOrders,
  encodePattern,
  isNewer,
  orderChange,
  ordersOfRow,
  parseIds,
  patternChange,
  preferenceChange,
  repeatOrdersChange,
} from "./user-do-values";
import type {
  CalendarRow,
  CoworkerOrderRow,
  CoworkerRow,
  DayRow,
  OrderRow,
  PatternRow,
  PreferenceRow,
  RepeatOrdersRow,
} from "./user-do-values";

// The owner's edits as the User DO takes them (spec/sync-protocol.md,
// Shifts): each value written at a cursor of its own (`nextCursor`) when its
// clock is newer than the one stored, checked against what it may hold
// first. Days, patterns and orders are each within the calendar they name
// (`calendarId`), as are the floors and the cap on patterns; which
// calendars the user holds is the caller's to ask first.

/**
 * The clock a value is written with: the edit's own when the value fits,
 * else one just past it, so the device that made it takes the correction.
 */
const writtenClock = (clock: Clock, fits: boolean): Clock =>
  fits ? clock : clockAfter(clock);

const writeDay = (db: DrizzleSqliteDODatabase, row: DayRow): Change => {
  db.insert(dayFields)
    .values(row)
    .onConflictDoUpdate({
      set: row,
      target: [dayFields.calendarId, dayFields.date, dayFields.field],
    })
    .run();
  return dayChange(row);
};

/** Where taken orders cleared a calendar's days, and when. */
export type FloorsOf = (calendarId: string) => readonly Floor[];

/**
 * Reads each calendar's floors once, for a frame of day edits: no day
 * edit lays a floor.
 */
export const orderFloorsOf = (db: DrizzleSqliteDODatabase): FloorsOf => {
  const read = new Map<string, readonly Floor[]>();
  return (calendarId) => {
    let floors = read.get(calendarId);
    if (floors === undefined) {
      floors = db
        .select()
        .from(orderClears)
        .where(eq(orderClears.calendarId, calendarId))
        .all()
        .map((row) => ({ clock: clockOfRow(row), from: row.fromDate }));
      read.set(calendarId, floors);
    }
    return floors;
  };
};

export const applyDay = (
  db: DrizzleSqliteDODatabase,
  edit: DayValue,
  nextCursor: () => number,
  floorsOf: FloorsOf
): Change | undefined => {
  const { calendarId } = edit;
  const key = and(
    eq(dayFields.calendarId, calendarId),
    eq(dayFields.date, edit.date),
    eq(dayFields.field, edit.field)
  );
  const stored = db.select().from(dayFields).where(key).get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  // An edit made before orders that cleared its day arrived late: it
  // would bring back what they took, so it gets the clear instead, under
  // the clear's clock, which a later edit from the same device outranks.
  const floor = heldBackBy(floorsOf(calendarId), edit.date, edit.field, clock);
  if (floor) {
    return writeDay(db, {
      ...clockColumns(floor.clock),
      calendarId,
      cursor: nextCursor(),
      date: edit.date,
      field: edit.field,
      value: null,
    });
  }
  const fits = fitsField(edit.field, edit.value);
  const row: DayRow = {
    ...clockColumns(writtenClock(clock, fits)),
    calendarId,
    cursor: nextCursor(),
    date: edit.date,
    field: edit.field,
    // A value that does not fit leaves what was stored (or nothing).
    value: fits ? (edit.value ?? null) : (stored?.value ?? null),
  };
  return writeDay(db, row);
};

/**
 * Whether the calendar keeps syncLimits.patterns patterns already, so that
 * two devices adding patterns apart never keep more than an order of them
 * can hold.
 */
const patternsFull = (
  db: DrizzleSqliteDODatabase,
  calendarId: string
): boolean => {
  const kept =
    db
      .select({ kept: count() })
      .from(patterns)
      .where(and(eq(patterns.calendarId, calendarId), isNotNull(patterns.data)))
      .get()?.kept ?? 0;
  return kept >= syncLimits.patterns;
};

export const applyPattern = (
  db: DrizzleSqliteDODatabase,
  edit: PatternValue,
  nextCursor: () => number
): Change | undefined => {
  const { calendarId } = edit;
  if (!(isId(edit.id) && hasDeviceClock(edit))) {
    return undefined;
  }
  const stored = db
    .select()
    .from(patterns)
    .where(and(eq(patterns.calendarId, calendarId), eq(patterns.id, edit.id)))
    .get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  // A pattern newly kept past syncLimits.patterns is refused, answered as
  // deleted, as a coworker past COWORKERS_MAX is.
  const adding = edit.pattern !== undefined && (stored?.data ?? null) === null;
  const fits =
    edit.pattern === undefined ||
    (fitsPattern(edit.id, edit.pattern) &&
      !(adding && patternsFull(db, calendarId)));
  let data = stored?.data ?? null;
  if (fits) {
    data = edit.pattern === undefined ? null : encodePattern(edit.pattern);
  }
  const row: PatternRow = {
    ...clockColumns(writtenClock(clock, fits)),
    calendarId,
    cursor: nextCursor(),
    data,
    id: edit.id,
  };
  db.insert(patterns)
    .values(row)
    .onConflictDoUpdate({
      set: row,
      target: [patterns.calendarId, patterns.id],
    })
    .run();
  return patternChange(row);
};

export const applyPatternOrder = (
  db: DrizzleSqliteDODatabase,
  edit: PatternOrder,
  nextCursor: () => number
): Change | undefined => {
  const { calendarId } = edit;
  if (!hasDeviceClock(edit)) {
    return undefined;
  }
  const stored = db
    .select()
    .from(patternOrder)
    .where(eq(patternOrder.calendarId, calendarId))
    .get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const fits = fitsPatternOrder(edit.ids);
  const ids = fits ? edit.ids : parseIds(stored?.ids ?? "[]");
  const row: OrderRow = {
    ...clockColumns(writtenClock(clock, fits)),
    calendarId,
    cursor: nextCursor(),
    ids: JSON.stringify(ids),
  };
  db.insert(patternOrder)
    .values(row)
    .onConflictDoUpdate({ set: row, target: patternOrder.calendarId })
    .run();
  return orderChange(row);
};

/**
 * Clears the own pattern and times of the orders' calendar's days from
 * `from` set before the orders, each at a cursor of its own, and keeps
 * where they cleared, so an edit made before them that arrives later
 * cannot bring them back.
 */
const giveDaysToOrders = (
  db: DrizzleSqliteDODatabase,
  from: string,
  orders: RepeatOrdersRow,
  nextCursor: () => number
): Change[] => {
  const { calendarId } = orders;
  const floor: Floor = { clock: clockOfRow(orders), from };
  const stored = db
    .select()
    .from(orderClears)
    .where(
      and(
        eq(orderClears.calendarId, calendarId),
        eq(orderClears.fromDate, from)
      )
    )
    .get();
  if (isNewer(floor.clock, stored)) {
    const row = { ...clockColumns(floor.clock), calendarId, fromDate: from };
    db.insert(orderClears)
      .values(row)
      .onConflictDoUpdate({
        set: row,
        target: [orderClears.calendarId, orderClears.fromDate],
      })
      .run();
  }
  const owned = db
    .select()
    .from(dayFields)
    .where(
      and(
        eq(dayFields.calendarId, calendarId),
        gte(dayFields.date, from),
        inArray(dayFields.field, ORDER_FIELDS),
        isNotNull(dayFields.value)
      )
    )
    .orderBy(asc(dayFields.date), asc(dayFields.field))
    .all()
    .filter((row) => givesWay(row.date, row.field, clockOfRow(row), floor));
  return owned.map((kept) => {
    const row: DayRow = {
      ...clockColumns(floor.clock),
      calendarId,
      cursor: nextCursor(),
      date: kept.date,
      field: kept.field,
      value: null,
    };
    db.update(dayFields)
      .set(row)
      .where(
        and(
          eq(dayFields.calendarId, calendarId),
          eq(dayFields.date, row.date),
          eq(dayFields.field, row.field)
        )
      )
      .run();
    return dayChange(row);
  });
};

/**
 * Orders taken when newer and fitting; then, in the same transaction,
 * the days from `clear_from` give their own pattern and times back to
 * them, those older than the edit (spec/sync-protocol.md, Repeating
 * orders). Orders that lose, or do not fit, clear nothing.
 */
export const applyRepeatOrders = (
  db: DrizzleSqliteDODatabase,
  { clearFrom, orders: edit }: RepeatOrdersEdit,
  nextCursor: () => number
): Change[] => {
  if (!hasDeviceClock(edit)) {
    return [];
  }
  const { calendarId } = edit;
  const stored = db
    .select()
    .from(repeatOrders)
    .where(eq(repeatOrders.calendarId, calendarId))
    .get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return [];
  }
  const fits = fitsOrders(edit.orders) && fitsClearFrom(edit.orders, clearFrom);
  // Orders that do not fit leave what was stored (or none).
  let kept = edit.orders;
  if (!fits) {
    kept = stored ? ordersOfRow(stored).orders : [];
  }
  const row: RepeatOrdersRow = {
    ...clockColumns(writtenClock(clock, fits)),
    calendarId,
    cursor: nextCursor(),
    data: encodeOrders(kept),
  };
  db.insert(repeatOrders)
    .values(row)
    .onConflictDoUpdate({ set: row, target: repeatOrders.calendarId })
    .run();
  const changes = [repeatOrdersChange(row)];
  if (fits && clearFrom !== undefined) {
    changes.push(...giveDaysToOrders(db, clearFrom, row, nextCursor));
  }
  return changes;
};

/**
 * One of the user's calendars, taken as a pattern is, whole. A device
 * neither deletes nor moves one: the account keeps at least one calendar,
 * and "" is the only one it holds yet, and only the server moves one
 * (spec/sync-protocol.md, Calendars). Such an edit, one of a calendar
 * moved away, or one that does not fit, is answered with the value
 * stored, or with the "" calendar as it is before anything of it is kept.
 */
export const applyCalendar = (
  db: DrizzleSqliteDODatabase,
  edit: CalendarValue,
  nextCursor: () => number
): Change | undefined => {
  if (!hasDeviceClock(edit)) {
    return undefined;
  }
  const stored = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, edit.id))
    .get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const { calendar } = edit;
  // One moved away is the server's to change, never a device's.
  const moved = stored !== undefined && stored.movedToGroup !== null;
  const fits =
    !moved &&
    calendar !== undefined &&
    fitsCalendar(calendar) &&
    edit.movedToGroup === "" &&
    edit.movedToUser === "";
  // What does not fit leaves what was kept: for the "" calendar before
  // anything of it was, a calendar with nothing set.
  let data = stored?.data ?? null;
  if (fits) {
    data = encodeCalendar(calendar);
  } else if (stored === undefined) {
    data = encodeCalendar(create(CalendarSchema));
  }
  const row: CalendarRow = {
    ...clockColumns(writtenClock(clock, fits)),
    cursor: nextCursor(),
    data,
    id: edit.id,
    movedToGroup: stored?.movedToGroup ?? null,
  };
  db.insert(calendars)
    .values(row)
    .onConflictDoUpdate({ set: row, target: calendars.id })
    .run();
  return calendarChange(row);
};

/** Whether the user keeps COWORKERS_MAX coworkers already. */
const coworkersFull = (db: DrizzleSqliteDODatabase): boolean => {
  const kept =
    db
      .select({ kept: count() })
      .from(coworkers)
      .where(isNotNull(coworkers.name))
      .get()?.kept ?? 0;
  return kept >= COWORKERS_MAX;
};

export const applyCoworker = (
  db: DrizzleSqliteDODatabase,
  edit: CoworkerValue,
  nextCursor: () => number
): Change | undefined => {
  if (!(isId(edit.id) && hasDeviceClock(edit))) {
    return undefined;
  }
  const stored = db
    .select()
    .from(coworkers)
    .where(eq(coworkers.id, edit.id))
    .get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  // A coworker newly kept past COWORKERS_MAX is refused, answered as
  // deleted, like a name that does not fit.
  const adding = edit.name !== undefined && (stored?.name ?? null) === null;
  const fits =
    edit.name === undefined ||
    (fitsCoworkerName(edit.name) && !(adding && coworkersFull(db)));
  const row: CoworkerRow = {
    ...clockColumns(writtenClock(clock, fits)),
    cursor: nextCursor(),
    id: edit.id,
    name: fits ? (edit.name ?? null) : (stored?.name ?? null),
  };
  db.insert(coworkers)
    .values(row)
    .onConflictDoUpdate({ set: row, target: coworkers.id })
    .run();
  return coworkerChange(row);
};

export const applyCoworkerOrder = (
  db: DrizzleSqliteDODatabase,
  edit: CoworkerOrder,
  nextCursor: () => number
): Change | undefined => {
  if (!hasDeviceClock(edit)) {
    return undefined;
  }
  const stored = db.select().from(coworkerOrder).get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const fits = fitsCoworkerOrder(edit.ids);
  let ids = fits ? edit.ids : parseIds(stored?.ids ?? "[]");
  // An order past COWORKERS_MAX names coworkers the server refused: it
  // keeps the person's order of those they do keep.
  if (!fits && isIdList(edit.ids)) {
    const kept = new Set(
      db
        .select({ id: coworkers.id })
        .from(coworkers)
        .where(isNotNull(coworkers.name))
        .all()
        .map(({ id }) => id)
    );
    ids = edit.ids.filter((id) => kept.has(id)).slice(0, COWORKERS_MAX);
  }
  const row: CoworkerOrderRow = {
    ...clockColumns(writtenClock(clock, fits)),
    cursor: nextCursor(),
    id: 1,
    ids: JSON.stringify(ids),
  };
  db.insert(coworkerOrder)
    .values(row)
    .onConflictDoUpdate({ set: row, target: coworkerOrder.id })
    .run();
  return coworkerOrderChange(row);
};

export const applyPreference = (
  db: DrizzleSqliteDODatabase,
  edit: PreferenceValue,
  nextCursor: () => number
): Change | undefined => {
  if (!(isId(edit.key) && hasDeviceClock(edit))) {
    return undefined;
  }
  const stored = db
    .select()
    .from(preferences)
    .where(eq(preferences.key, edit.key))
    .get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  // One too long keeps what was there, as a name that does not fit.
  const fits = edit.message === undefined || fitsPreference(edit.message);
  const row: PreferenceRow = {
    ...clockColumns(writtenClock(clock, fits)),
    cursor: nextCursor(),
    key: edit.key,
    value: fits ? (edit.message ?? null) : (stored?.value ?? null),
  };
  db.insert(preferences)
    .values(row)
    .onConflictDoUpdate({ set: row, target: preferences.key })
    .run();
  return preferenceChange(row);
};
