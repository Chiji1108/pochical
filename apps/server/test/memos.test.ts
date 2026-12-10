import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { DayField } from "../src/gen/pochical/v1/sync_pb";
import memosOfTheDate from "../src/user-do-migrations/0032_memos_of_the_date.sql";
import { signInAnonymously, userIdOf } from "./helpers";
import {
  changesIn,
  clock,
  device,
  edit,
  sendFrame,
  untilAcked,
} from "./sync-helpers";

// A memo is the date's, of no calendar (spec/shift-patterns.md, A day's
// memo): kept in "" whatever calendar its edit names.

type Phone = Awaited<ReturnType<typeof device>>;

const calendarEdit = (opId: string, id: string, name?: string, ms = 1000) => ({
  kind: {
    case: "calendar" as const,
    value: {
      calendar: name === undefined ? undefined : { name },
      hlc: clock(ms),
      id,
    },
  },
  opId,
});

const note = (
  opId: string,
  date: string,
  value: string,
  ms: number,
  calendarId: string
) => {
  const made = edit(opId, date, DayField.NOTE, value, ms);
  return { ...made, value: { ...made.value, calendarId } };
};

/** Sends day edits and waits for them to be acknowledged. */
const sendDays = async (phone: Phone, edits: ReturnType<typeof note>[]) => {
  sendFrame(phone.socket, { case: "dayEdits", value: { edits } });
  await untilAcked(phone.frames, edits.at(-1)?.opId);
};

/** The memos a fresh device catches up on, by calendar and date. */
const memos = async (token: string) => {
  const { frames } = await device(token);
  return Object.fromEntries(
    changesIn(await frames.next()).flatMap(({ kind }) =>
      kind.case === "day" && kind.value.field === DayField.NOTE
        ? [[`${kind.value.calendarId}/${kind.value.date}`, kind.value.value]]
        : []
    )
  );
};

describe("a day's memo", () => {
  it('is kept in "", whatever calendar its edit names', async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    await sendDays(phone, [
      note("a", "2026-12-12", "歯医者", 1000, "never-made"),
      note("b", "2026-12-12", "歯医者 15時", 2000, ""),
    ]);
    await expect(memos(token)).resolves.toStrictEqual({
      "/2026-12-12": "歯医者 15時",
    });
  });

  it("outlives a calendar deleted, and is written after it", async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    await sendDays(phone, [note("a", "2026-12-12", "歯医者", 1000, "")]);
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          calendarEdit("made", "oshi", "推し活"),
          calendarEdit("deleted", "", undefined, 2000),
        ],
      },
    });
    await untilAcked(phone.frames, "deleted");
    await sendDays(phone, [note("b", "2026-12-13", "旅行", 3000, "")]);
    await expect(memos(token)).resolves.toStrictEqual({
      "/2026-12-12": "歯医者",
      "/2026-12-13": "旅行",
    });
  });

  it('written in another calendar before, goes to "" once migrated', async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    await sendDays(phone, [note("a", "2026-12-12", "残る", 1000, "")]);
    await runInDurableObject(
      env.USERS.getByName(await userIdOf(token)),
      (_, { storage: { sql } }) => {
        const rows = [
          ["oshi", "2026-12-12", 2000, "出さない"],
          ["oshi", "2026-12-13", 2000, "前の"],
          ["side", "2026-12-13", 3000, "あとの"],
          ["side", "2026-12-14", 3000, null],
        ] as const;
        for (const [index, [calendar, date, ms, value]] of rows.entries()) {
          sql.exec(
            `insert into day_fields (calendar_id, cursor, date, field,
              hlc_counter, hlc_device, hlc_ms, value)
            values (?, ?, ?, 4, 0, 'phone', ?, ?)`,
            calendar,
            index + 10,
            date,
            ms,
            value
          );
        }
        sql.exec("update log_head set cursor = 20");
        sql.exec(memosOfTheDate);
        expect(sql.exec("select cursor from log_head").one().cursor).toBe(21);
      }
    );
    await expect(memos(token)).resolves.toMatchObject({
      "/2026-12-12": "残る",
      "/2026-12-13": "あとの",
    });
  });
});
