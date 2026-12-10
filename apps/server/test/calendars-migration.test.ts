import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import { describe, expect, it } from "vitest";

import { DayField } from "../src/gen/pochical/v1/sync_pb";
import groupMigrations from "../src/group-do-migrations/migrations.js";
import userMigrations from "../src/user-do-migrations/migrations.js";
import { groupBeforeCalendars, userBeforeCalendars } from "./before-calendars";
import { signInAnonymously, userIdOf } from "./helpers";
import {
  changesIn,
  clock,
  device,
  edit,
  pair,
  push,
  sendFrame,
  shiftsIn,
  syncSocket,
  untilAcked,
} from "./sync-helpers";

// DOs from before calendars (#1314) keep their days, patterns and orders
// as their own calendar's, "".

/** When the migration `idx` was made, the first of those to run again. */
const madeAt = (
  journal: { entries: { idx: number; when: number }[] },
  idx: number
): number => {
  const entry = journal.entries.find((each) => each.idx === idx);
  if (entry === undefined) {
    throw new Error(`No migration ${idx} in the journal`);
  }
  return entry.when;
};

/** The calendars each of `tables`' rows are of. */
const calendarsIn = (sql: SqlStorage, tables: string[]): string[] =>
  tables.flatMap((table) =>
    sql
      .exec<{ calendar_id: string }>(`select calendar_id from ${table}`)
      .toArray()
      .map((row) => row.calendar_id)
  );

/** What a new socket at `path` catches up on of the members' shifts. */
const groupShifts = async (path: string, token: string) => {
  const { frames } = await syncSocket(path, token);
  return shiftsIn(await frames.next());
};

/**
 * The group's shifts but the patterns' order, which groups had none of
 * until calendars had editors.
 */
const shiftsBefore = async (path: string, token: string) => {
  const shifts = await groupShifts(path, token);
  return shifts.filter(({ kind }) => kind.case !== "memberPatternOrder");
};

/** A user's days, a pattern, its order and orders that cleared a day. */
const entered = async (token: string) => {
  const phone = await device(token);
  sendFrame(phone.socket, {
    case: "patternEdits",
    value: {
      edits: [
        {
          kind: {
            case: "pattern",
            value: {
              hlc: clock(1000),
              id: "day",
              pattern: { emoji: "☀️", icon: "sun", name: "日勤", symbol: "日" },
            },
          },
          opId: "p",
        },
        {
          kind: { case: "order", value: { hlc: clock(1000), ids: ["day"] } },
          opId: "po",
        },
      ],
    },
  });
  await untilAcked(phone.frames, "po");
  sendFrame(phone.socket, {
    case: "dayEdits",
    value: {
      edits: [
        edit("a", "2026-10-05", DayField.PATTERN, "day", 1000),
        edit("b", "2026-10-20", DayField.NOTE, "メモ", 1000),
      ],
    },
  });
  await untilAcked(phone.frames, "b");
  // Orders that clear the days from the 10th on.
  sendFrame(phone.socket, {
    case: "repeatOrdersEdits",
    value: {
      edits: [
        {
          clearFrom: "2026-10-10",
          opId: "o",
          orders: {
            hlc: clock(2000),
            orders: [
              {
                holidayCountry: "JP",
                holidaysOff: false,
                sequence: ["day"],
                start: "2026-10-10",
              },
            ],
          },
        },
      ],
    },
  });
  await untilAcked(phone.frames, "o");
  return phone;
};

describe("a User DO from before calendars", () => {
  it("keeps its days, patterns and orders as its own calendar's", async () => {
    const { runInDurableObject } = await import("cloudflare:test");
    const token = await signInAnonymously();
    const phone = await entered(token);
    const laptop = await device(token);
    const caughtUp = changesIn(await laptop.frames.next());
    expect(caughtUp.map(({ kind }) => kind.case)).toStrictEqual([
      "pattern",
      "patternOrder",
      "day",
      "day",
      "repeatOrders",
    ]);

    const calendars = await runInDurableObject(
      env.USERS.getByName(await userIdOf(token)),
      async (_, state) => {
        const { sql } = state.storage;
        userBeforeCalendars(sql);
        sql.exec(
          "DELETE FROM __drizzle_migrations WHERE created_at >= ?",
          madeAt(userMigrations.journal, 29)
        );
        await migrate(drizzle(state.storage), userMigrations);
        return calendarsIn(sql, [
          "day_fields",
          "patterns",
          "pattern_order",
          "repeat_orders",
          "order_clears",
        ]);
      }
    );
    expect(calendars).toStrictEqual(["", "", "", "", "", ""]);

    // A new device catches up on all of it, as before, the patterns' order
    // last, as it was given a new cursor for the groups to hear of it.
    const tablet = await device(token);
    const [pattern, order, ...rest] = caughtUp;
    expect(changesIn(await tablet.frames.next())).toStrictEqual([
      pattern,
      ...rest,
      { ...order, cursor: (rest.at(-1)?.cursor ?? 0n) + 1n },
    ]);

    // The orders' clear still holds back an edit made before it.
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: {
        edits: [edit("late", "2026-10-12", DayField.PATTERN, "day", 1500)],
      },
    });
    await untilAcked(phone.frames, "late");
    // Answered cleared, under the clear's clock.
    const [corrected] = changesIn(await tablet.frames.next());
    expect(corrected?.kind).toMatchObject({
      case: "day",
      value: { date: "2026-10-12", hlc: { physicalMs: 2000n } },
    });
    expect(
      corrected?.kind.case === "day" ? corrected.kind.value.value : "?"
    ).toBeUndefined();
  });
});

/** What a Group DO keeps for its members' lines of shifts changed, whole. */
const keptIn = (sql: SqlStorage) =>
  [
    "shift_change_before",
    "shift_change_before_patterns",
    "shift_change_before_orders",
  ].map((table) => sql.exec(`select * from ${table}`).toArray());

describe("a Group DO from before calendars", () => {
  it("keeps its members' days, patterns and orders as their own calendars'", async () => {
    const { runInDurableObject } = await import("cloudflare:test");
    const { groupId, maker, makerId } = await pair();
    const phone = await entered(maker);
    await push(makerId);
    // Changed since, so each is kept as it was for their line to come.
    sendFrame(phone.socket, {
      case: "patternEdits",
      value: {
        edits: [
          {
            kind: {
              case: "pattern",
              value: { hlc: clock(5000), id: "day", pattern: { name: "早番" } },
            },
            opId: "renamed",
          },
        ],
      },
    });
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: {
        edits: [edit("day2", "2099-10-12", DayField.PATTERN, "day", 5000)],
      },
    });
    sendFrame(phone.socket, {
      case: "repeatOrdersEdits",
      value: { edits: [{ opId: "ended", orders: { hlc: clock(5000) } }] },
    });
    await untilAcked(phone.frames, "ended");
    await push(makerId);
    const path = `/v1/groups/${groupId}/socket`;
    const shifts = await shiftsBefore(path, maker);
    expect(shifts.map(({ kind }) => kind.case)).toStrictEqual([
      "memberDay",
      "memberPattern",
      "memberDay",
      "memberRepeatOrders",
    ]);

    const { after, before, calendars } = await runInDurableObject(
      env.GROUPS.getByName(groupId),
      async (_, state) => {
        const { sql } = state.storage;
        const keptBefore = keptIn(sql);
        groupBeforeCalendars(sql);
        sql.exec(
          "DELETE FROM __drizzle_migrations WHERE created_at >= ?",
          madeAt(groupMigrations.journal, 49)
        );
        await migrate(drizzle(state.storage), groupMigrations);
        return {
          after: keptIn(sql),
          before: keptBefore,
          calendars: calendarsIn(sql, [
            "member_days",
            "member_patterns",
            "member_repeat_orders",
          ]),
        };
      }
    );
    expect(new Set(calendars)).toStrictEqual(new Set([""]));
    expect(before.map((rows) => rows.length)).toStrictEqual([1, 1, 1]);
    expect(after).toStrictEqual(before);
    await expect(shiftsBefore(path, maker)).resolves.toStrictEqual(shifts);
  });
});
