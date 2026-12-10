import { create, fromJsonString } from "@bufbuild/protobuf";
import { japanDay } from "@pochical/design/japan";
import { SHIFT_CHANGE_SETTLE_MINUTES } from "@pochical/design/limits";
import { shownShiftOn } from "@pochical/design/orders";
import type { DayOrder } from "@pochical/design/orders";
import { and, eq, gte, isNull, max, notInArray } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { calendarName, memberRows } from "./calendars";
import type { KeptShiftDay } from "./chat-content";
import {
  CalendarSchema,
  DayField,
  RepeatOrdersSchema,
} from "./gen/pochical/v1/sync_pb";
import type { Change } from "./gen/pochical/v1/sync_pb";
import { chatHead, chatLineChanges, GROUP_THREAD } from "./group-chat";
import {
  chatLines,
  memberCalendars,
  memberDays,
  memberPatterns,
  memberRepeatOrders,
  members,
  shiftChangeBefore,
  shiftChangeBeforeOrders,
  shiftChangeBeforePatterns,
} from "./group-do-schema";
import { isNewMemberDay, shownBy } from "./group-shifts";

// A member's shifts changed, said as their lines in 全体チャット
// (spec/chat.md, Shifts changed; spec/sync-protocol.md, Group
// projection): the group keeps each day's pattern as it was before the
// first push since the member's last such lines, worked out by their
// patterns and orders as they were then too, and once they finish
// entering, or SHIFT_CHANGE_SETTLE_MINUTES after their latest push when
// no finish comes, writes what differs from the days then. Each
// calendar they show the group with its changes told
// (GroupDO.takeMemberShifts) is kept and compared by itself, and has a
// line of its own.

const SETTLE_MS = SHIFT_CHANGE_SETTLE_MINUTES * 60_000;

/** One of a member's calendars. */
type Owned = { calendarId: string; userId: string };

/** The rows of a table that are of the member's calendar. */
const ofCalendar = (
  table:
    | typeof memberCalendars
    | typeof memberDays
    | typeof memberPatterns
    | typeof memberRepeatOrders
    | typeof shiftChangeBefore
    | typeof shiftChangeBeforeOrders
    | typeof shiftChangeBeforePatterns,
  { calendarId, userId }: Owned
) => and(eq(table.userId, userId), eq(table.calendarId, calendarId));

/** The member's own pattern of a day, as member_days keeps it. */
const ownPattern = (
  db: DrizzleSqliteDODatabase,
  owned: Owned,
  date: string
): string | undefined =>
  db
    .select({ value: memberDays.value })
    .from(memberDays)
    .where(
      and(
        ofCalendar(memberDays, owned),
        eq(memberDays.date, date),
        eq(memberDays.field, DayField.PATTERN)
      )
    )
    .get()?.value ?? undefined;

/** A member's pattern as the group keeps it now, its JSON; none for one gone. */
const patternNow = (
  db: DrizzleSqliteDODatabase,
  owned: Owned,
  id: string
): string | undefined =>
  db
    .select({ data: memberPatterns.data })
    .from(memberPatterns)
    .where(
      and(ofCalendar(memberPatterns, owned), eq(memberPatterns.patternId, id))
    )
    .get()?.data ?? undefined;

/** The member's repeating orders as the group keeps them now, their JSON. */
const ordersNow = (
  db: DrizzleSqliteDODatabase,
  owned: Owned
): string | undefined =>
  db
    .select({ data: memberRepeatOrders.data })
    .from(memberRepeatOrders)
    .where(ofCalendar(memberRepeatOrders, owned))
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
const shapesNow = (db: DrizzleSqliteDODatabase, owned: Owned): Shapes => ({
  orders: ordersFrom(ordersNow(db, owned)),
  pattern: (id) => patternNow(db, owned, id),
});

/**
 * The member's orders and patterns as they were when they began entering:
 * those kept as a push changed them, the rest as they are now.
 */
const shapesBefore = (db: DrizzleSqliteDODatabase, owned: Owned): Shapes => {
  const orders = db
    .select({ data: shiftChangeBeforeOrders.data })
    .from(shiftChangeBeforeOrders)
    .where(ofCalendar(shiftChangeBeforeOrders, owned))
    .get();
  return {
    orders: ordersFrom(
      orders === undefined ? ordersNow(db, owned) : orders.data
    ),
    pattern: (id) => {
      const kept = db
        .select({ data: shiftChangeBeforePatterns.data })
        .from(shiftChangeBeforePatterns)
        .where(
          and(
            ofCalendar(shiftChangeBeforePatterns, owned),
            eq(shiftChangeBeforePatterns.patternId, id)
          )
        )
        .get();
      return kept === undefined
        ? patternNow(db, owned, id)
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
  owned: Owned,
  { orders, pattern }: Shapes,
  date: string
): { id: string; data: string } | undefined => {
  const id = shownShiftOn(
    ownPattern(db, owned, date),
    orders,
    (shift) => pattern(shift) !== undefined,
    date
  );
  const data = id === undefined ? undefined : pattern(id);
  return id === undefined || data === undefined ? undefined : { data, id };
};

/**
 * What is kept of the member let go, but of the calendars `told`: as they
 * leave, as their lines are written, or as the group no longer says the
 * changes of the rest.
 */
export const forgetKept = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  told: string[] = []
): void => {
  for (const table of [
    shiftChangeBefore,
    shiftChangeBeforePatterns,
    shiftChangeBeforeOrders,
  ]) {
    db.delete(table)
      .where(and(eq(table.userId, userId), notInArray(table.calendarId, told)))
      .run();
  }
};

/**
 * Keeps what a member's pushed change is about to change as it was when
 * they began entering, unless kept already since their last lines: a
 * day's pattern as the day shows it, by its calendar's orders and patterns
 * as they were then, a pattern, or a calendar's orders. Notes the push's
 * time on it, the latest of theirs being when the alarm in place of a
 * finish counts from.
 */
export const keepBefore = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  kind: Change["kind"],
  now: Date
): void => {
  if (kind.case === "day" && kind.value.field === DayField.PATTERN) {
    // One the group already has, or has a newer one of (an editor's passed
    // on before the push it was in, or an older push after it), changes
    // nothing, nor whose the day is.
    if (!isNewMemberDay(db, userId, kind.value)) {
      return;
    }
    const { calendarId, date } = kind.value;
    const editedBy = kind.value.editedBy === "" ? null : kind.value.editedBy;
    const owned = { calendarId, userId };
    const pattern = shownPattern(db, owned, shapesBefore(db, owned), date);
    db.insert(shiftChangeBefore)
      .values({
        ...owned,
        date,
        editedBy,
        pattern: pattern?.id ?? null,
        patternData: pattern?.data ?? null,
        pushedAt: now,
      })
      .onConflictDoUpdate({
        set: { editedBy, pushedAt: now },
        target: [
          shiftChangeBefore.userId,
          shiftChangeBefore.calendarId,
          shiftChangeBefore.date,
        ],
      })
      .run();
  } else if (kind.case === "pattern") {
    const { calendarId, id: patternId } = kind.value;
    const owned = { calendarId, userId };
    db.insert(shiftChangeBeforePatterns)
      .values({
        ...owned,
        data: patternNow(db, owned, patternId) ?? null,
        patternId,
        pushedAt: now,
      })
      .onConflictDoUpdate({
        set: { pushedAt: now },
        target: [
          shiftChangeBeforePatterns.userId,
          shiftChangeBeforePatterns.calendarId,
          shiftChangeBeforePatterns.patternId,
        ],
      })
      .run();
  } else if (kind.case === "repeatOrders") {
    const owned = { calendarId: kind.value.calendarId, userId };
    db.insert(shiftChangeBeforeOrders)
      .values({ ...owned, data: ordersNow(db, owned) ?? null, pushedAt: now })
      .onConflictDoUpdate({
        set: { pushedAt: now },
        target: [
          shiftChangeBeforeOrders.userId,
          shiftChangeBeforeOrders.calendarId,
        ],
      })
      .run();
  }
};

/**
 * The calendars the member shows the group, in their order, each with the
 * name the group's tables say it by now; empty for their shifts, said as
 * the member.
 */
const shownNamed = (
  db: DrizzleSqliteDODatabase,
  userId: string
): { id: string; name: string }[] => {
  const shown = shownBy(db, userId).map(({ id }) => {
    const data = db
      .select({ data: memberCalendars.data })
      .from(memberCalendars)
      .where(ofCalendar(memberCalendars, { calendarId: id, userId }))
      .get()?.data;
    const calendar =
      data === null || data === undefined
        ? create(CalendarSchema)
        : fromJsonString(CalendarSchema, data);
    return { blanks: calendar.blanks, id, name: calendarName(calendar) };
  });
  const named = new Set(
    memberRows(shown).flatMap((row) => (row.named ? [row.id] : []))
  );
  return shown.map(({ id, name }) => ({ id, name: named.has(id) ? name : "" }));
};

/**
 * The days kept of a member's calendar that differ now, from their `today`
 * on, as a line keeps them, in date order, by whose line says them: the
 * member's own first, then each editor's who set them last. One who has
 * left, or is not in this group, has none here: those are the member's.
 */
const daysChanged = (
  db: DrizzleSqliteDODatabase,
  owned: Owned,
  today: string
): { authorId: string; days: KeptShiftDay[] }[] => {
  const now = shapesNow(db, owned);
  const here = new Set(
    db
      .select({ userId: members.userId })
      .from(members)
      .where(isNull(members.leftAt))
      .all()
      .map(({ userId }) => userId)
  );
  const by = new Map<string, KeptShiftDay[]>([[owned.userId, []]]);
  const rows = db
    .select()
    .from(shiftChangeBefore)
    .where(
      and(
        ofCalendar(shiftChangeBefore, owned),
        gte(shiftChangeBefore.date, today)
      )
    )
    .orderBy(shiftChangeBefore.date)
    .all();
  for (const { date, editedBy, pattern, patternData } of rows) {
    const after = shownPattern(db, owned, now, date);
    if (pattern !== (after?.id ?? null)) {
      const authorId =
        editedBy !== null && here.has(editedBy) ? editedBy : owned.userId;
      const days = by.get(authorId) ?? [];
      days.push({ after: after?.data ?? null, before: patternData, date });
      by.set(authorId, days);
    }
  }
  return [...by]
    .filter(([, days]) => days.length > 0)
    .map(([authorId, days]) => ({ authorId, days }));
};

/**
 * The member's kept days compared with the days now, from their `today`
 * on, written as lines of shifts changed, one for each calendar with any
 * that differ and each who changed them, in their order, each at the next cursor; what is kept
 * let go either way. The lines' changes.
 */
export const writeShiftsLines = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  today: string,
  nextCursor: () => number
): Change[] => {
  const said = shownNamed(db, userId).flatMap((calendar) =>
    daysChanged(db, { calendarId: calendar.id, userId }, today).map(
      (changed) => ({ ...changed, calendar })
    )
  );
  const rows = said.flatMap(({ authorId, calendar, days }) => {
    const cursor = nextCursor();
    return db
      .insert(chatLines)
      .values({
        authorId,
        content: {
          calendar,
          days,
          kind: "shifts",
          ...(authorId !== userId && { ownerId: userId }),
        },
        createdCursor: cursor,
        cursor,
        opId: `shifts-${cursor}`,
        sentAt: new Date(),
        seq: chatHead(db, GROUP_THREAD) + 1,
        threadId: GROUP_THREAD,
      })
      .returning()
      .all();
  });
  forgetKept(db, userId);
  return chatLineChanges(db, rows);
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
 * When the alarm is next to write a member's lines in place of a finish:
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
    .flatMap(({ pushedAt, userId }) =>
      writeShiftsLines(db, userId, japanDay(pushedAt), nextCursor)
    );
