import { fromJsonString } from "@bufbuild/protobuf";
import { japanDay } from "@pochical/design/japan";
import { SHIFT_CHANGE_SETTLE_MINUTES } from "@pochical/design/limits";
import { shownShiftOn } from "@pochical/design/orders";
import type { DayOrder } from "@pochical/design/orders";
import { and, eq, max } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { calendarOf, OWN_CALENDAR } from "./calendars";
import type { KeptShiftDay } from "./chat-content";
import { DayField, RepeatOrdersSchema } from "./gen/pochical/v1/sync_pb";
import type { Change } from "./gen/pochical/v1/sync_pb";
import { chatHead, chatLineChanges, GROUP_THREAD } from "./group-chat";
import {
  chatLines,
  memberCalendars,
  memberDays,
  memberPatterns,
  memberRepeatOrders,
  shiftChangeBefore,
  shiftChangeBeforeOrders,
  shiftChangeBeforePatterns,
} from "./group-do-schema";

// A member's shifts changed, said as their line in 全体チャット
// (spec/chat.md, Shifts changed; spec/sync-protocol.md, Group
// projection): the group keeps each day's pattern as it was before the
// first push since the member's last such line, worked out by their
// patterns and orders as they were then too, and once they finish
// entering, or SHIFT_CHANGE_SETTLE_MINUTES after their latest push when
// no finish comes, writes what differs from the days then. Only the
// member's own calendar says so: its days, patterns and orders alone are
// read.

const SETTLE_MS = SHIFT_CHANGE_SETTLE_MINUTES * 60_000;

/** The member's own pattern of a day, as member_days keeps it. */
const ownPattern = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  date: string
): string | undefined =>
  db
    .select({ value: memberDays.value })
    .from(memberDays)
    .where(
      and(
        eq(memberDays.userId, userId),
        eq(memberDays.calendarId, OWN_CALENDAR),
        eq(memberDays.date, date),
        eq(memberDays.field, DayField.PATTERN)
      )
    )
    .get()?.value ?? undefined;

/** A member's pattern as the group keeps it now, its JSON; none for one gone. */
const patternNow = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  id: string
): string | undefined =>
  db
    .select({ data: memberPatterns.data })
    .from(memberPatterns)
    .where(
      and(
        eq(memberPatterns.userId, userId),
        eq(memberPatterns.calendarId, OWN_CALENDAR),
        eq(memberPatterns.patternId, id)
      )
    )
    .get()?.data ?? undefined;

/** The member's repeating orders as the group keeps them now, their JSON. */
const ordersNow = (
  db: DrizzleSqliteDODatabase,
  userId: string
): string | undefined =>
  db
    .select({ data: memberRepeatOrders.data })
    .from(memberRepeatOrders)
    .where(
      and(
        eq(memberRepeatOrders.userId, userId),
        eq(memberRepeatOrders.calendarId, OWN_CALENDAR)
      )
    )
    .get()?.data;

/** What a member's days are worked out by: their orders and patterns. */
type Shapes = {
  orders: readonly DayOrder[];
  /** A pattern's JSON; none for one not there. */
  pattern: (id: string) => string | undefined;
};

const ordersFrom = (data: string | null | undefined): DayOrder[] =>
  data === null || data === undefined
    ? []
    : fromJsonString(RepeatOrdersSchema, data).orders;

/** The member's orders and patterns as they are now. */
const shapesNow = (db: DrizzleSqliteDODatabase, userId: string): Shapes => ({
  orders: ordersFrom(ordersNow(db, userId)),
  pattern: (id) => patternNow(db, userId, id),
});

/**
 * The member's orders and patterns as they were when they began entering:
 * those kept as a push changed them, the rest as they are now.
 */
const shapesBefore = (db: DrizzleSqliteDODatabase, userId: string): Shapes => {
  const orders = db
    .select({ data: shiftChangeBeforeOrders.data })
    .from(shiftChangeBeforeOrders)
    .where(eq(shiftChangeBeforeOrders.userId, userId))
    .get();
  return {
    orders: ordersFrom(
      orders === undefined ? ordersNow(db, userId) : orders.data
    ),
    pattern: (id) => {
      const kept = db
        .select({ data: shiftChangeBeforePatterns.data })
        .from(shiftChangeBeforePatterns)
        .where(
          and(
            eq(shiftChangeBeforePatterns.userId, userId),
            eq(shiftChangeBeforePatterns.patternId, id)
          )
        )
        .get();
      return kept === undefined
        ? patternNow(db, userId, id)
        : (kept.data ?? undefined);
    },
  };
};

/**
 * The pattern a member's day shows by `shapes`, its own else its orders',
 * as a line keeps it: its id and pochical.v1.Pattern's JSON; none for a
 * day with no shift, cleared or not entered with no order, or of a
 * pattern deleted.
 */
const shownPattern = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  { orders, pattern }: Shapes,
  date: string
): { id: string; data: string } | undefined => {
  const id = shownShiftOn(
    ownPattern(db, userId, date),
    orders,
    (shift) => pattern(shift) !== undefined,
    date
  );
  const data = id === undefined ? undefined : pattern(id);
  return id === undefined || data === undefined ? undefined : { data, id };
};

/** What is kept of the member, let go. */
const letGo = (db: DrizzleSqliteDODatabase, userId: string): void => {
  db.delete(shiftChangeBefore)
    .where(eq(shiftChangeBefore.userId, userId))
    .run();
  db.delete(shiftChangeBeforePatterns)
    .where(eq(shiftChangeBeforePatterns.userId, userId))
    .run();
  db.delete(shiftChangeBeforeOrders)
    .where(eq(shiftChangeBeforeOrders.userId, userId))
    .run();
};

/** Whether the member deleted their own calendar, as the group holds it. */
const ownCalendarGone = (
  db: DrizzleSqliteDODatabase,
  userId: string
): boolean => {
  const row = db
    .select({ data: memberCalendars.data })
    .from(memberCalendars)
    .where(
      and(
        eq(memberCalendars.userId, userId),
        eq(memberCalendars.calendarId, OWN_CALENDAR)
      )
    )
    .get();
  return row !== undefined && row.data === null;
};

/**
 * Keeps what a member's pushed change is about to change as it was when
 * they began entering, unless kept already since their last line: a
 * day's pattern as the day shows it, by their orders and patterns as they
 * were then, a pattern, or their orders. Notes the push's time on it, the
 * latest of theirs being when the alarm in place of a finish counts from.
 * Only the own calendar's are kept, as only it says shifts changed. A
 * calendar deleted is no change of shifts: its deletion lets go of what
 * was kept, and the clears that follow it keep nothing, so no line says
 * its days went (spec/chat.md, Shifts changed).
 */
export const keepBefore = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  kind: Change["kind"],
  now: Date
): void => {
  if (kind.case === "calendar") {
    if (kind.value.id === OWN_CALENDAR && kind.value.calendar === undefined) {
      letGo(db, userId);
    }
    return;
  }
  if (calendarOf(kind) !== OWN_CALENDAR || ownCalendarGone(db, userId)) {
    return;
  }
  if (kind.case === "day" && kind.value.field === DayField.PATTERN) {
    const { date } = kind.value;
    const pattern = shownPattern(db, userId, shapesBefore(db, userId), date);
    db.insert(shiftChangeBefore)
      .values({
        date,
        pattern: pattern?.id ?? null,
        patternData: pattern?.data ?? null,
        pushedAt: now,
        userId,
      })
      .onConflictDoUpdate({
        set: { pushedAt: now },
        target: [shiftChangeBefore.userId, shiftChangeBefore.date],
      })
      .run();
  } else if (kind.case === "pattern") {
    const patternId = kind.value.id;
    db.insert(shiftChangeBeforePatterns)
      .values({
        data: patternNow(db, userId, patternId) ?? null,
        patternId,
        pushedAt: now,
        userId,
      })
      .onConflictDoUpdate({
        set: { pushedAt: now },
        target: [
          shiftChangeBeforePatterns.userId,
          shiftChangeBeforePatterns.patternId,
        ],
      })
      .run();
  } else if (kind.case === "repeatOrders") {
    db.insert(shiftChangeBeforeOrders)
      .values({ data: ordersNow(db, userId) ?? null, pushedAt: now, userId })
      .onConflictDoUpdate({
        set: { pushedAt: now },
        target: shiftChangeBeforeOrders.userId,
      })
      .run();
  }
};


/**
 * The member's kept days compared with the days now, from their `today`
 * on, written as their line of shifts changed at the next cursor when
 * any differs; what is kept let go either way. The line's change, or
 * none.
 */
export const writeShiftsLine = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  today: string,
  nextCursor: () => number
): Change | undefined => {
  const kept = db
    .select()
    .from(shiftChangeBefore)
    .where(eq(shiftChangeBefore.userId, userId))
    .orderBy(shiftChangeBefore.date)
    .all();
  letGo(db, userId);
  const now = shapesNow(db, userId);
  const days: KeptShiftDay[] = kept.flatMap(
    ({ date, pattern, patternData }) => {
      if (date < today) {
        return [];
      }
      const after = shownPattern(db, userId, now, date);
      return pattern === (after?.id ?? null)
        ? []
        : [{ after: after?.data ?? null, before: patternData, date }];
    }
  );
  if (days.length === 0) {
    return undefined;
  }
  const cursor = nextCursor();
  const row = db
    .insert(chatLines)
    .values({
      authorId: userId,
      content: { days, kind: "shifts" },
      createdCursor: cursor,
      cursor,
      opId: `shifts-${cursor}`,
      sentAt: new Date(),
      seq: chatHead(db, GROUP_THREAD) + 1,
      threadId: GROUP_THREAD,
    })
    .returning()
    .get();
  return chatLineChanges(db, [row])[0];
};

/** Each member with anything kept, and when their latest push came. */
const keptBy = (
  db: DrizzleSqliteDODatabase
): { pushedAt: Date; userId: string }[] => {
  const latest = new Map<string, Date>();
  for (const table of [
    shiftChangeBefore,
    shiftChangeBeforePatterns,
    shiftChangeBeforeOrders,
  ]) {
    const rows = db
      .select({ pushedAt: max(table.pushedAt), userId: table.userId })
      .from(table)
      .groupBy(table.userId)
      .all();
    for (const { pushedAt, userId } of rows) {
      const before = latest.get(userId);
      if (pushedAt !== null && (before === undefined || pushedAt > before)) {
        latest.set(userId, pushedAt);
      }
    }
  }
  return [...latest].map(([userId, pushedAt]) => ({ pushedAt, userId }));
};

/**
 * When the alarm is next to write a member's line in place of a finish:
 * SHIFT_CHANGE_SETTLE_MINUTES after the latest push of whoever's comes
 * first; none with nothing kept.
 */
export const shiftsDue = (db: DrizzleSqliteDODatabase): number | undefined => {
  const dues = keptBy(db).map(({ pushedAt }) => pushedAt.getTime() + SETTLE_MS);
  return dues.length === 0 ? undefined : Math.min(...dues);
};

/**
 * The lines of the members whose latest push is SHIFT_CHANGE_SETTLE_MINUTES
 * old with no finish, each written as a finish would, their today being
 * that push's day in Japan, each at a cursor of its own.
 */
export const writeSettledLines = (
  db: DrizzleSqliteDODatabase,
  now: number,
  nextCursor: () => number
): Change[] =>
  keptBy(db)
    .filter(({ pushedAt }) => pushedAt.getTime() + SETTLE_MS <= now)
    .flatMap(({ pushedAt, userId }) => {
      const change = writeShiftsLine(
        db,
        userId,
        japanDay(pushedAt),
        nextCursor
      );
      return change === undefined ? [] : [change];
    });

/** What is kept of the member, let go as they leave. */
export const forgetKept = letGo;
