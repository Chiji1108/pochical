import { create, fromJsonString } from "@bufbuild/protobuf";
import { GROUP_MAX_MEMBERS } from "@pochical/design/limits";
import { isId } from "@pochical/design/values";
import { eq } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import {
  calendarsInOrder,
  mayEdit,
  OWN_CALENDAR,
  tellsGroup,
} from "./calendars";
import {
  CalendarEditorsSchema,
  CalendarSchema,
  CalendarShareSchema,
  ChangeSchema,
} from "./gen/pochical/v1/sync_pb";
import type {
  CalendarEditors,
  CalendarShare,
  CalendarShares,
  Change,
} from "./gen/pochical/v1/sync_pb";
import { clockAfter, SERVER_DEVICE } from "./hlc";
import type { Clock } from "./hlc";
import { hasDeviceClock } from "./ids";
import { keptCalendars, writtenClock } from "./user-do-edits";
import {
  calendarOrder,
  calendarPushes,
  calendars,
  calendarShares,
} from "./user-do-schema";
import {
  calendarSharesChange,
  clockColumns,
  clockOfHlc,
  clockOfRow,
  encodeShares,
  isNewer,
  parseIds,
  sharesOfRow,
} from "./user-do-values";
import type { CalendarSharesRow, ClockColumns } from "./user-do-values";

// Which of the user's calendars each group is shown, as the User DO keeps
// it and says it to the group (spec/sync-protocol.md, Calendars; Group
// projection).

/** What a group is shown while nothing is kept for it. */
const unset = (): CalendarShare[] => [
  create(CalendarShareSchema, { calendarId: OWN_CALENDAR }),
];

const storedFor = (
  db: DrizzleSqliteDODatabase,
  groupId: string
): CalendarSharesRow | undefined =>
  db
    .select()
    .from(calendarShares)
    .where(eq(calendarShares.groupId, groupId))
    .get();

const sharesKept = (stored: CalendarSharesRow | undefined): CalendarShare[] =>
  stored === undefined ? unset() : sharesOfRow(stored);

const writeShares = (
  db: DrizzleSqliteDODatabase,
  row: CalendarSharesRow
): Change => {
  db.insert(calendarShares)
    .values(row)
    .onConflictDoUpdate({ set: row, target: calendarShares.groupId })
    .run();
  return calendarSharesChange(row);
};

/**
 * A share's editors as kept: everyone with no one picked, or the people,
 * each once and as many as a group holds; none for none. Who is in the
 * group is the group's to know as they edit (mayEdit).
 */
const keptEditors = (
  editors: CalendarEditors | undefined
): CalendarEditors | undefined => {
  if (editors === undefined || editors.everyone) {
    return editors && create(CalendarEditorsSchema, { everyone: true });
  }
  const people = new Map(
    editors.people
      .filter(({ userId }) => isId(userId))
      .map((person) => [person.userId, person])
  );
  return people.size === 0
    ? undefined
    : create(CalendarEditorsSchema, {
        people: [...people.values()].slice(0, GROUP_MAX_MEMBERS),
      });
};

/** Notes a calendar to go whole to a group (calendar_pushes). */
const pushWhole = (
  db: DrizzleSqliteDODatabase,
  groupId: string,
  calendarId: string
): void => {
  db.insert(calendarPushes)
    .values({ calendarId, groupId })
    .onConflictDoNothing()
    .run();
};

/**
 * What a group the user is in is shown, taken as an order is: each
 * calendar once, and only those kept, so never more than
 * syncLimits.calendars; others are left out, the rest corrected, and so
 * are editors that can be no one (keptEditors). Those it was not shown
 * before are noted to go to it whole (calendar_pushes).
 */
export const applyCalendarShares = (
  db: DrizzleSqliteDODatabase,
  edit: CalendarShares,
  nextCursor: () => number
): Change | undefined => {
  if (!hasDeviceClock(edit)) {
    return undefined;
  }
  const { groupId } = edit;
  const stored = storedFor(db, groupId);
  const clock = clockOfHlc(edit.hlc);
  if (!isNewer(clock, stored)) {
    return undefined;
  }
  const left = keptCalendars(db);
  const shares = edit.calendars
    .filter(({ calendarId }) => left.delete(calendarId))
    .map(({ calendarId, editors, notifyChanges }) =>
      create(CalendarShareSchema, {
        calendarId,
        editors: keptEditors(editors),
        notifyChanges,
      })
    );
  const before = new Set(
    sharesKept(stored).map(({ calendarId }) => calendarId)
  );
  for (const { calendarId } of shares) {
    if (!before.has(calendarId)) {
      pushWhole(db, groupId, calendarId);
    }
  }
  const fits = encodeShares(shares) === encodeShares(edit.calendars);
  return writeShares(db, {
    ...clockColumns(writtenClock(clock, fits)),
    cursor: nextCursor(),
    data: encodeShares(shares),
    groupId,
  });
};

/** How a group the user shows a calendar to is shown it; none if it is not. */
export const shareIn = (
  db: DrizzleSqliteDODatabase,
  groupId: string,
  calendarId: string
): CalendarShare | undefined =>
  sharesKept(storedFor(db, groupId)).find(
    (share) => share.calendarId === calendarId
  );

/** A clock for the server's own choice: now, or past the one kept. */
export const clockOver = (stored: ClockColumns | undefined): Clock => {
  const now: Clock = { counter: 0, device: SERVER_DEVICE, ms: Date.now() };
  return stored === undefined || isNewer(now, stored)
    ? now
    : clockAfter(clockOfRow(stored));
};

/**
 * A calendar passed on to the user shown to a group they are in, beside
 * what they show it already.
 */
export const showPassed = (
  db: DrizzleSqliteDODatabase,
  groupId: string,
  share: CalendarShare,
  nextCursor: () => number
): Change => {
  const stored = storedFor(db, groupId);
  pushWhole(db, groupId, share.calendarId);
  return writeShares(db, {
    ...clockColumns(clockOver(stored)),
    cursor: nextCursor(),
    data: encodeShares([...sharesKept(stored), share]),
    groupId,
  });
};

/**
 * What a group the user leaves was shown, set back to what one with
 * nothing kept is, at a clock past its own and the time of leaving, kept
 * or not: so every device of theirs takes it, one that hears of the
 * leaving only once they are back in too, and a choice made before they
 * left, reaching the server after, is older.
 */
export const dropCalendarShares = (
  db: DrizzleSqliteDODatabase,
  groupId: string,
  nextCursor: () => number
): Change => {
  db.delete(calendarPushes).where(eq(calendarPushes.groupId, groupId)).run();
  return writeShares(db, {
    ...clockColumns(clockOver(storedFor(db, groupId))),
    cursor: nextCursor(),
    data: encodeShares(unset()),
    groupId,
  });
};

/**
 * Whether someone of a group may edit a calendar of the user's: one kept,
 * shown to that group, with them among its editors there.
 */
export const editorMayEdit = (
  db: DrizzleSqliteDODatabase,
  groupId: string,
  calendarId: string,
  editor: { joinedAtMs: number; userId: string }
): boolean =>
  keptCalendars(db).has(calendarId) &&
  mayEdit(shareIn(db, groupId, calendarId)?.editors, editor);

/**
 * What a group is shown now, as a push to it says first: the calendars
 * chosen for it that are still kept, in the user's order, each with
 * whether its changes are said there, at the cursor the last of what it is
 * worked out from got.
 */
export const shownTo = (
  db: DrizzleSqliteDODatabase,
  groupId: string
): { calendarIds: string[]; change: Change } => {
  const stored = storedFor(db, groupId);
  const order = db.select().from(calendarOrder).get();
  const values = db.select().from(calendars).all();
  const chosen = new Map(
    sharesKept(stored).map((share) => [share.calendarId, share])
  );
  const shares = calendarsInOrder(
    keptCalendars(db),
    parseIds(order?.ids ?? "[]")
  ).flatMap((calendarId) => {
    const share = chosen.get(calendarId);
    if (share === undefined) {
      return [];
    }
    const data = values.find(({ id }) => id === calendarId)?.data;
    const { blanks } =
      data === null || data === undefined
        ? create(CalendarSchema)
        : fromJsonString(CalendarSchema, data);
    return [
      {
        calendarId,
        editors: share.editors,
        notifyChanges: tellsGroup(blanks, share.notifyChanges),
      },
    ];
  });
  const cursor = Math.max(
    stored?.cursor ?? 0,
    order?.cursor ?? 0,
    ...values.map((value) => value.cursor)
  );
  return {
    calendarIds: shares.map(({ calendarId }) => calendarId),
    change: create(ChangeSchema, {
      cursor: BigInt(cursor),
      kind: { case: "calendarShares", value: { calendars: shares, groupId } },
    }),
  };
};
