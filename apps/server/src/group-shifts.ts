import { create, fromJsonString, toJsonString } from "@bufbuild/protobuf";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { OWN_CALENDAR } from "./calendars";
import { SHARED_DAY_FIELDS } from "./day-values";
import {
  CalendarSchema,
  CalendarValueSchema,
  ChangeSchema,
  DayValueSchema,
  PatternOrderSchema,
  PatternSchema,
  PatternValueSchema,
} from "./gen/pochical/v1/sync_pb";
import type {
  Calendar,
  CalendarValue,
  Change,
  DayValue,
  PatternOrder,
  PatternValue,
  RepeatOrders,
} from "./gen/pochical/v1/sync_pb";
import {
  memberCalendars,
  memberDays,
  memberPatternOrders,
  memberPatterns,
  memberRepeatOrders,
  members,
} from "./group-do-schema";
import type { ShownCalendar } from "./group-do-schema";
import { compareClocks } from "./hlc";
import {
  clockColumns,
  clockOfHlc,
  clockOfRow,
  encodeOrders,
  hlcOf,
  isNewer,
  ordersOfRow,
  parseIds,
} from "./user-do-values";

// A Group DO's copy of its members' shared calendars, days, patterns and
// repeating orders (spec/sync-protocol.md, Group projection), each within the
// member's calendar it names: each value last-writer-wins by its HLC, so a
// push that arrives twice, or late, changes nothing.

type DayRow = typeof memberDays.$inferSelect;
type PatternRow = typeof memberPatterns.$inferSelect;
type OrdersRow = typeof memberRepeatOrders.$inferSelect;
type PatternOrderRow = typeof memberPatternOrders.$inferSelect;
type CalendarRow = typeof memberCalendars.$inferSelect;

export const memberDayChange = (row: DayRow): Change =>
  create(ChangeSchema, {
    cursor: BigInt(row.cursor),
    kind: {
      case: "memberDay",
      value: {
        day: create(DayValueSchema, {
          calendarId: row.calendarId,
          date: row.date,
          field: row.field,
          hlc: hlcOf(row),
          value: row.value ?? undefined,
        }),
        userId: row.userId,
      },
    },
  });

export const memberPatternChange = (row: PatternRow): Change =>
  create(ChangeSchema, {
    cursor: BigInt(row.cursor),
    kind: {
      case: "memberPattern",
      value: {
        pattern: create(PatternValueSchema, {
          calendarId: row.calendarId,
          hlc: hlcOf(row),
          id: row.patternId,
          pattern:
            row.data === null
              ? undefined
              : fromJsonString(PatternSchema, row.data),
        }),
        userId: row.userId,
      },
    },
  });

const writeDay = (db: DrizzleSqliteDODatabase, row: DayRow): Change => {
  db.insert(memberDays)
    .values(row)
    .onConflictDoUpdate({
      set: row,
      target: [
        memberDays.userId,
        memberDays.calendarId,
        memberDays.date,
        memberDays.field,
      ],
    })
    .run();
  return memberDayChange(row);
};

/** Whether a pushed day's field is newer than what the group has of it. */
export const isNewMemberDay = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  { calendarId, date, field, hlc }: DayValue
): boolean =>
  isNewer(
    clockOfHlc(hlc),
    db
      .select()
      .from(memberDays)
      .where(
        and(
          eq(memberDays.userId, userId),
          eq(memberDays.calendarId, calendarId),
          eq(memberDays.date, date),
          eq(memberDays.field, field)
        )
      )
      .get()
  );

/**
 * A member's day value, written at the next cursor when it is newer. A field
 * groups do not see is dropped, whatever pushed it.
 */
export const takeMemberDay = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  day: DayValue,
  nextCursor: () => number
): Change | undefined => {
  if (!(
    SHARED_DAY_FIELDS.includes(day.field) && isNewMemberDay(db, userId, day)
  )) {
    return undefined;
  }
  const row: DayRow = {
    ...clockColumns(clockOfHlc(day.hlc)),
    calendarId: day.calendarId,
    cursor: nextCursor(),
    date: day.date,
    field: day.field,
    userId,
    value: day.value ?? null,
  };
  return writeDay(db, row);
};

const writePattern = (db: DrizzleSqliteDODatabase, row: PatternRow): Change => {
  db.insert(memberPatterns)
    .values(row)
    .onConflictDoUpdate({
      set: row,
      target: [
        memberPatterns.userId,
        memberPatterns.calendarId,
        memberPatterns.patternId,
      ],
    })
    .run();
  return memberPatternChange(row);
};

/** A member's pattern, written at the next cursor when it is newer. */
export const takeMemberPattern = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  value: PatternValue,
  nextCursor: () => number
): Change | undefined => {
  const { calendarId } = value;
  const stored = db
    .select()
    .from(memberPatterns)
    .where(
      and(
        eq(memberPatterns.userId, userId),
        eq(memberPatterns.calendarId, calendarId),
        eq(memberPatterns.patternId, value.id)
      )
    )
    .get();
  const clock = clockOfHlc(value.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const row: PatternRow = {
    ...clockColumns(clock),
    calendarId,
    cursor: nextCursor(),
    data:
      value.pattern === undefined
        ? null
        : toJsonString(PatternSchema, value.pattern),
    patternId: value.id,
    userId,
  };
  return writePattern(db, row);
};

export const memberRepeatOrdersChange = (row: OrdersRow): Change =>
  create(ChangeSchema, {
    cursor: BigInt(row.cursor),
    kind: {
      case: "memberRepeatOrders",
      value: { orders: ordersOfRow(row), userId: row.userId },
    },
  });

const writeOrders = (db: DrizzleSqliteDODatabase, row: OrdersRow): Change => {
  db.insert(memberRepeatOrders)
    .values(row)
    .onConflictDoUpdate({
      set: row,
      target: [memberRepeatOrders.userId, memberRepeatOrders.calendarId],
    })
    .run();
  return memberRepeatOrdersChange(row);
};

/** A member's repeating orders, at the next cursor when they are newer. */
export const takeMemberRepeatOrders = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  orders: RepeatOrders,
  nextCursor: () => number
): Change | undefined => {
  const { calendarId } = orders;
  const stored = db
    .select()
    .from(memberRepeatOrders)
    .where(
      and(
        eq(memberRepeatOrders.userId, userId),
        eq(memberRepeatOrders.calendarId, calendarId)
      )
    )
    .get();
  const clock = clockOfHlc(orders.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const row: OrdersRow = {
    ...clockColumns(clock),
    calendarId,
    cursor: nextCursor(),
    data: encodeOrders(orders.orders),
    userId,
  };
  return writeOrders(db, row);
};

export const memberPatternOrderChange = (row: PatternOrderRow): Change =>
  create(ChangeSchema, {
    cursor: BigInt(row.cursor),
    kind: {
      case: "memberPatternOrder",
      value: {
        order: create(PatternOrderSchema, {
          calendarId: row.calendarId,
          hlc: hlcOf(row),
          ids: parseIds(row.ids),
        }),
        userId: row.userId,
      },
    },
  });

const writePatternOrder = (
  db: DrizzleSqliteDODatabase,
  row: PatternOrderRow
): Change => {
  db.insert(memberPatternOrders)
    .values(row)
    .onConflictDoUpdate({
      set: row,
      target: [memberPatternOrders.userId, memberPatternOrders.calendarId],
    })
    .run();
  return memberPatternOrderChange(row);
};

/** The order of a member's patterns, at the next cursor when newer. */
export const takeMemberPatternOrder = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  order: PatternOrder,
  nextCursor: () => number
): Change | undefined => {
  const { calendarId } = order;
  const stored = db
    .select()
    .from(memberPatternOrders)
    .where(
      and(
        eq(memberPatternOrders.userId, userId),
        eq(memberPatternOrders.calendarId, calendarId)
      )
    )
    .get();
  const clock = clockOfHlc(order.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  return writePatternOrder(db, {
    ...clockColumns(clock),
    calendarId,
    cursor: nextCursor(),
    ids: JSON.stringify(order.ids),
    userId,
  });
};

export const memberCalendarChange = (row: CalendarRow): Change =>
  create(ChangeSchema, {
    cursor: BigInt(row.cursor),
    kind: {
      case: "memberCalendar",
      value: {
        calendar: create(CalendarValueSchema, {
          calendar:
            row.data === null
              ? undefined
              : fromJsonString(CalendarSchema, row.data),
          hlc: hlcOf(row),
          id: row.calendarId,
          movedToCalendar: row.movedToCalendar ?? "",
          movedToUser: row.movedToUser ?? "",
        }),
        userId: row.userId,
      },
    },
  });

const writeCalendar = (
  db: DrizzleSqliteDODatabase,
  row: CalendarRow
): Change => {
  db.insert(memberCalendars)
    .values(row)
    .onConflictDoUpdate({
      set: row,
      target: [memberCalendars.userId, memberCalendars.calendarId],
    })
    .run();
  return memberCalendarChange(row);
};

/**
 * A member's calendar, its value alone (its name, what its blank days
 * mean and its シフトの期間), at the next cursor when it is newer, or the
 * same with more of it said than the group was sent before.
 */
export const takeMemberCalendar = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  value: CalendarValue,
  nextCursor: () => number
): Change | undefined => {
  const stored = db
    .select()
    .from(memberCalendars)
    .where(
      and(
        eq(memberCalendars.userId, userId),
        eq(memberCalendars.calendarId, value.id)
      )
    )
    .get();
  const clock = clockOfHlc(value.hlc);
  const data =
    value.calendar === undefined
      ? null
      : toJsonString(CalendarSchema, value.calendar);
  // One passed on is the member's no more, whatever push comes late.
  if (stored !== undefined && stored.movedToUser !== null) {
    return undefined;
  }
  const same =
    stored !== undefined && compareClocks(clock, clockOfRow(stored)) === 0;
  if (!(isNewer(clock, stored) || (same && stored.data !== data))) {
    return undefined;
  }
  const row: CalendarRow = {
    ...clockColumns(clock),
    calendarId: value.id,
    cursor: nextCursor(),
    data,
    movedToCalendar: null,
    movedToUser: null,
    userId,
  };
  return writeCalendar(db, row);
};

/** A member's calendar as the group holds it, one with nothing set for none. */
export const memberCalendarOf = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  calendarId: string
): Calendar => {
  const data = db
    .select({ data: memberCalendars.data })
    .from(memberCalendars)
    .where(
      and(
        eq(memberCalendars.userId, userId),
        eq(memberCalendars.calendarId, calendarId)
      )
    )
    .get()?.data;
  return data === null || data === undefined
    ? create(CalendarSchema)
    : fromJsonString(CalendarSchema, data);
};

/** The calendars a member shows the group, as last pushed. */
export const shownBy = (
  db: DrizzleSqliteDODatabase,
  userId: string
): ShownCalendar[] =>
  db
    .select({ shown: members.shownCalendars })
    .from(members)
    .where(eq(members.userId, userId))
    .get()?.shown ?? [{ id: OWN_CALENDAR, notify: true }];

/**
 * The clock of a value the group holds nothing for, below every clock a
 * value has: whatever comes for it is newer.
 */
const NO_CLOCK = clockColumns({ counter: 0, device: "", ms: 0 });

/**
 * A member's calendar the group is shown no more: each value the group
 * holds of it cleared at a cursor of its own, so every device drops it as
 * any value cleared, one that catches up later and one of protocol 2 too,
 * and left with no clock, as one never pushed. So when the calendar is
 * shown again, and comes whole, each value is taken as new, whatever its
 * clock.
 */
export const hideMemberCalendar = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  calendarId: string,
  nextCursor: () => number
): Change[] => {
  const days = db
    .select()
    .from(memberDays)
    .where(
      and(
        eq(memberDays.userId, userId),
        eq(memberDays.calendarId, calendarId),
        isNotNull(memberDays.value)
      )
    )
    .orderBy(asc(memberDays.date), asc(memberDays.field))
    .all();
  const patterns = db
    .select()
    .from(memberPatterns)
    .where(
      and(
        eq(memberPatterns.userId, userId),
        eq(memberPatterns.calendarId, calendarId),
        isNotNull(memberPatterns.data)
      )
    )
    .orderBy(asc(memberPatterns.patternId))
    .all();
  const orders = db
    .select()
    .from(memberRepeatOrders)
    .where(
      and(
        eq(memberRepeatOrders.userId, userId),
        eq(memberRepeatOrders.calendarId, calendarId)
      )
    )
    .all();
  const patternOrders = db
    .select()
    .from(memberPatternOrders)
    .where(
      and(
        eq(memberPatternOrders.userId, userId),
        eq(memberPatternOrders.calendarId, calendarId)
      )
    )
    .all();
  const calendars = db
    .select()
    .from(memberCalendars)
    .where(
      and(
        eq(memberCalendars.userId, userId),
        eq(memberCalendars.calendarId, calendarId)
      )
    )
    .all();
  const cleared = () => ({ ...NO_CLOCK, cursor: nextCursor() });
  return [
    ...days.map((row) => writeDay(db, { ...row, ...cleared(), value: null })),
    ...patterns.map((row) =>
      writePattern(db, { ...row, ...cleared(), data: null })
    ),
    ...orders.map((row) =>
      writeOrders(db, { ...row, ...cleared(), data: encodeOrders([]) })
    ),
    ...patternOrders.map((row) =>
      writePatternOrder(db, { ...row, ...cleared(), ids: "[]" })
    ),
    ...calendars.map((row) =>
      writeCalendar(db, { ...row, ...cleared(), data: null })
    ),
  ];
};

/**
 * A member's calendar now `to`'s, under the id it has as theirs: the group
 * shows it as the member's no more, and keeps where it went, for whoever
 * had it on their screens to find it there.
 */
export const passMemberCalendar = (
  db: DrizzleSqliteDODatabase,
  { calendarId, userId }: { calendarId: string; userId: string },
  to: { calendarId: string; userId: string },
  nextCursor: () => number
): Change[] => [
  ...hideMemberCalendar(db, userId, calendarId, nextCursor),
  writeCalendar(db, {
    ...NO_CLOCK,
    calendarId,
    cursor: nextCursor(),
    data: null,
    movedToCalendar: to.calendarId,
    movedToUser: to.userId,
    userId,
  }),
];
