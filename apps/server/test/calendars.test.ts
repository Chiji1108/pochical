import { create } from "@bufbuild/protobuf";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import {
  Calendar_Blanks,
  ChangeSchema,
  DayField,
} from "../src/gen/pochical/v1/sync_pb";
import type { Change, ServerFrame } from "../src/gen/pochical/v1/sync_pb";
import { readsChange } from "../src/protocol";
import { signInAnonymously, userIdOf } from "./helpers";
import {
  changesIn,
  clock,
  device,
  edit,
  pair,
  PAIR_ROSTER,
  push,
  sendFrame,
  settled,
  shiftsIn,
  syncSocket,
  untilAcked,
} from "./sync-helpers";

// Calendars on the wire (spec/sync-protocol.md, Calendars): the User DO
// holds the "" calendar alone so far, and an app of protocol 2 is sent
// nothing of any other.

/** An edit of a calendar's value, as a device sends it. */
const calendarEdit = (
  opId: string,
  id: string,
  calendar: Record<string, unknown> | undefined,
  ms: number
) => ({
  kind: {
    case: "calendar" as const,
    value: { calendar, hlc: clock(ms), id },
  },
  opId,
});

/** Every change up to the Acked of the edits sent, and the Acked. */
const untilAckedWith = async (
  frames: Awaited<ReturnType<typeof device>>["frames"]
): Promise<{ acked: ServerFrame; changes: Change[] }> => {
  const changes: Change[] = [];
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- frames come in order
    const frame = await frames.next();
    if (frame.kind.case === "acked") {
      return { acked: frame, changes };
    }
    changes.push(...changesIn(frame));
  }
};

/**
 * What a fresh device of `protocol` catches up on: each change's kind, and
 * a day's calendar with it.
 */
const caughtUp = async (token: string, protocol: number) => {
  const { frames, socket } = await device(token, 0n, protocol);
  const changes: Change[] = [];
  for (
    let frame = await settled(socket, frames);
    frame.kind.case !== "pong";
    // oxlint-disable-next-line no-await-in-loop -- frames come in order
    frame = await frames.next()
  ) {
    changes.push(...changesIn(frame));
  }
  return changes.map(({ kind }) =>
    kind.case === "day" ? `day of "${kind.value.calendarId}"` : kind.case
  );
};

/**
 * Keeps a day of the calendar "work" in the user's DO as though it had
 * taken it, at the cursor after its head: what an account with calendars
 * of its own will hold.
 */
const keepWorkDay = async (token: string): Promise<void> => {
  const user = env.USERS.getByName(await userIdOf(token));
  await runInDurableObject(user, (_, state) => {
    const { sql } = state.storage;
    const head =
      sql.exec<{ cursor: number }>("select cursor from log_head").toArray()[0]
        ?.cursor ?? 0;
    sql.exec(
      "insert into day_fields (calendar_id, cursor, date, field, hlc_counter, hlc_device, hlc_ms, value) values ('work', ?, '2026-12-01', ?, 0, 'phone', 1000, 'early')",
      head + 1,
      DayField.PATTERN
    );
    sql.exec(
      "insert into log_head (id, cursor) values (1, ?) on conflict (id) do update set cursor = excluded.cursor",
      head + 1
    );
  });
};

describe("calendars on the wire", () => {
  it('takes the "" calendar\'s value and sends it to protocol 3 alone', async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    const old = await device(token, 0n, 2);

    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          calendarEdit(
            "c-1",
            "",
            { blanks: Calendar_Blanks.OFF, name: "シフト" },
            1000
          ),
        ],
      },
    });
    const { changes } = await untilAckedWith(phone.frames);
    expect(changes).toMatchObject([
      {
        kind: {
          case: "calendar",
          value: {
            calendar: { blanks: Calendar_Blanks.OFF, name: "シフト" },
            id: "",
          },
        },
      },
    ]);
    // The app of protocol 2 hears nothing of it, as it happens or after.
    await expect(settled(old.socket, old.frames)).resolves.toMatchObject({
      kind: { case: "pong" },
    });
    await expect(caughtUp(token, 2)).resolves.toStrictEqual([]);
    await expect(caughtUp(token, 3)).resolves.toStrictEqual(["calendar"]);
  });

  it("acknowledges and drops calendars it does not hold, their order and shares", async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          calendarEdit("other", "work", { name: "仕事" }, 1000),
          {
            kind: {
              case: "order",
              value: { hlc: clock(1000), ids: ["", "work"] },
            },
            opId: "order",
          },
          {
            kind: {
              case: "shares",
              value: { calendarIds: [""], groupId: "g", hlc: clock(1000) },
            },
            opId: "shares",
          },
        ],
      },
    });
    const { acked, changes } = await untilAckedWith(phone.frames);
    expect(changes).toStrictEqual([]);
    expect(acked.kind).toMatchObject({
      case: "acked",
      value: { opIds: ["other", "order", "shares"] },
    });
    await expect(caughtUp(token, 3)).resolves.toStrictEqual([]);
  });

  it('corrects the "" calendar deleted, moved or not fitting', async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          calendarEdit("named", "", { name: "シフト" }, 1000),
          // The account's last calendar stays.
          calendarEdit("deleted", "", undefined, 2000),
          calendarEdit("long", "", { name: "あ".repeat(21) }, 3000),
          calendarEdit("blanks", "", { blanks: 9 }, 4000),
          {
            kind: {
              case: "calendar",
              value: {
                calendar: { name: "グループへ" },
                hlc: clock(5000),
                id: "",
                movedToGroup: "g",
              },
            },
            opId: "moved",
          },
        ],
      },
    });
    const { changes } = await untilAckedWith(phone.frames);
    const corrected = {
      calendar: { name: "シフト" },
      hlc: { deviceId: "server" },
      id: "",
      movedToGroup: "",
    };
    expect(changes.map(({ kind }) => kind.value)).toMatchObject([
      { calendar: { name: "シフト" }, hlc: { deviceId: "phone" } },
      corrected,
      corrected,
      corrected,
      corrected,
    ]);
  });

  it('answers the "" calendar deleted before anything of it is kept as one with nothing set', async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: { edits: [calendarEdit("deleted", "", undefined, 1000)] },
    });
    const { changes } = await untilAckedWith(phone.frames);
    expect(changes).toMatchObject([
      {
        kind: {
          case: "calendar",
          value: {
            calendar: { blanks: Calendar_Blanks.UNSPECIFIED, name: "" },
            hlc: { deviceId: "server" },
            id: "",
          },
        },
      },
    ]);
  });

  it("answers an edit of a calendar moved away with it as kept", async () => {
    const token = await signInAnonymously();
    const user = env.USERS.getByName(await userIdOf(token));
    await runInDurableObject(user, (_, state) => {
      const { sql } = state.storage;
      const cursor =
        (sql
          .exec<{ cursor: number }>("select cursor from log_head")
          .toArray()[0]?.cursor ?? 0) + 1;
      sql.exec(
        "insert into calendars (id, cursor, data, hlc_counter, hlc_device, hlc_ms, moved_to_group) values ('', ?, null, 0, 'server', 1000, 'g')",
        cursor
      );
      sql.exec(
        "insert into log_head (id, cursor) values (1, ?) on conflict (id) do update set cursor = excluded.cursor",
        cursor
      );
    });
    const phone = await device(token);
    await phone.frames.next();
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: { edits: [calendarEdit("back", "", { name: "戻す" }, 2000)] },
    });
    const { changes } = await untilAckedWith(phone.frames);
    expect(changes).toMatchObject([
      {
        kind: {
          case: "calendar",
          value: { id: "", movedToGroup: "g" },
        },
      },
    ]);
    const [answer] = changes;
    expect(
      answer?.kind.case === "calendar" ? answer.kind.value.calendar : "none"
    ).toBeUndefined();
  });

  it("acknowledges and drops days, patterns and orders of a calendar it does not hold", async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    const day = edit("day", "2026-12-01", DayField.PATTERN, "early", 1000);
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: {
        edits: [{ ...day, value: { ...day.value, calendarId: "work" } }],
      },
    });
    sendFrame(phone.socket, {
      case: "patternEdits",
      value: {
        edits: [
          {
            kind: {
              case: "order",
              value: { calendarId: "work", hlc: clock(1000), ids: [] },
            },
            opId: "order",
          },
        ],
      },
    });
    sendFrame(phone.socket, {
      case: "repeatOrdersEdits",
      value: {
        edits: [
          {
            opId: "orders",
            orders: { calendarId: "work", hlc: clock(1000), orders: [] },
          },
        ],
      },
    });
    for (const opId of ["day", "order", "orders"]) {
      // oxlint-disable-next-line no-await-in-loop -- one frame after another
      const { acked, changes } = await untilAckedWith(phone.frames);
      expect(changes).toStrictEqual([]);
      expect(acked.kind).toMatchObject({ value: { opIds: [opId] } });
    }
    await expect(caughtUp(token, 3)).resolves.toStrictEqual([]);
  });

  it("sends another calendar's days to protocol 3 alone", async () => {
    const token = await signInAnonymously();
    const phone = await device(token);
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: {
        edits: [edit("own", "2026-12-02", DayField.PATTERN, "night", 1000)],
      },
    });
    await untilAcked(phone.frames);
    await keepWorkDay(token);

    await expect(caughtUp(token, 2)).resolves.toStrictEqual(['day of ""']);
    await expect(caughtUp(token, 3)).resolves.toStrictEqual([
      'day of ""',
      'day of "work"',
    ]);
  });
});

const change = (kind: MessageInitShape<typeof ChangeSchema>["kind"]) =>
  create(ChangeSchema, { kind });

describe("a member's calendar in their groups", () => {
  it('shows the group what the "" calendar\'s blank days mean, to protocol 3 alone', async () => {
    const { groupId, guest, maker, makerId } = await pair();
    const group = await syncSocket(
      `/v1/groups/${groupId}/socket`,
      guest,
      PAIR_ROSTER
    );
    const old = await syncSocket(
      `/v1/groups/${groupId}/socket`,
      guest,
      PAIR_ROSTER,
      2
    );
    const phone = await device(maker);

    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          calendarEdit(
            "c-1",
            "",
            { blanks: Calendar_Blanks.OFF, name: "シフト" },
            1000
          ),
        ],
      },
    });
    await untilAcked(phone.frames);
    await push(makerId);

    const reached = shiftsIn(await group.frames.next());
    expect(reached).toMatchObject([
      {
        cursor: PAIR_ROSTER + 1n,
        kind: {
          case: "memberCalendar",
          value: {
            calendar: { calendar: { blanks: Calendar_Blanks.OFF }, id: "" },
            userId: makerId,
          },
        },
      },
    ]);
    // Its name is its owner's: a field goes to groups only once named.
    const [{ kind }] = reached;
    expect(
      kind.case === "memberCalendar" ? kind.value.calendar?.calendar?.name : "?"
    ).toBe("");
    // An app of protocol 2 reads every blank day as not entered, as ever.
    await expect(settled(old.socket, old.frames)).resolves.toMatchObject({
      kind: { case: "pong" },
    });
  });
});

describe("which changes each protocol reads", () => {
  it("gives protocol 2 the \"\" calendar's values and none of the calendars' own kinds", () => {
    const own = [
      change({ case: "day", value: { calendarId: "" } }),
      change({ case: "memberDay", value: { day: { calendarId: "" } } }),
      change({ case: "memberPattern", value: { pattern: {} } }),
      change({ case: "memberRepeatOrders", value: { orders: {} } }),
      change({ case: "coworker", value: {} }),
    ];
    const others = [
      change({ case: "pattern", value: { calendarId: "work" } }),
      change({ case: "patternOrder", value: { calendarId: "work" } }),
      change({ case: "repeatOrders", value: { calendarId: "work" } }),
      change({ case: "memberDay", value: { day: { calendarId: "work" } } }),
      change({
        case: "memberPattern",
        value: { pattern: { calendarId: "work" } },
      }),
      change({
        case: "memberRepeatOrders",
        value: { orders: { calendarId: "work" } },
      }),
      change({ case: "calendar", value: { id: "" } }),
      change({ case: "calendarOrder", value: {} }),
      change({ case: "calendarShares", value: {} }),
      change({ case: "memberCalendar", value: {} }),
    ];
    expect(own.every((each) => readsChange(2, each))).toBeTruthy();
    expect(others.some((each) => readsChange(2, each))).toBeFalsy();
    expect(
      [...own, ...others].every((each) => readsChange(3, each))
    ).toBeTruthy();
  });
});
