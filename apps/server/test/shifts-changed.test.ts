import { SHIFT_CHANGE_SETTLE_MINUTES } from "@pochical/design/limits";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Calendar_Blanks, DayField } from "../src/gen/pochical/v1/sync_pb";
import type { ChatLine } from "../src/gen/pochical/v1/sync_pb";
import { alarmOf, runAlarm } from "./alarms";
import { arrived, call, userIdOf } from "./helpers";
import {
  changesIn,
  clock,
  device,
  edit,
  pair,
  push,
  sendFrame,
  syncSocket,
  untilAcked,
} from "./sync-helpers";
import { membersTold } from "./telling";

// A member's shifts changed, said as their lines in 全体チャット
// (spec/chat.md, Shifts changed): what differs from before they started
// entering, from their today on, written once they finish, or by the
// group's alarm when no finish comes.

const SETTLE_MS = SHIFT_CHANGE_SETTLE_MINUTES * 60_000;
// An APNs token as a device gives it.
const TOKEN = "b2".repeat(32);

/** A pattern as the apps make one, with its marks. */
const shift = (name: string, emoji: string) => ({
  emoji,
  icon: "sun",
  name,
  symbol: name.slice(0, 1),
});

/**
 * A group of two whose maker has 日勤 and 夜勤, already pushed as what
 * they had on joining, with their own device to enter days on.
 */
const entering = async () => {
  const group = await pair();
  const phone = await device(group.maker);
  sendFrame(phone.socket, {
    case: "patternEdits",
    value: {
      edits: [
        {
          kind: {
            case: "pattern",
            value: { hlc: clock(1), id: "day", pattern: shift("日勤", "☀️") },
          },
          opId: "pd",
        },
        {
          kind: {
            case: "pattern",
            value: { hlc: clock(1), id: "night", pattern: shift("夜勤", "🌙") },
          },
          opId: "pn",
        },
      ],
    },
  });
  await untilAcked(phone.frames, "pn");
  await push(group.makerId);
  let ms = 1000;
  /** What the maker's device has taken, pushed to the group. */
  const pushed = async () => {
    await push(group.makerId);
    await membersTold(group.groupId);
  };
  /**
   * Days entered in a calendar, the "" one unless given, each a date and
   * its pattern (undefined to clear it), pushed unless `held` for one push
   * with what comes after.
   */
  const enter = async (
    days: [string, string | undefined][],
    held = false,
    calendarId = ""
  ) => {
    ms += 1;
    const edits = days.map(([date, pattern], at) => {
      const { opId, value } = edit(
        `e${ms}-${at}`,
        date,
        DayField.PATTERN,
        pattern,
        ms
      );
      return { opId, value: { ...value, calendarId } };
    });
    sendFrame(phone.socket, { case: "dayEdits", value: { edits } });
    await untilAcked(phone.frames, edits.at(-1)?.opId);
    if (!held) {
      await pushed();
    }
  };
  /** The maker finishes entering on `today`, pushed. */
  const finish = async (today: string) => {
    ms += 1;
    const opId = `f${ms}`;
    sendFrame(phone.socket, {
      case: "entryFinished",
      value: { finished: { today }, opId },
    });
    await untilAcked(phone.frames, opId);
    await pushed();
  };
  /**
   * The maker changes one of their patterns to `pattern`, or deletes it
   * with none, pushed unless `held`.
   */
  const putPattern = async (
    id: string,
    pattern?: ReturnType<typeof shift>,
    held = false
  ) => {
    ms += 1;
    const opId = `p${ms}`;
    sendFrame(phone.socket, {
      case: "patternEdits",
      value: {
        edits: [
          {
            kind: { case: "pattern", value: { hlc: clock(ms), id, pattern } },
            opId,
          },
        ],
      },
    });
    await untilAcked(phone.frames, opId);
    if (!held) {
      await pushed();
    }
  };
  /** The maker deletes one of their patterns, pushed. */
  const forget = async (id: string) => {
    await putPattern(id);
  };
  /** The maker's repeating order, a sequence from `start`, pushed. */
  const repeat = async (sequence: string[], start: string) => {
    ms += 1;
    const opId = `o${ms}`;
    sendFrame(phone.socket, {
      case: "repeatOrdersEdits",
      value: {
        edits: [
          {
            opId,
            orders: {
              hlc: clock(ms),
              orders: [{ holidayCountry: "JP", sequence, start }],
            },
          },
        ],
      },
    });
    await untilAcked(phone.frames, opId);
    await pushed();
  };
  /**
   * The maker makes another calendar and deletes the "" one, as the apps
   * do, pushed.
   */
  const deleteOwn = async () => {
    ms += 1;
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: {
              case: "calendar",
              value: {
                calendar: { name: "推し活" },
                hlc: clock(ms),
                id: "oshi",
              },
            },
            opId: `c${ms}`,
          },
          {
            kind: { case: "calendar", value: { hlc: clock(ms + 1), id: "" } },
            opId: `d${ms}`,
          },
        ],
      },
    });
    await untilAcked(phone.frames, `d${ms}`);
    ms += 1;
    await pushed();
  };
  /**
   * The calendars the maker shows the group, and whether each one's
   * changes are said there (unset when not given), pushed.
   */
  const show = async (
    calendars: { calendarId: string; notifyChanges?: boolean }[]
  ) => {
    ms += 1;
    const opId = `s${ms}`;
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: {
              case: "shares",
              value: {
                calendars,
                groupId: group.groupId,
                hlc: clock(ms),
              },
            },
            opId,
          },
        ],
      },
    });
    await untilAcked(phone.frames, opId);
    await pushed();
  };
  /** The "" calendar alone shown to the group, or none, as `show`. */
  const share = async (shown: boolean, notifyChanges?: boolean) => {
    await show(shown ? [{ calendarId: "", notifyChanges }] : []);
  };
  /**
   * Another calendar of the maker's made, after those there, with ライブ
   * as its one pattern, `live`.
   */
  const addCalendar = async (
    id: string,
    calendar: { blanks?: Calendar_Blanks; name?: string }
  ) => {
    ms += 1;
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: { case: "calendar", value: { calendar, hlc: clock(ms), id } },
            opId: `c${ms}`,
          },
        ],
      },
    });
    const opId = `l${ms}`;
    sendFrame(phone.socket, {
      case: "patternEdits",
      value: {
        edits: [
          {
            kind: {
              case: "pattern",
              value: {
                calendarId: id,
                hlc: clock(ms),
                id: "live",
                pattern: shift("ライブ", "🎤"),
              },
            },
            opId,
          },
        ],
      },
    });
    await untilAcked(phone.frames, opId);
  };
  /** What the blank days of the maker's "" calendar mean, pushed. */
  const setBlanks = async (blanks: Calendar_Blanks) => {
    ms += 1;
    const opId = `b${ms}`;
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: {
              case: "calendar",
              value: { calendar: { blanks }, hlc: clock(ms), id: "" },
            },
            opId,
          },
        ],
      },
    });
    await untilAcked(phone.frames, opId);
    await pushed();
  };
  return {
    ...group,
    addCalendar,
    deleteOwn,
    enter,
    finish,
    forget,
    pushed,
    putPattern,
    repeat,
    setBlanks,
    share,
    show,
  };
};

/** The group's lines of shifts changed, as the guest catches up on them. */
const shiftLines = async (
  groupId: string,
  guest: string
): Promise<ChatLine[]> => {
  const { frames } = await syncSocket(`/v1/groups/${groupId}/socket`, guest);
  return changesIn(await frames.next()).flatMap(({ kind }) =>
    kind.case === "chatLine" && kind.value.content?.kind.case === "shifts"
      ? [kind.value]
      : []
  );
};

/** The days a line of shifts changed names, by their patterns' names. */
const daysOf = (line: ChatLine | undefined) =>
  line?.content?.kind.case === "shifts"
    ? line.content.kind.value.days.map(({ date, before, after }) => ({
        after: after?.name,
        before: before?.name,
        date,
      }))
    : [];

/** The calendar a line of shifts changed is of, as it says it, and its days. */
const saidOf = (line: ChatLine) =>
  line.content?.kind.case === "shifts"
    ? {
        days: daysOf(line).map(({ after, date }) => `${date} ${after}`),
        id: line.content.kind.value.calendarId,
        name: line.content.kind.value.calendarName,
      }
    : undefined;

/** The tables of what the group keeps for its members' lines to come. */
const keptTables = (sql: SqlStorage): string[] =>
  sql
    .exec<{ name: string }>(
      "select name from sqlite_master where type = 'table' and name like 'shift_change_before%'"
    )
    .toArray()
    .map(({ name }) => name);

/** What the group keeps for its members' lines still to come: rows, all told. */
const kept = async (groupId: string): Promise<number> =>
  await runInDurableObject(env.GROUPS.getByName(groupId), (_, state) =>
    keptTables(state.storage.sql).reduce(
      (rows, table) =>
        rows +
        state.storage.sql.exec(`select * from ${table}`).toArray().length,
      0
    )
  );

/**
 * The group's alarm run as if SHIFT_CHANGE_SETTLE_MINUTES had passed since
 * its members' latest pushes.
 */
const settled = async (group: DurableObjectStub) => {
  await runInDurableObject(group, (_, state) => {
    for (const table of keptTables(state.storage.sql)) {
      state.storage.sql.exec(
        `update ${table} set pushed_at = pushed_at - ?`,
        SETTLE_MS
      );
    }
  });
  await runAlarm(group);
};

/** What reached APNs, as each request's body. */
const apnsBodies = () => {
  const bodies: unknown[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    bodies.push(await new Request(input, init).json());
    return new Response(null, { status: 200 });
  });
  return bodies;
};

describe("a member's shifts changed", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("are said as their line once they finish, what changed from before they began", async () => {
    const { groupId, guest, makerId, enter, finish } = await entering();
    await call(
      "UserService/RegisterPushToken",
      { platform: "PUSH_PLATFORM_APNS", sandbox: true, token: TOKEN },
      guest
    );
    const bodies = apnsBodies();
    await enter([
      ["2099-01-20", "day"],
      ["2099-02-03", "day"],
    ]);
    // Nothing is said while they are still entering.
    await expect(shiftLines(groupId, guest)).resolves.toHaveLength(0);
    await finish("2099-01-01");

    await enter([
      ["2099-01-20", "night"],
      ["2099-02-03", undefined],
    ]);
    await enter([["2099-02-05", "day"]]);
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(
      lines.map((line) => ({ authorId: line.authorId, days: daysOf(line) }))
    ).toStrictEqual([
      {
        authorId: makerId,
        days: [
          { after: "日勤", before: undefined, date: "2099-01-20" },
          { after: "日勤", before: undefined, date: "2099-02-03" },
        ],
      },
      {
        authorId: makerId,
        days: [
          { after: "夜勤", before: "日勤", date: "2099-01-20" },
          { after: undefined, before: "日勤", date: "2099-02-03" },
          { after: "日勤", before: undefined, date: "2099-02-05" },
        ],
      },
    ]);
    await expect(kept(groupId)).resolves.toBe(0);

    // Notified as the app words them: the months filled, then each day
    // that had a shift with its shift before and after, and how many more.
    await arrived(bodies, 2);
    expect(bodies).toMatchObject([
      {
        aps: {
          alert: {
            "loc-args": ["さくら", "2099-01", "2099-02"],
            "loc-key": "CHAT_GROUP_SHIFTS",
          },
          badge: 1,
        },
      },
      {
        aps: {
          alert: {
            "loc-args": [
              "さくら",
              "2099-01-20",
              "日勤",
              "夜勤",
              "2099-02-03",
              "日勤",
              "",
              "1",
            ],
            "loc-key": "CHAT_GROUP_SHIFTS",
          },
          badge: 2,
        },
      },
    ]);
  });

  it("say nothing for days changed and changed back", async () => {
    const { groupId, guest, enter, finish } = await entering();
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    await enter([["2099-01-20", "night"]]);
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");

    await expect(shiftLines(groupId, guest)).resolves.toHaveLength(1);
    await expect(kept(groupId)).resolves.toBe(0);
  });

  it("come alone as pages for シフトの変更, the lines between them left out", async () => {
    const { groupId, guest, enter, finish } = await entering();
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    const { frames, socket } = await syncSocket(
      `/v1/groups/${groupId}/socket`,
      guest
    );
    sendFrame(socket, {
      case: "chatShiftsRequest",
      value: { beforeSeq: 0n },
    });
    let page = await frames.next();
    while (page.kind.case !== "chatShifts") {
      // oxlint-disable-next-line no-await-in-loop -- frames come in order
      page = await frames.next();
    }
    const { atStart, beforeSeq, lines } = page.kind.value;
    expect({ atStart, beforeSeq }).toStrictEqual({
      atStart: true,
      beforeSeq: 0n,
    });
    expect(lines.map(daysOf)).toStrictEqual([
      [{ after: "日勤", before: undefined, date: "2099-01-20" }],
    ]);
  });

  it("name a day's shift before as it was, its pattern deleted since", async () => {
    const { groupId, guest, enter, finish, forget } = await entering();
    await enter([["2099-01-20", "night"]]);
    await finish("2099-01-01");
    await enter([["2099-01-20", "day"]]);
    await forget("night");
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(daysOf).at(-1)).toStrictEqual([
      { after: "日勤", before: "夜勤", date: "2099-01-20" },
    ]);
  });

  it("name a day's shift before as it was when they began, its pattern renamed in the same push", async () => {
    const { groupId, guest, enter, finish, pushed, putPattern } =
      await entering();
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    await putPattern("day", shift("日勤A", "☀️"), true);
    await enter([["2099-01-20", "night"]], true);
    await pushed();
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(daysOf).at(-1)).toStrictEqual([
      { after: "夜勤", before: "日勤", date: "2099-01-20" },
    ]);
  });

  it("name a day's shift before as it was when they began, its pattern renamed or deleted by an earlier push", async () => {
    const { groupId, guest, enter, finish, forget, putPattern } =
      await entering();
    await enter([
      ["2099-01-20", "day"],
      ["2099-01-21", "night"],
    ]);
    await finish("2099-01-01");
    await putPattern("day", shift("日勤A", "☀️"));
    await forget("night");
    await enter([
      ["2099-01-20", undefined],
      ["2099-01-21", "day"],
    ]);
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(daysOf).at(-1)).toStrictEqual([
      { after: undefined, before: "日勤", date: "2099-01-20" },
      { after: "日勤A", before: "夜勤", date: "2099-01-21" },
    ]);
    await expect(kept(groupId)).resolves.toBe(0);
  });

  it("name a day's shift before as it was before the push, the day changed again after a rename", async () => {
    const { groupId, guest, enter, finish, pushed, putPattern } =
      await entering();
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    // Pushed as the pattern, then the day's latest value alone.
    await enter([["2099-01-20", "night"]], true);
    await putPattern("day", shift("日勤A", "☀️"), true);
    await enter([["2099-01-20", undefined]], true);
    await pushed();
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(daysOf).at(-1)).toStrictEqual([
      { after: undefined, before: "日勤", date: "2099-01-20" },
    ]);
  });

  it("compare a day with its order as it was when they began, the order changed while entering", async () => {
    const { groupId, guest, enter, finish, pushed, repeat } = await entering();
    await repeat(["day"], "2099-01-01");
    await finish("2099-01-01");
    // An app that does not finish as its orders are saved.
    await repeat(["night"], "2099-01-01");
    await enter([["2099-01-20", "night"]], true);
    await pushed();
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(daysOf)).toStrictEqual([
      [{ after: "夜勤", before: "日勤", date: "2099-01-20" }],
    ]);
  });

  it("are said by the alarm when only patterns changed, so the next entering begins afresh", async () => {
    const { groupId, guest, enter, finish, putPattern } = await entering();
    const group = env.GROUPS.getByName(groupId);
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    await putPattern("day", shift("日勤A", "☀️"));
    await expect(kept(groupId)).resolves.toBe(1);
    // Let go by the alarm, as no finish comes.
    await settled(group);
    await expect(kept(groupId)).resolves.toBe(0);
    await enter([["2099-01-20", "night"]]);
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(daysOf).at(-1)).toStrictEqual([
      { after: "夜勤", before: "日勤A", date: "2099-01-20" },
    ]);
    await expect(kept(groupId)).resolves.toBe(0);
  });

  it("compare the shift a day shows, its order's where it has none of its own", async () => {
    const { groupId, guest, enter, finish, repeat } = await entering();
    // Saved whole, which finishes entering as the apps do.
    await repeat(["day"], "2099-01-01");
    await finish("2099-01-01");
    // The order's days themselves are not said.
    await expect(shiftLines(groupId, guest)).resolves.toHaveLength(0);
    await enter([["2099-01-20", "night"]]);
    await finish("2099-01-01");
    // Given back to the order.
    await enter([["2099-01-20", undefined]]);
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(daysOf)).toStrictEqual([
      [{ after: "夜勤", before: "日勤", date: "2099-01-20" }],
      [{ after: "日勤", before: "夜勤", date: "2099-01-20" }],
    ]);
  });

  it("leave out the days before their today", async () => {
    const { groupId, guest, enter, finish } = await entering();
    await enter([
      ["2099-01-05", "day"],
      ["2099-01-20", "night"],
    ]);
    await finish("2099-01-10");

    const [line] = await shiftLines(groupId, guest);
    expect(daysOf(line)).toStrictEqual([
      { after: "夜勤", before: undefined, date: "2099-01-20" },
    ]);
  });

  it("are said by the group's alarm when no finish comes", async () => {
    const { groupId, guest, enter } = await entering();
    const group = env.GROUPS.getByName(groupId);
    const before = Date.now();
    await enter([["2099-01-20", "day"]]);
    // Due SHIFT_CHANGE_SETTLE_MINUTES after the push.
    const due = await alarmOf(group);
    expect(due).toBeGreaterThanOrEqual(before + SETTLE_MS);
    expect(due).toBeLessThanOrEqual(Date.now() + SETTLE_MS);
    await runAlarm(group);
    await expect(shiftLines(groupId, guest)).resolves.toHaveLength(0);

    // That long after the push, as if the time had come.
    await settled(group);
    await membersTold(groupId);
    const [line] = await shiftLines(groupId, guest);
    expect(daysOf(line)).toStrictEqual([
      { after: "日勤", before: undefined, date: "2099-01-20" },
    ]);
    await expect(kept(groupId)).resolves.toBe(0);
  });

  it("are not said of what a member has as they join", async () => {
    const { groupId, guest, maker, makerId } = await pair();
    const phone = await device(maker);
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: {
        edits: [edit("d", "2099-01-20", DayField.PATTERN, "day", 1000)],
      },
    });
    sendFrame(phone.socket, {
      case: "entryFinished",
      value: { finished: { today: "2099-01-01" }, opId: "f" },
    });
    await untilAcked(phone.frames, "f");
    await push(makerId);

    await expect(shiftLines(groupId, guest)).resolves.toHaveLength(0);
    await expect(kept(groupId)).resolves.toBe(0);
  });

  it("are not said of a calendar deleted, whose days only go", async () => {
    const { groupId, guest, deleteOwn, enter, finish } = await entering();
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    await deleteOwn();
    await expect(kept(groupId)).resolves.toBe(0);
    await settled(env.GROUPS.getByName(groupId));
    await membersTold(groupId);
    // The line of the day entered, and none of its going.
    const lines = await shiftLines(groupId, guest);
    expect(lines.map((line) => daysOf(line))).toStrictEqual([
      [{ after: "日勤", before: undefined, date: "2099-01-20" }],
    ]);
  });

  it("are not said, nor kept, in a group they are turned off for, and are again from turned on", async () => {
    const { groupId, guest, enter, finish, share } = await entering();
    await enter([["2099-01-19", "day"]]);
    await expect(kept(groupId)).resolves.toBe(1);
    // Turned off, what was kept goes too.
    await share(true, false);
    await expect(kept(groupId)).resolves.toBe(0);
    await enter([["2099-01-20", "day"]]);
    await expect(kept(groupId)).resolves.toBe(0);
    await finish("2099-01-01");
    await expect(shiftLines(groupId, guest)).resolves.toStrictEqual([]);

    await share(true, true);
    await enter([["2099-01-21", "night"]]);
    await finish("2099-01-01");
    const lines = await shiftLines(groupId, guest);
    expect(lines.map((line) => daysOf(line))).toStrictEqual([
      [{ after: "夜勤", before: undefined, date: "2099-01-21" }],
    ]);
  });

  it("are not said of a calendar whose blank days mean nothing, unless turned on for the group", async () => {
    const { groupId, guest, enter, finish, setBlanks, share } =
      await entering();
    await setBlanks(Calendar_Blanks.NONE);
    await enter([["2099-01-20", "day"]]);
    await expect(kept(groupId)).resolves.toBe(0);
    await finish("2099-01-01");
    await expect(shiftLines(groupId, guest)).resolves.toStrictEqual([]);
    await share(true, true);
    await enter([["2099-01-21", "day"]]);
    await finish("2099-01-01");
    await expect(shiftLines(groupId, guest)).resolves.toHaveLength(1);
  });

  it("are not said of a calendar hidden, its going and coming back, nor what changed meanwhile", async () => {
    const { groupId, guest, enter, finish, share } = await entering();
    await enter([["2099-01-20", "day"]]);
    await share(false);
    await expect(kept(groupId)).resolves.toBe(0);
    await enter([["2099-01-20", "night"]]);
    await finish("2099-01-01");
    await share(true);
    await expect(kept(groupId)).resolves.toBe(0);
    await finish("2099-01-01");
    await expect(shiftLines(groupId, guest)).resolves.toStrictEqual([]);
    // From then on as ever, compared with what it was shown with.
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    const lines = await shiftLines(groupId, guest);
    expect(lines.map((line) => daysOf(line))).toStrictEqual([
      [{ after: "日勤", before: "夜勤", date: "2099-01-20" }],
    ]);
  });

  it("are a line for each calendar changed, in the order shown, a notification each", async () => {
    const { addCalendar, enter, finish, groupId, guest, show } =
      await entering();
    await addCalendar("oshi", { blanks: Calendar_Blanks.NONE, name: "推し活" });
    await show([
      { calendarId: "" },
      { calendarId: "oshi", notifyChanges: true },
    ]);
    await call(
      "UserService/RegisterPushToken",
      { platform: "PUSH_PLATFORM_APNS", sandbox: true, token: TOKEN },
      guest
    );
    const bodies = apnsBodies();
    // The later calendar's first, for the order to be theirs.
    await enter([["2099-01-20", "live"]], true, "oshi");
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(saidOf)).toStrictEqual([
      { days: ["2099-01-20 日勤"], id: "", name: "" },
      { days: ["2099-01-20 ライブ"], id: "oshi", name: "推し活" },
    ]);
    await expect(kept(groupId)).resolves.toBe(0);
    await membersTold(groupId);
    expect(bodies).toMatchObject([
      {
        aps: {
          alert: { "loc-args": ["さくら", "2099-01"] },
          badge: 2,
        },
      },
      {
        aps: {
          alert: { "loc-args": ["さくら", "2099-01"] },
          badge: 2,
        },
        calendar: "推し活",
      },
    ]);
    expect(bodies[0]).not.toHaveProperty("calendar");
  });

  it("are reported with the calendar's name, as the line says it", async () => {
    const { addCalendar, enter, finish, groupId, guest, show } =
      await entering();
    await addCalendar("oshi", { blanks: Calendar_Blanks.NONE, name: "推し活" });
    await show([
      { calendarId: "" },
      { calendarId: "oshi", notifyChanges: true },
    ]);
    await enter([["2099-01-20", "live"]], false, "oshi");
    await finish("2099-01-01");
    const [line] = await shiftLines(groupId, guest);
    // What reaches Pochical's people's Slack.
    const posted: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      posted.push(await new Request(input, init).text());
      return Response.json({ ok: true, ts: "1.1" });
    });
    await call(
      "ChatService/Report",
      {
        groupId,
        line: { seq: String(line?.seq), threadId: line?.threadId },
        reason: "REPORT_REASON_HARASSMENT",
      },
      guest
    );
    await arrived(posted, 1);
    expect(posted[0]).toContain("🗓️ 「推し活」2099-01-20 未入力→ライブ");
  });

  it("are said and kept of the calendars told alone, whatever the others hold", async () => {
    const { addCalendar, enter, finish, groupId, guest, show } =
      await entering();
    await addCalendar("oshi", { blanks: Calendar_Blanks.NONE, name: "推し活" });
    await addCalendar("baito", { name: "バイト" });
    await show([
      { calendarId: "", notifyChanges: false },
      { calendarId: "oshi" },
      { calendarId: "baito" },
    ]);
    await enter([["2099-01-20", "day"]]);
    await enter([["2099-01-20", "live"]], false, "oshi");
    await expect(kept(groupId)).resolves.toBe(0);
    await enter([["2099-01-20", "live"]], false, "baito");
    await expect(kept(groupId)).resolves.toBe(1);
    await finish("2099-01-01");

    const lines = await shiftLines(groupId, guest);
    expect(lines.map(saidOf)).toStrictEqual([
      { days: ["2099-01-20 ライブ"], id: "baito", name: "バイト" },
    ]);
  });

  it("are said of the calendar still shown when another is hidden while entering", async () => {
    const { addCalendar, enter, finish, groupId, guest, show } =
      await entering();
    await addCalendar("baito", { name: "バイト" });
    await show([{ calendarId: "" }, { calendarId: "baito" }]);
    await enter([["2099-01-20", "day"]]);
    await enter([["2099-01-20", "live"]], false, "baito");
    await expect(kept(groupId)).resolves.toBe(2);
    await show([{ calendarId: "baito" }]);
    await expect(kept(groupId)).resolves.toBe(1);
    await finish("2099-01-01");

    // Their shifts now, the first calendar of shifts shown.
    const lines = await shiftLines(groupId, guest);
    expect(lines.map(saidOf)).toStrictEqual([
      { days: ["2099-01-20 ライブ"], id: "baito", name: "" },
    ]);
  });

  it("are said of each calendar by the alarm, one with no name as what it is of", async () => {
    const { addCalendar, enter, groupId, guest, show } = await entering();
    await addCalendar("plans", { blanks: Calendar_Blanks.NONE });
    await addCalendar("second", {});
    await show([
      { calendarId: "plans", notifyChanges: true },
      { calendarId: "" },
      { calendarId: "second" },
    ]);
    await enter([["2099-01-20", "live"]], false, "plans");
    await enter([["2099-01-21", "day"]]);
    await enter([["2099-01-22", "live"]], false, "second");
    await settled(env.GROUPS.getByName(groupId));
    await membersTold(groupId);

    const lines = await shiftLines(groupId, guest);
    // In the member's own order, the order their calendars were made.
    expect(lines.map(saidOf)).toStrictEqual([
      { days: ["2099-01-21 日勤"], id: "", name: "" },
      { days: ["2099-01-20 ライブ"], id: "plans", name: "予定" },
      { days: ["2099-01-22 ライブ"], id: "second", name: "シフト" },
    ]);
    await expect(kept(groupId)).resolves.toBe(0);
  });

  it("are not kept for a member who left", async () => {
    const { groupId, maker, enter } = await entering();
    await enter([["2099-01-20", "day"]]);
    await expect(kept(groupId)).resolves.toBe(1);
    await call("GroupService/LeaveGroup", { groupId }, maker);
    await expect(kept(groupId)).resolves.toBe(0);
  });

  it("notify and count in a chat turned off only while シフトの変更はいつも通知 is on", async () => {
    const { groupId, guest, enter, finish } = await entering();
    await call(
      "UserService/RegisterPushToken",
      { platform: "PUSH_PLATFORM_APNS", sandbox: true, token: TOKEN },
      guest
    );
    await call(
      "UserService/SetChatMuted",
      { groupId, muted: true, threadId: "group" },
      guest
    );
    const bodies = apnsBodies();
    await enter([["2099-01-20", "day"]]);
    await finish("2099-01-01");
    // Unset, it is on: notified, and counted in the badge.
    await arrived(bodies, 1);
    expect(bodies[0]).toMatchObject({
      aps: { alert: { "loc-key": "CHAT_GROUP_SHIFTS" }, badge: 1 },
    });

    await call(
      "UserService/SetChatNotifications",
      { mentionsWhenMuted: true, shiftsWhenMuted: false },
      guest
    );
    // An app that does not know it leaves it as it is.
    await call(
      "UserService/SetChatNotifications",
      { mentionsWhenMuted: true },
      guest
    );
    await enter([["2099-01-21", "night"]]);
    await finish("2099-01-01");
    await expect(shiftLines(groupId, guest)).resolves.toHaveLength(2);
    expect(bodies).toHaveLength(1);

    const phone = await device(guest);
    const caughtUp = changesIn(await phone.frames.next());
    // シフトの変更はいつも通知 off, and the two lines unread, which the
    // switch alone keeps from counting in the chat turned off.
    expect(
      caughtUp.filter(
        ({ kind }) =>
          kind.case === "chatNotifications" || kind.case === "unreadCount"
      )
    ).toMatchObject([
      {
        kind: { value: { mentionsWhenMuted: true, shiftsWhenMuted: false } },
      },
      { kind: { value: { count: 2, mentions: 0 } } },
    ]);
    await expect(
      runInDurableObject(
        env.USERS.getByName(await userIdOf(guest)),
        (_, state) =>
          state.storage.sql
            .exec<{ shifts: number }>("select shifts from unread_counts")
            .one()
      )
    ).resolves.toStrictEqual({ shifts: 2 });
  });
});
