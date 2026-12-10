import { create } from "@bufbuild/protobuf";
import { COWORKERS_MAX, syncLimits } from "@pochical/design/limits";
import {
  fitsCalendarOrder,
  fitsCoworkerName,
  fitsPatternOrder,
  isId,
  isIdList,
} from "@pochical/design/values";
import { and, asc, count, eq, gte, inArray, isNotNull, ne } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { fitsCalendar, isCalendarId, OWN_CALENDAR } from "./calendars";
import { dayCalendarOf, fitsField } from "./day-values";
import { CalendarSchema, DayField } from "./gen/pochical/v1/sync_pb";
import type {
  CalendarOrder,
  CalendarValue,
  Change,
  CoworkerOrder,
  CoworkerValue,
  DayValue,
  HiddenCalendars,
  PatternOrder,
  PatternValue,
  PreferenceValue,
  RepeatOrdersEdit,
} from "./gen/pochical/v1/sync_pb";
import { clockAfter, compareClocks } from "./hlc";
import type { Clock } from "./hlc";
import { hasDeviceClock } from "./ids";
import { givesWay, heldBackBy, ORDER_FIELDS } from "./order-clears";
import type { Floor } from "./order-clears";
import { fitsClearFrom, fitsCoworkerOrder, fitsOrders } from "./order-values";
import { fitsPattern } from "./pattern-values";
import { fitsPreference } from "./preference-values";
import {
  calendarOrder,
  calendars,
  coworkerOrder,
  coworkers,
  dayFields,
  hiddenCalendars,
  orderClears,
  patternOrder,
  patterns,
  preferences,
  repeatOrders,
} from "./user-do-schema";
import {
  calendarChange,
  calendarOrderChange,
  clockColumns,
  clockOfHlc,
  clockOfRow,
  coworkerChange,
  coworkerOrderChange,
  dayChange,
  encodeCalendar,
  encodeHidden,
  encodeOrders,
  encodePattern,
  hiddenCalendarsChange,
  isNewer,
  orderChange,
  ordersOfRow,
  parseIds,
  patternChange,
  preferenceChange,
  repeatOrdersChange,
} from "./user-do-values";
import type {
  CalendarOrderRow,
  CalendarRow,
  ClockColumns,
  CoworkerOrderRow,
  CoworkerRow,
  DayRow,
  HiddenCalendarsRow,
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
// calendars the user holds is the caller's to ask first (heldCalendarsOf).

/**
 * The clock a value is written with: the edit's own when the value fits,
 * else one just past it, so the device that made it takes the correction.
 */
export const writtenClock = (clock: Clock, fits: boolean): Clock =>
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
  floorsOf: FloorsOf,
  editedBy: string | null
): Change | undefined => {
  const calendarId = dayCalendarOf(edit);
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
      editedBy: stored?.editedBy ?? null,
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
    // A value that does not fit leaves what was stored (or nothing), as
    // set by whoever set it.
    editedBy: fits ? editedBy : (stored?.editedBy ?? null),
    field: edit.field,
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
  nextCursor: () => number,
  editedBy: string | null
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
      editedBy,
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
  nextCursor: () => number,
  editedBy: string | null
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
    changes.push(...giveDaysToOrders(db, clearFrom, row, nextCursor, editedBy));
  }
  return changes;
};

/** The ids of the calendars the user keeps. */
export const keptCalendars = (db: DrizzleSqliteDODatabase): Set<string> => {
  const rows = db
    .select({ data: calendars.data, id: calendars.id })
    .from(calendars)
    .all();
  const live = new Set(
    rows.filter(({ data }) => data !== null).map(({ id }) => id)
  );
  // The calendar there was before calendars is kept until deleted, with no
  // value of it or one.
  if (!rows.some(({ id }) => id === OWN_CALENDAR)) {
    live.add(OWN_CALENDAR);
  }
  return live;
};

/** Whether the user holds a calendar, to take edits of its days. */
export type HeldCalendars = (calendarId: string) => boolean;

/**
 * The calendars the user holds, read once for a frame of edits of days,
 * patterns or orders: those kept, never one deleted or passed on, nor one
 * never made. A device sends a calendar it makes before anything of it
 * (spec/sync-protocol.md, Outbox), so an edit of one not held is of one
 * gone, and is only acknowledged.
 */
export const heldCalendarsOf = (db: DrizzleSqliteDODatabase): HeldCalendars => {
  const live = keptCalendars(db);
  return (calendarId) => live.has(calendarId);
};

/**
 * The clock a value of a calendar deleted is cleared with: past both the
 * deletion's and the value's own, so every device and group takes it, a
 * value set after the deletion on a device's clock included.
 */
const clearedClock = (deleted: Clock, stored: ClockColumns): Clock => {
  const kept = clockOfRow(stored);
  return clockAfter(compareClocks(kept, deleted) > 0 ? kept : deleted);
};

/**
 * Clears what a calendar deleted or passed on holds, each value at a cursor of its own
 * and a clock past what it held (clearedClock), so every device and group
 * drops it as any value cleared: its days' fields but their memos, which are
 * no calendar's (dayCalendarOf), its patterns, their order and its
 * repeating orders. Where its orders cleared days is let go with
 * them.
 */
export const clearCalendar = (
  db: DrizzleSqliteDODatabase,
  calendarId: string,
  clock: Clock,
  nextCursor: () => number
): Change[] => {
  const cleared = (stored: ClockColumns) =>
    clockColumns(clearedClock(clock, stored));
  const changes: Change[] = [];
  const days = db
    .select()
    .from(dayFields)
    .where(
      and(
        eq(dayFields.calendarId, calendarId),
        isNotNull(dayFields.value),
        ne(dayFields.field, DayField.NOTE)
      )
    )
    .orderBy(asc(dayFields.date), asc(dayFields.field))
    .all();
  for (const kept of days) {
    const row: DayRow = {
      ...kept,
      ...cleared(kept),
      cursor: nextCursor(),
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
    changes.push(dayChange(row));
  }
  const kept = db
    .select()
    .from(patterns)
    .where(and(eq(patterns.calendarId, calendarId), isNotNull(patterns.data)))
    .orderBy(asc(patterns.id))
    .all();
  for (const pattern of kept) {
    const row: PatternRow = {
      ...pattern,
      ...cleared(pattern),
      cursor: nextCursor(),
      data: null,
    };
    db.update(patterns)
      .set(row)
      .where(and(eq(patterns.calendarId, calendarId), eq(patterns.id, row.id)))
      .run();
    changes.push(patternChange(row));
  }
  const order = db
    .select()
    .from(patternOrder)
    .where(eq(patternOrder.calendarId, calendarId))
    .get();
  if (order !== undefined && parseIds(order.ids).length > 0) {
    const row: OrderRow = {
      ...cleared(order),
      calendarId,
      cursor: nextCursor(),
      ids: "[]",
    };
    db.update(patternOrder)
      .set(row)
      .where(eq(patternOrder.calendarId, calendarId))
      .run();
    changes.push(orderChange(row));
  }
  const orders = db
    .select()
    .from(repeatOrders)
    .where(eq(repeatOrders.calendarId, calendarId))
    .get();
  if (orders !== undefined && ordersOfRow(orders).orders.length > 0) {
    const row: RepeatOrdersRow = {
      ...cleared(orders),
      calendarId,
      cursor: nextCursor(),
      data: encodeOrders([]),
    };
    db.update(repeatOrders)
      .set(row)
      .where(eq(repeatOrders.calendarId, calendarId))
      .run();
    changes.push(repeatOrdersChange(row));
  }
  db.delete(orderClears).where(eq(orderClears.calendarId, calendarId)).run();
  return changes;
};

/**
 * Whether a calendar's edit is taken: never one of a calendar deleted or
 * passed on, which is so for good, nor one only the server sets (where it
 * went); a deletion while the account keeps another, as it keeps at least
 * one; a value that fits, a calendar newly kept only below
 * syncLimits.calendars.
 */
const takesCalendar = (
  edit: CalendarValue,
  live: Set<string>,
  stored: CalendarRow | undefined
): boolean => {
  const gone = !live.has(edit.id) && stored !== undefined;
  if (gone || edit.movedToUser !== "" || edit.movedToCalendar !== "") {
    return false;
  }
  if (edit.calendar === undefined) {
    return live.size > 1;
  }
  const adding = !live.has(edit.id);
  return (
    fitsCalendar(edit.calendar) &&
    !(adding && live.size >= syncLimits.calendars)
  );
};

/**
 * What a calendar's row holds after its edit: the edit's value when taken,
 * else what was kept: for the "" calendar before anything of it was, a
 * calendar with nothing set; for one never kept, none.
 */
const calendarDataOf = (
  edit: CalendarValue,
  stored: CalendarRow | undefined,
  fits: boolean
): CalendarRow["data"] => {
  if (fits) {
    return edit.calendar === undefined ? null : encodeCalendar(edit.calendar);
  }
  if (stored === undefined && edit.id === OWN_CALENDAR) {
    return encodeCalendar(create(CalendarSchema));
  }
  return stored?.data ?? null;
};

/**
 * One of the user's calendars, taken as a pattern is, whole: made, set or
 * deleted (spec/sync-protocol.md, Calendars). A calendar deleted or passed
 * on is so for good: an edit of it is answered with it as kept, as is one
 * that does not fit, a deletion of the account's last calendar, or one
 * that only the server sets (where it went). A calendar newly kept past
 * syncLimits.calendars is refused, answered as deleted, as a pattern past
 * its cap is. Deleting one clears what it holds (clearCalendar).
 */
export const applyCalendar = (
  db: DrizzleSqliteDODatabase,
  edit: CalendarValue,
  nextCursor: () => number
): Change[] => {
  if (!(isCalendarId(edit.id) && hasDeviceClock(edit))) {
    return [];
  }
  const stored = db
    .select()
    .from(calendars)
    .where(eq(calendars.id, edit.id))
    .get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return [];
  }
  const live = keptCalendars(db);
  // One never made has nothing to delete or correct.
  if (
    edit.calendar === undefined &&
    stored === undefined &&
    !live.has(edit.id)
  ) {
    return [];
  }
  const fits = takesCalendar(edit, live, stored);
  const data = calendarDataOf(edit, stored, fits);
  const written = writtenClock(clock, fits);
  const row: CalendarRow = {
    ...clockColumns(written),
    cursor: nextCursor(),
    data,
    id: edit.id,
    movedToCalendar: stored?.movedToCalendar ?? null,
    movedToUser: stored?.movedToUser ?? null,
  };
  db.insert(calendars)
    .values(row)
    .onConflictDoUpdate({ set: row, target: calendars.id })
    .run();
  const changes = [calendarChange(row)];
  if (fits && edit.calendar === undefined) {
    changes.push(...clearCalendar(db, edit.id, written, nextCursor));
  }
  return changes;
};

/**
 * The order the user's calendars are shown in, taken as the coworkers'
 * order is; one that does not fit keeps the order stored.
 */
export const applyCalendarOrder = (
  db: DrizzleSqliteDODatabase,
  edit: CalendarOrder,
  nextCursor: () => number
): Change | undefined => {
  if (!hasDeviceClock(edit)) {
    return undefined;
  }
  const stored = db.select().from(calendarOrder).get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const fits = fitsCalendarOrder(edit.ids);
  const row: CalendarOrderRow = {
    ...clockColumns(writtenClock(clock, fits)),
    cursor: nextCursor(),
    id: 1,
    ids: fits ? JSON.stringify(edit.ids) : (stored?.ids ?? "[]"),
  };
  db.insert(calendarOrder)
    .values(row)
    .onConflictDoUpdate({ set: row, target: calendarOrder.id })
    .run();
  return calendarOrderChange(row);
};

/** Whether what a hidden calendar is named by could be one's. */
const fitsHidden = ({ calendars: hidden }: HiddenCalendars): boolean =>
  hidden.length <= syncLimits.hiddenCalendars &&
  hidden.every(
    ({ calendarId, ownerId }) =>
      isCalendarId(calendarId) && (ownerId === "" || isId(ownerId))
  ) &&
  new Set(hidden.map(({ calendarId, ownerId }) => `${ownerId} ${calendarId}`))
    .size === hidden.length;

/**
 * The calendars the user keeps off their home, taken as their order is.
 * Whose they are is not asked: one that is no one's hides nothing.
 */
export const applyHiddenCalendars = (
  db: DrizzleSqliteDODatabase,
  edit: HiddenCalendars,
  nextCursor: () => number
): Change | undefined => {
  if (!hasDeviceClock(edit)) {
    return undefined;
  }
  const stored = db.select().from(hiddenCalendars).get();
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const fits = fitsHidden(edit);
  const row: HiddenCalendarsRow = {
    ...clockColumns(writtenClock(clock, fits)),
    cursor: nextCursor(),
    data: fits
      ? encodeHidden(edit.calendars)
      : (stored?.data ?? encodeHidden([])),
    id: 1,
  };
  db.insert(hiddenCalendars)
    .values(row)
    .onConflictDoUpdate({ set: row, target: hiddenCalendars.id })
    .run();
  return hiddenCalendarsChange(row);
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
