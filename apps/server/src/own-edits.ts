import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { hasKey, isDate } from "./day-values";
import { DayField } from "./gen/pochical/v1/sync_pb";
import type {
  Change,
  DayEdit,
  EntryFinishedEdit,
  PatternEdit,
  RepeatOrdersEdit,
} from "./gen/pochical/v1/sync_pb";
import {
  applyDay,
  applyPattern,
  applyPatternOrder,
  applyRepeatOrders,
  heldCalendarsOf,
  orderFloorsOf,
} from "./user-do-edits";
import { entryFinished } from "./user-do-schema";
import { entryFinishedChange } from "./user-do-values";

// How the User DO takes each kind of edit of a calendar's days, patterns
// and orders, from its owner's devices and its editors alike
// (editor-edits.ts): read once for a frame, then asked for each edit, whose
// changes it gives. A day keeps who set it (`editedBy`): an editor, null
// for the owner.

export type NextCursor = () => number;

type Take<Edit> = (edit: Edit, nextCursor: NextCursor) => Change[];

const changesOf = (change: Change | undefined): Change[] =>
  change === undefined ? [] : [change];

/**
 * A day's field, taken when its clock is newer than the one stored. An
 * edit whose value does not fit its field is answered with the stored
 * value under a newer clock, so the device that made it is corrected; one
 * for no real day or field, or of a calendar the user does not hold
 * (heldCalendarsOf), changes nothing, as do patterns and orders of such a
 * calendar. A memo is of no calendar, so whichever it names, it is taken
 * (dayCalendarOf).
 */
export const takeDay = (
  db: DrizzleSqliteDODatabase,
  editedBy: string | null = null
): Take<DayEdit> => {
  const floorsOf = orderFloorsOf(db);
  const holds = heldCalendarsOf(db);
  return ({ value }, nextCursor) =>
    hasKey(value) && (value.field === DayField.NOTE || holds(value.calendarId))
      ? changesOf(applyDay(db, value, nextCursor, floorsOf, editedBy))
      : [];
};

/** A pattern, or their order, taken as a day is. */
export const takePattern = (db: DrizzleSqliteDODatabase): Take<PatternEdit> => {
  const holds = heldCalendarsOf(db);
  return ({ kind }, nextCursor) => {
    if (kind.value === undefined || !holds(kind.value.calendarId)) {
      return [];
    }
    return changesOf(
      kind.case === "pattern"
        ? applyPattern(db, kind.value, nextCursor)
        : applyPatternOrder(db, kind.value, nextCursor)
    );
  };
};

/** Repeating orders, each edit one whole timeline. */
export const takeOrders = (
  db: DrizzleSqliteDODatabase,
  editedBy: string | null = null
): Take<RepeatOrdersEdit> => {
  const holds = heldCalendarsOf(db);
  return (edit, nextCursor) =>
    edit.orders !== undefined && holds(edit.orders.calendarId)
      ? applyRepeatOrders(db, edit, nextCursor, editedBy)
      : [];
};

/**
 * A finish of entering (spec/chat.md, Shifts changed): kept at the next
 * cursor, after the day edits before it in the same outbox, and pushed to
 * the user's groups after them. One whose today is no day changes nothing.
 */
export const takeFinish =
  (db: DrizzleSqliteDODatabase): Take<EntryFinishedEdit> =>
  ({ finished }, nextCursor) => {
    if (finished === undefined || !isDate(finished.today)) {
      return [];
    }
    const row = { cursor: nextCursor(), id: 1, today: finished.today };
    return [
      entryFinishedChange(
        db
          .insert(entryFinished)
          .values(row)
          .onConflictDoUpdate({
            set: { cursor: row.cursor, today: row.today },
            target: entryFinished.id,
          })
          .returning()
          .get()
      ),
    ];
  };
