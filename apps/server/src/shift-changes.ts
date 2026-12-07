import { fromJsonString } from "@bufbuild/protobuf";
import { SHIFT_CHANGE_SETTLE_MINUTES } from "@pochical/design/limits";
import { shownShiftOn } from "@pochical/design/orders";
import type { DayOrder } from "@pochical/design/orders";
import { and, eq, max } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import type { KeptShiftDay } from "./chat-content";
import { DayField, RepeatOrdersSchema } from "./gen/pochical/v1/sync_pb";
import type { Change } from "./gen/pochical/v1/sync_pb";
import { chatHead, chatLineChanges, GROUP_THREAD } from "./group-chat";
import {
  chatLines,
  memberDays,
  memberPatterns,
  memberRepeatOrders,
  shiftChangeBefore,
} from "./group-do-schema";

// A member's shifts changed, said as their line in 全体チャット
// (spec/chat.md, Shifts changed; spec/sync-protocol.md, Group
// projection): the group keeps each day's pattern as it was before the
// first push since the member's last such line, and once they finish
// entering, or SHIFT_CHANGE_SETTLE_MINUTES after their latest push when
// no finish comes, writes what differs from the days then.

const SETTLE_MS = SHIFT_CHANGE_SETTLE_MINUTES * 60_000;

/** A day of the app's own time zone, "YYYY-MM-DD", as its holidays are Japan's. */
const dayInJapan = new Intl.DateTimeFormat("en-CA", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "Asia/Tokyo",
  year: "numeric",
});

const ofMember = (userId: string) => eq(shiftChangeBefore.userId, userId);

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
        eq(memberDays.date, date),
        eq(memberDays.field, DayField.PATTERN)
      )
    )
    .get()?.value ?? undefined;

/** The member's repeating orders, as the group keeps them. */
export const ordersOf = (
  db: DrizzleSqliteDODatabase,
  userId: string
): DayOrder[] => {
  const data = db
    .select({ data: memberRepeatOrders.data })
    .from(memberRepeatOrders)
    .where(eq(memberRepeatOrders.userId, userId))
    .get()?.data;
  return data === undefined
    ? []
    : fromJsonString(RepeatOrdersSchema, data).orders;
};

/**
 * The pattern a member's day shows, its own else its orders', as a line
 * keeps it: its id and pochical.v1.Pattern's JSON as it is now; none for a
 * day with no shift, cleared or not entered with no order, or of a
 * pattern deleted.
 */
const shownPattern = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  orders: readonly DayOrder[],
  date: string
): { id: string; data: string } | undefined => {
  const dataOf = (id: string) =>
    db
      .select({ data: memberPatterns.data })
      .from(memberPatterns)
      .where(
        and(eq(memberPatterns.userId, userId), eq(memberPatterns.patternId, id))
      )
      .get()?.data ?? undefined;
  const id = shownShiftOn(
    ownPattern(db, userId, date),
    orders,
    (pattern) => dataOf(pattern) !== undefined,
    date
  );
  const data = id === undefined ? undefined : dataOf(id);
  return id === undefined || data === undefined ? undefined : { data, id };
};

/**
 * Keeps a day's pattern as it is before a member's push takes its pattern,
 * the pattern itself as it is then, unless kept already since their last
 * line, and notes the push's time on the day, the latest of their days'
 * being when the alarm in place of a finish counts from.
 */
export const keepBefore = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  orders: readonly DayOrder[],
  date: string,
  now: Date
): void => {
  const pattern = shownPattern(db, userId, orders, date);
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
};

/**
 * The member's kept days compared with the days now, from their `today`
 * on, written as their line of shifts changed at the next cursor when
 * any differs; the kept days let go either way. The line's change, or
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
    .where(ofMember(userId))
    .orderBy(shiftChangeBefore.date)
    .all();
  db.delete(shiftChangeBefore).where(ofMember(userId)).run();
  const orders = ordersOf(db, userId);
  const days: KeptShiftDay[] = kept.flatMap(
    ({ date, pattern, patternData }) => {
      if (date < today) {
        return [];
      }
      const after = shownPattern(db, userId, orders, date);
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

/** Each member with days kept, and when their latest push came. */
const keptBy = (db: DrizzleSqliteDODatabase) =>
  db
    .select({
      pushedAt: max(shiftChangeBefore.pushedAt),
      userId: shiftChangeBefore.userId,
    })
    .from(shiftChangeBefore)
    .groupBy(shiftChangeBefore.userId)
    .all()
    .flatMap(({ pushedAt, userId }) =>
      pushedAt === null ? [] : [{ pushedAt, userId }]
    );

/**
 * When the alarm is next to write a member's line in place of a finish:
 * SHIFT_CHANGE_SETTLE_MINUTES after the latest push of whoever's comes
 * first; none with no days kept.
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
        dayInJapan.format(pushedAt),
        nextCursor
      );
      return change === undefined ? [] : [change];
    });

/** The member's days kept, let go as they leave. */
export const forgetKept = (
  db: DrizzleSqliteDODatabase,
  userId: string
): void => {
  db.delete(shiftChangeBefore).where(ofMember(userId)).run();
};
