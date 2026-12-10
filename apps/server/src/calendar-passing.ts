import { create, fromJsonString, toJsonString } from "@bufbuild/protobuf";
import { syncLimits } from "@pochical/design/limits";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { clockOver, shareIn, showPassed } from "./calendar-shares";
import { SHARED_DAY_FIELDS } from "./day-values";
import {
  CalendarEditorsSchema,
  CalendarSchema,
  CalendarShareSchema,
} from "./gen/pochical/v1/sync_pb";
import type { CalendarShare, Change } from "./gen/pochical/v1/sync_pb";
import { clearCalendar, keptCalendars } from "./user-do-edits";
import {
  calendarPasses,
  calendars,
  dayFields,
  patternOrder,
  patterns,
  repeatOrders,
} from "./user-do-schema";
import {
  calendarChange,
  clockColumns,
  clockOfRow,
  encodeCalendar,
} from "./user-do-values";
import type {
  CalendarRow,
  DayRow,
  OrderRow,
  PatternRow,
  RepeatOrdersRow,
} from "./user-do-values";

// A calendar passed on from one person's User DO to another's
// (spec/sync-protocol.md, Passing a calendar on): noted gone from the old
// owner in one transaction, told to the new one until they have it, and
// only then cleared here, so it is never lost nor kept twice.

/** Why a calendar cannot change its owner, as GroupService answers it. */
export type PassRefusal = "denied" | "full" | "gone" | "last";

/**
 * The calendar's id as its new owner's, and whether it was passed on just
 * now rather than before; or why it stays as it was.
 */
export type PassResult =
  | { calendarId: string; isNew: boolean }
  | { refused: PassRefusal };

type Held<Row> = Omit<Row, "calendarId" | "cursor">;

/** A calendar as its old owner's DO tells it to the new one's. */
export type PassedCalendar = {
  data: string;
  days: Held<DayRow>[];
  from: string;
  // Its id as the new owner's.
  id: string;
  orders: Held<RepeatOrdersRow>[];
  patternOrder: Held<OrderRow>[];
  patterns: Held<PatternRow>[];
  shares: { groupId: string; share: string }[];
};

/** When each of some people joined a group; none for one not in it. */
export type Joinings = Record<string, number>;

const calendarRow = (
  db: DrizzleSqliteDODatabase,
  calendarId: string
): CalendarRow | undefined =>
  db.select().from(calendars).where(eq(calendars.id, calendarId)).get();

/** The calendar's id as `to`'s, once it was passed on to them. */
export const passedIdOf = (
  db: DrizzleSqliteDODatabase,
  calendarId: string,
  to: string
): string | undefined => {
  const stored = calendarRow(db, calendarId);
  return stored?.movedToUser === to
    ? (stored.movedToCalendar ?? undefined)
    : undefined;
};

/**
 * Why one of the user's calendars cannot be passed on in a group: it is
 * not theirs or not shown there, or the only one they have.
 */
export const passRefusal = (
  db: DrizzleSqliteDODatabase,
  groupId: string,
  calendarId: string
): "gone" | "last" | undefined => {
  const kept = keptCalendars(db);
  if (!kept.has(calendarId) || shareIn(db, groupId, calendarId) === undefined) {
    return "gone";
  }
  return kept.size > 1 ? undefined : "last";
};

/** Whether the user has room for one calendar more. */
export const hasCalendarRoom = (db: DrizzleSqliteDODatabase): boolean =>
  keptCalendars(db).size < syncLimits.calendars;

/**
 * A share as it is under the new owner: its editors as they were, the old
 * owner among them as one more and the new one, its owner, no longer.
 */
const passedShare = (
  { editors, notifyChanges }: CalendarShare,
  from: string,
  to: string,
  joinings: Joinings
): CalendarShare => {
  const joinedAt = joinings[from];
  return create(CalendarShareSchema, {
    editors:
      editors?.everyone === true
        ? editors
        : create(CalendarEditorsSchema, {
            people: [
              ...(editors?.people ?? []).filter(({ userId }) => userId !== to),
              ...(joinedAt === undefined
                ? []
                : [{ joinedAtMs: BigInt(joinedAt), userId: from }]),
            ],
          }),
    notifyChanges,
  });
};

/**
 * The calendar noted as `to`'s, under an id new to them, in the caller's
 * transaction: no longer the user's from here on, nothing of it taken any
 * more, and its days, patterns and orders waiting in their tables for the
 * new owner's DO (calendar_passes). It stays shown to each group both are
 * in, by `joinings`; リマインド and 端末カレンダーに追加 are each owner's own,
 * and go back to unset.
 */
export const notePassed = (
  db: DrizzleSqliteDODatabase,
  calendarId: string,
  {
    from,
    joinings,
    to,
  }: {
    from: string;
    joinings: ReadonlyMap<string, Joinings>;
    to: string;
  },
  cursor: number
): Change => {
  const stored = calendarRow(db, calendarId);
  const calendar =
    stored?.data === null || stored?.data === undefined
      ? create(CalendarSchema)
      : fromJsonString(CalendarSchema, stored.data);
  const shares = [...joinings].flatMap(([groupId, joined]) => {
    const share = shareIn(db, groupId, calendarId);
    return share === undefined || joined[to] === undefined
      ? []
      : [
          {
            groupId,
            share: toJsonString(
              CalendarShareSchema,
              passedShare(share, from, to, joined)
            ),
          },
        ];
  });
  db.insert(calendarPasses)
    .values({
      calendarId,
      data: encodeCalendar(
        create(CalendarSchema, {
          ...calendar,
          addToDeviceCalendar: undefined,
          remind: undefined,
        })
      ),
      shares,
    })
    .run();
  const row: CalendarRow = {
    ...clockColumns(clockOver(stored)),
    cursor,
    data: null,
    id: calendarId,
    movedToCalendar: crypto.randomUUID(),
    movedToUser: to,
  };
  db.insert(calendars)
    .values(row)
    .onConflictDoUpdate({ set: row, target: calendars.id })
    .run();
  return calendarChange(row);
};

/**
 * The calendars whose new owner's DO has not said it has them, each whole
 * as it is told. A day's people are the old owner's own list's, and a memo
 * is of no calendar: neither goes.
 */
export const untoldPasses = (
  db: DrizzleSqliteDODatabase,
  from: string
): { calendarId: string; passed: PassedCalendar; to: string }[] =>
  db
    .select()
    .from(calendarPasses)
    .all()
    .flatMap(({ calendarId, data, shares }) => {
      const stored = calendarRow(db, calendarId);
      if (
        typeof stored?.movedToUser !== "string" ||
        stored.movedToCalendar === null
      ) {
        return [];
      }
      const passed: PassedCalendar = {
        data,
        days: db
          .select()
          .from(dayFields)
          .where(
            and(
              eq(dayFields.calendarId, calendarId),
              inArray(dayFields.field, [...SHARED_DAY_FIELDS]),
              isNotNull(dayFields.value)
            )
          )
          .all(),
        from,
        id: stored.movedToCalendar,
        orders: db
          .select()
          .from(repeatOrders)
          .where(eq(repeatOrders.calendarId, calendarId))
          .all(),
        patternOrder: db
          .select()
          .from(patternOrder)
          .where(eq(patternOrder.calendarId, calendarId))
          .all(),
        patterns: db
          .select()
          .from(patterns)
          .where(
            and(eq(patterns.calendarId, calendarId), isNotNull(patterns.data))
          )
          .all(),
        shares,
      };
      return [{ calendarId, passed, to: stored.movedToUser }];
    });

/** What is left of a calendar passed on cleared, its new owner having it. */
export const clearPassed = (
  db: DrizzleSqliteDODatabase,
  calendarId: string,
  nextCursor: () => number
): Change[] => {
  const stored = calendarRow(db, calendarId);
  const told = db
    .delete(calendarPasses)
    .where(eq(calendarPasses.calendarId, calendarId))
    .returning()
    .get();
  return stored === undefined || told === undefined
    ? []
    : clearCalendar(db, calendarId, clockOfRow(stored), nextCursor);
};

/**
 * A calendar passed on to the user, kept as theirs with every value at the
 * clock it had, and shown to the groups it stays shown to that they are in
 * (`isMember`). Told again, it changes nothing: false.
 */
export const keepPassed = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  passed: PassedCalendar,
  nextCursor: () => number,
  isMember: (groupId: string) => boolean
): boolean => {
  const calendarId = passed.id;
  if (calendarRow(db, calendarId) !== undefined) {
    return false;
  }
  const own = () => ({ calendarId, cursor: nextCursor() });
  db.insert(calendars)
    .values({
      ...clockColumns(clockOver(undefined)),
      cursor: nextCursor(),
      data: passed.data,
      id: calendarId,
    })
    .run();
  for (const day of passed.days) {
    // Who set it, now that its owner is another.
    const setBy = day.editedBy ?? passed.from;
    db.insert(dayFields)
      .values({ ...day, ...own(), editedBy: setBy === userId ? null : setBy })
      .run();
  }
  for (const pattern of passed.patterns) {
    db.insert(patterns)
      .values({ ...pattern, ...own() })
      .run();
  }
  for (const order of passed.patternOrder) {
    db.insert(patternOrder)
      .values({ ...order, ...own() })
      .run();
  }
  for (const orders of passed.orders) {
    db.insert(repeatOrders)
      .values({ ...orders, ...own() })
      .run();
  }
  for (const { groupId, share } of passed.shares) {
    if (isMember(groupId)) {
      showPassed(
        db,
        groupId,
        create(CalendarShareSchema, {
          ...fromJsonString(CalendarShareSchema, share),
          calendarId,
        }),
        nextCursor
      );
    }
  }
  return true;
};
