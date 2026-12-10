import { create, toBinary, toJson } from "@bufbuild/protobuf";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { syncLimits } from "@pochical/design/limits";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import {
  Calendar_Blanks,
  CalendarSchema,
  ChangesSchema,
  ClientFrameSchema,
  DayField,
} from "../src/gen/pochical/v1/sync_pb";
import type { Change } from "../src/gen/pochical/v1/sync_pb";
import type { UserDO } from "../src/user-do";
import { call } from "./helpers";
import {
  changesIn,
  clock,
  device,
  edit,
  isNotice,
  pair,
  push,
  sendFrame,
  settled,
  syncSocket,
  untilAcked,
} from "./sync-helpers";

// Which of their calendars a person shows each group
// (spec/sync-protocol.md, Calendars; Group projection): a group holds what
// it is shown and nothing else, on the server and on every device of its
// members, one that was away and one of protocol 2 among them.

type Phone = Awaited<ReturnType<typeof device>>;
type Kind = Parameters<typeof sendFrame>[1];

/** Sends a frame of one edit, `opId`, and waits until it is taken. */
const sent = async (phone: Phone, opId: string, kind: Kind): Promise<void> => {
  sendFrame(phone.socket, kind);
  await untilAcked(phone.frames, opId);
};

let made = 0;
const newOpId = (): string => {
  made += 1;
  return `op-${made}`;
};

/** A calendar made or set, or deleted with no value. */
const setCalendar = async (
  phone: Phone,
  ms: number,
  id: string,
  calendar: Record<string, unknown> | undefined
): Promise<void> => {
  const opId = newOpId();
  await sent(phone, opId, {
    case: "calendarEdits",
    value: {
      edits: [
        {
          kind: { case: "calendar", value: { calendar, hlc: clock(ms), id } },
          opId,
        },
      ],
    },
  });
};

/** The order of the person's calendars. */
const orderCalendars = async (
  phone: Phone,
  ms: number,
  ids: string[]
): Promise<void> => {
  const opId = newOpId();
  await sent(phone, opId, {
    case: "calendarEdits",
    value: {
      edits: [
        { kind: { case: "order", value: { hlc: clock(ms), ids } }, opId },
      ],
    },
  });
};

/** The edit of which calendars a group is shown, each an id alone. */
const sharesEdit = (
  opId: string,
  groupId: string,
  ms: number,
  calendarIds: string[],
  deviceId = "phone"
) => ({
  case: "calendarEdits" as const,
  value: {
    edits: [
      {
        kind: {
          case: "shares" as const,
          value: {
            calendars: calendarIds.map((calendarId) => ({ calendarId })),
            groupId,
            hlc: clock(ms, deviceId),
          },
        },
        opId,
      },
    ],
  },
});

const show = async (
  phone: Phone,
  groupId: string,
  ms: number,
  calendarIds: string[],
  deviceId?: string
): Promise<void> => {
  const opId = newOpId();
  await sent(phone, opId, sharesEdit(opId, groupId, ms, calendarIds, deviceId));
};

/** The same, as it reaches the User DO amid a push (amidPush). */
const showAmid = (
  instance: UserDO,
  socket: WebSocket,
  groupId: string,
  ms: number,
  calendarIds: string[]
): void => {
  const { buffer } = toBinary(
    ClientFrameSchema,
    create(ClientFrameSchema, {
      kind: sharesEdit(newOpId(), groupId, ms, calendarIds),
    })
  ).slice();
  instance.webSocketMessage(socket, buffer);
};

/** A field of a day of a calendar, its pattern unless named. */
const setDay = async (
  phone: Phone,
  ms: number,
  calendarId: string,
  date: string,
  value: string | undefined,
  field = DayField.PATTERN
): Promise<void> => {
  const opId = newOpId();
  const day = edit(opId, date, field, value, ms);
  await sent(phone, opId, {
    case: "dayEdits",
    value: { edits: [{ ...day, value: { ...day.value, calendarId } }] },
  });
};

/**
 * A calendar's pattern, its order in the calendar, a timeline of it and a
 * day of it, with the day's memo.
 */
const fill = async (
  phone: Phone,
  ms: number,
  calendarId: string,
  shift: string
): Promise<void> => {
  const pattern = newOpId();
  await sent(phone, pattern, {
    case: "patternEdits",
    value: {
      edits: [
        {
          kind: {
            case: "order",
            value: { calendarId, hlc: clock(ms), ids: [shift] },
          },
          opId: newOpId(),
        },
        {
          kind: {
            case: "pattern",
            value: {
              calendarId,
              hlc: clock(ms),
              id: shift,
              pattern: {
                color: 1,
                emoji: "🎤",
                icon: "sun",
                name: shift,
                symbol: "あ",
              },
            },
          },
          opId: pattern,
        },
      ],
    },
  });
  const orders = newOpId();
  await sent(phone, orders, {
    case: "repeatOrdersEdits",
    value: {
      edits: [
        {
          opId: orders,
          orders: {
            calendarId,
            hlc: clock(ms),
            orders: [
              { holidayCountry: "JP", sequence: [shift], start: "2027-01-01" },
            ],
          },
        },
      ],
    },
  });
  await setDay(phone, ms, calendarId, "2026-12-01", shift);
  await setDay(phone, ms, calendarId, "2026-12-01", "ひみつ", DayField.NOTE);
};

/** A person's values as a device of the group holds them, by what each is of. */
type Held = {
  shown: string[] | undefined;
  values: Record<string, unknown>;
};

/** Takes a group's change as the apps do: each the value from now on. */
const take = (held: Held, userId: string, { kind }: Change): void => {
  const put = (key: string, value: unknown): void => {
    if (value === undefined) {
      Reflect.deleteProperty(held.values, key);
    } else {
      held.values[key] = value;
    }
  };
  if (kind.case === "member" && kind.value.userId === userId) {
    held.shown = kind.value.shownCalendars?.ids;
  } else if (kind.case === "memberDay") {
    const { day } = kind.value;
    put(`day "${day?.calendarId}" ${day?.date} ${day?.field}`, day?.value);
  } else if (kind.case === "memberPattern") {
    const { pattern } = kind.value;
    put(
      `pattern "${pattern?.calendarId}" ${pattern?.id}`,
      pattern?.pattern?.name
    );
  } else if (kind.case === "memberRepeatOrders") {
    const { orders } = kind.value;
    put(
      `orders "${orders?.calendarId}"`,
      orders?.orders.length === 0
        ? undefined
        : orders?.orders.map(({ sequence }) => sequence)
    );
  } else if (kind.case === "memberCalendar") {
    const { calendar } = kind.value;
    put(
      `calendar "${calendar?.id}"`,
      calendar?.calendar === undefined
        ? undefined
        : toJson(CalendarSchema, calendar.calendar)
    );
  }
};

/**
 * A device of `token`'s in the group, of `protocol`, which keeps what it
 * was sent of `userId` and its cursor, and is away between its catch-ups:
 * each opens a socket from where it left off, and answers what it holds.
 */
const awayDevice = (
  groupId: string,
  token: string,
  userId: string,
  protocol = 3
) => {
  const held: Held = { shown: undefined, values: {} };
  let cursor = 0n;
  return async (): Promise<{ changes: Change[]; held: Held }> => {
    const { frames, socket } = await syncSocket(
      `/v1/groups/${groupId}/socket`,
      token,
      cursor,
      protocol
    );
    const changes: Change[] = [];
    for (
      let frame = await settled(socket, frames);
      frame.kind.case !== "pong";
      // oxlint-disable-next-line no-await-in-loop -- frames come in order
      frame = await frames.next()
    ) {
      changes.push(...changesIn(frame));
    }
    socket.close();
    for (const change of changes) {
      take(held, userId, change);
      ({ cursor } = change);
    }
    return { changes, held };
  };
};

/** What fill() leaves a group of a calendar, with the day's pattern as named. */
const filled = (
  calendarId: string,
  shift: string,
  day: string | undefined = shift
) => ({
  ...(day === undefined
    ? {}
    : { [`day "${calendarId}" 2026-12-01 ${DayField.PATTERN}`]: day }),
  [`orders "${calendarId}"`]: [[shift]],
  [`pattern "${calendarId}" ${shift}`]: shift,
});

const OSHI = {
  blanks: Calendar_Blanks.NONE,
  name: "推し活",
};

/**
 * A group of two whose maker keeps two calendars, "" with 日勤 and "oshi"
 * with ライブ, the group shown "" alone as at first; pushed.
 */
const sharing = async () => {
  const group = await pair();
  const phone = await device(group.maker);
  await fill(phone, 1000, "", "day");
  await setCalendar(phone, 1000, "oshi", {
    ...OSHI,
    planSet: "oshi",
    remind: true,
  });
  await fill(phone, 1000, "oshi", "live");
  await push(group.makerId);
  return { ...group, phone, user: env.USERS.getByName(group.makerId) };
};

const OWN = filled("", "day");
const LIVE = {
  'calendar "oshi"': toJson(CalendarSchema, create(CalendarSchema, OSHI)),
  ...filled("oshi", "live"),
};

/** What the group keeps of a member's calendar, but values cleared. */
const keptOf = async (groupId: string, calendarId: string) =>
  await runInDurableObject(env.GROUPS.getByName(groupId), (_, { storage }) =>
    [
      "select count(*) as n from member_days where calendar_id = ? and value is not null",
      "select count(*) as n from member_patterns where calendar_id = ? and data is not null",
      "select count(*) as n from member_repeat_orders where calendar_id = ? and json_array_length(data, '$.orders') > 0",
      "select count(*) as n from member_calendars where calendar_id = ? and data is not null",
    ].map(
      (counting) =>
        storage.sql.exec<{ n: number }>(counting, calendarId).one().n
    )
  );

/**
 * Runs `meanwhile` once as the next push is on its way to a group: before
 * the group takes it, or after, the answer lost then when asked.
 */
const amidPush = async (
  user: DurableObjectStub<UserDO>,
  meanwhile: (instance: UserDO, socket: WebSocket) => Promise<void> | void,
  { losesAnswer = false } = {}
): Promise<void> => {
  await runInDurableObject(user, (instance, state) => {
    const [socket] = state.getWebSockets();
    if (socket === undefined) {
      throw new Error("no device of theirs is connected");
    }
    const given: unknown = Reflect.get(instance, "env");
    Reflect.set(instance, "env", {
      ...env,
      GROUPS: {
        getByName: (name: string) => {
          const group = env.GROUPS.getByName(name);
          return {
            setBlocks: async (by: string, ids: string[]) => {
              await group.setBlocks(by, ids);
            },
            takeMemberShifts: async (
              userId: string,
              pushed: Uint8Array,
              whole: string[]
            ) => {
              Reflect.set(instance, "env", given);
              if (losesAnswer) {
                await group.takeMemberShifts(userId, pushed, whole);
              }
              await meanwhile(instance, socket);
              if (losesAnswer) {
                throw new Error("the answer was lost");
              }
              await group.takeMemberShifts(userId, pushed, whole);
            },
          };
        },
      },
    });
  });
};

/** A push of a member's values as their User DO makes one. */
const pushOf = (
  changes: NonNullable<MessageInitShape<typeof ChangesSchema>["changes"]>
): Uint8Array =>
  toBinary(ChangesSchema, create(ChangesSchema, { changes: [...changes] }));

const sharesChange = (
  groupId: string,
  asOf: bigint,
  calendarIds: string[]
) => ({
  cursor: asOf,
  kind: {
    case: "calendarShares" as const,
    value: {
      calendars: calendarIds.map((calendarId) => ({
        calendarId,
        notifyChanges: true,
      })),
      groupId,
    },
  },
});

describe("the calendars a group is shown", () => {
  it("are those chosen for it and no others, in the person's order, only what groups see of each", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    const reader = awayDevice(groupId, guest, makerId);
    // With nothing chosen, the "" calendar alone.
    await expect(reader()).resolves.toMatchObject({
      held: { shown: [""], values: OWN },
    });

    await setCalendar(phone, 2000, "secret", { name: "ひみつ" });
    await fill(phone, 2000, "secret", "hush");
    await orderCalendars(phone, 2000, ["oshi", "secret", ""]);
    await show(phone, groupId, 2000, ["", "oshi"]);
    await push(makerId);

    const { held } = await reader();
    expect(held.shown).toStrictEqual(["oshi", ""]);
    // No memo, no plan set or switch, and nothing of "secret".
    expect(held.values).toStrictEqual({ ...OWN, ...LIVE });
    await expect(keptOf(groupId, "secret")).resolves.toStrictEqual([
      0, 0, 0, 0,
    ]);

    // A new order alone reaches the group too.
    await orderCalendars(phone, 3000, ["", "oshi", "secret"]);
    await push(makerId);
    expect((await reader()).held.shown).toStrictEqual(["", "oshi"]);
  });

  it("are each group's own", async () => {
    const { groupId, maker, makerId, phone } = await sharing();
    const created = await call(
      "GroupService/CreateGroup",
      {
        displayName: "さくら",
        mark: { emoji: "🎤" },
        name: "推し活仲間",
        requestId: crypto.randomUUID(),
      },
      maker
    );
    const { groupId: fans }: { groupId: string } = await created.json();
    await show(phone, fans, 2000, ["oshi"]);
    await push(makerId);

    const atFans = await awayDevice(fans, maker, makerId)();
    expect(atFans.held).toStrictEqual({ shown: ["oshi"], values: LIVE });
    const atFirst = await awayDevice(groupId, maker, makerId)();
    expect(atFirst.held.values).toStrictEqual(OWN);
  });

  it("are lost whole once shown no more, on the server and on devices away, of protocol 2 and 3", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    await show(phone, groupId, 2000, ["", "oshi"]);
    await push(makerId);
    const now = awayDevice(groupId, guest, makerId);
    const old = awayDevice(groupId, guest, makerId, 2);
    expect((await now()).held.values).toStrictEqual({ ...OWN, ...LIVE });
    // An app of protocol 2 knows the "" calendar alone.
    expect((await old()).held.values).toStrictEqual(OWN);

    await show(phone, groupId, 3000, ["oshi"]);
    await push(makerId);
    await expect(keptOf(groupId, "")).resolves.toStrictEqual([0, 0, 0, 0]);
    await expect(now()).resolves.toMatchObject({
      held: { shown: ["oshi"] },
    });
    expect((await now()).held.values).toStrictEqual(LIVE);
    expect((await old()).held.values).toStrictEqual({});

    // And none at all: they only look.
    await show(phone, groupId, 4000, []);
    await push(makerId);
    expect((await now()).held).toStrictEqual({ shown: [], values: {} });
    // One that first catches up now has nothing either.
    const fresh = awayDevice(groupId, guest, makerId);
    expect((await fresh()).held).toStrictEqual({ shown: [], values: {} });
  });

  it("come back whole once shown again, though nothing of them is newer, with what changed meanwhile", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    await setDay(phone, 1000, "", "2026-12-02", "day");
    await setDay(phone, 1000, "", "2026-12-03", "day");
    await push(makerId);
    const now = awayDevice(groupId, guest, makerId);
    const old = awayDevice(groupId, guest, makerId, 2);
    const before = (await now()).held.values;
    const had = structuredClone(before);
    await old();

    await show(phone, groupId, 2000, []);
    await push(makerId);
    expect((await now()).held.values).toStrictEqual({});
    expect((await old()).held.values).toStrictEqual({});

    await show(phone, groupId, 3000, [""]);
    await push(makerId);
    expect((await now()).held.values).toStrictEqual(had);
    expect((await old()).held.values).toStrictEqual(had);

    // Again, a day changed and one cleared while it was hidden.
    await show(phone, groupId, 4000, []);
    await push(makerId);
    await setDay(phone, 4500, "", "2026-12-02", "off");
    await setDay(phone, 4500, "", "2026-12-03", undefined);
    await push(makerId);
    await show(phone, groupId, 5000, [""]);
    await push(makerId);
    const changed = {
      ...OWN,
      [`day "" 2026-12-02 ${DayField.PATTERN}`]: "off",
    };
    expect((await now()).held.values).toStrictEqual(changed);
    expect((await old()).held.values).toStrictEqual(changed);
  });

  it("say nothing in the chat as they are shown or hidden, a finish of entering with them", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    const finish = async () => {
      const opId = newOpId();
      await sent(phone, opId, {
        case: "entryFinished",
        value: { finished: { today: "2026-01-01" }, opId },
      });
      await push(makerId);
    };
    await finish();
    const reader = awayDevice(groupId, guest, makerId);
    await reader();
    for (const [ms, calendarIds] of [
      [2000, []],
      [3000, [""]],
      [4000, ["oshi"]],
      [5000, ["oshi", ""]],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop -- one after another
      await show(phone, groupId, ms, [...calendarIds]);
      // oxlint-disable-next-line no-await-in-loop -- one after another
      await finish();
    }
    const { changes, held } = await reader();
    expect(held.values).toStrictEqual({ ...OWN, ...LIVE });
    expect(changes.filter(({ kind }) => kind.case === "chatLine")).toEqual([]);
  });

  it('lose one deleted, and never fall back to the "" calendar for it', async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    await show(phone, groupId, 2000, ["oshi"]);
    await push(makerId);
    const reader = awayDevice(groupId, guest, makerId);
    expect((await reader()).held.values).toStrictEqual(LIVE);
    await setCalendar(phone, 3000, "oshi", undefined);
    await push(makerId);
    expect((await reader()).held).toStrictEqual({ shown: [], values: {} });
  });
});

describe("a choice of calendars for a group", () => {
  it("goes to the person's devices of protocol 3, the newest of two made at once", async () => {
    const { groupId, guest, maker, makerId, phone } = await sharing();
    const tablet = await device(maker);
    await show(phone, groupId, 2000, ["oshi"], "phone");
    await show(tablet, groupId, 1500, [], "tablet");
    await push(makerId);
    expect(
      (await awayDevice(groupId, guest, makerId)()).held.shown
    ).toStrictEqual(["oshi"]);

    const sharesSent = async (protocol: number) => {
      const { frames } = await device(maker, 0n, protocol);
      return changesIn(await frames.next()).flatMap(({ kind }) =>
        kind.case === "calendarShares" ? [kind.value] : []
      );
    };
    await expect(sharesSent(3)).resolves.toMatchObject([
      { calendars: [{ calendarId: "oshi" }], groupId, hlc: clock(2000) },
    ]);
    await expect(sharesSent(2)).resolves.toStrictEqual([]);
  });

  it("is corrected to each calendar once, of those kept", async () => {
    const { groupId, makerId, phone, user } = await sharing();
    const sharesNow = async () =>
      await runInDurableObject(user, (_, { storage }) =>
        storage.sql
          .exec("select data, hlc_device from calendar_shares")
          .toArray()
      );
    await show(phone, groupId, 2000, ["oshi", "gone", "", "oshi"]);
    await expect(sharesNow()).resolves.toStrictEqual([
      {
        data: JSON.stringify({
          calendars: [{ calendarId: "oshi" }, {}],
        }),
        hlc_device: "server",
      },
    ]);
    await push(makerId);

    // As many as an account keeps, and never more.
    const ids = Array.from(
      { length: syncLimits.calendars - 2 },
      (_, at) => `c${at}`
    );
    for (const id of ids) {
      // oxlint-disable-next-line no-await-in-loop -- one after another
      await setCalendar(phone, 3000, id, { name: id });
    }
    await show(phone, groupId, 3000, ["", "oshi", ...ids]);
    const [all] = await sharesNow();
    expect(all?.hlc_device).toBe("phone");
    // An edit with no clock a device stamped is only acknowledged.
    await show(phone, groupId, 9000, [], "server");
    await expect(sharesNow()).resolves.toStrictEqual([all]);
  });

  it("is only acknowledged for a group the person is not in, and dropped with one they leave", async () => {
    const { groupId, guest, inviteCode, maker, makerId, phone, user } =
      await sharing();
    const kept = async (table: string) =>
      await runInDurableObject(user, (_, { storage }) =>
        storage.sql.exec(`select group_id from ${table}`).toArray()
      );
    await show(phone, "elsewhere", 2000, ["oshi"]);
    await expect(kept("calendar_shares")).resolves.toStrictEqual([]);

    await show(phone, groupId, 2000, ["oshi"]);
    await push(makerId);
    const reader = awayDevice(groupId, guest, makerId);
    await reader();
    await call("GroupService/LeaveGroup", { groupId }, maker);
    await expect(kept("calendar_pushes")).resolves.toStrictEqual([]);
    await call(
      "GroupService/JoinGroup",
      { displayName: "さくら", inviteCode },
      maker
    );
    await push(makerId);

    // In again, the group is shown the "" calendar alone, as at first, and
    // every device of theirs hears so, one away throughout among them.
    const back = await reader();
    expect(back.held.shown).toStrictEqual([""]);
    expect(back.held.values).toMatchObject(OWN);
    await expect(keptOf(groupId, "oshi")).resolves.toStrictEqual([0, 0, 0, 0]);
    const { frames } = await device(maker);
    expect(
      changesIn(await frames.next()).flatMap(({ kind }) =>
        kind.case === "calendarShares" ? [kind.value] : []
      )
    ).toMatchObject([
      { calendars: [{ calendarId: "" }], hlc: { deviceId: "server" } },
    ]);
  });
});

describe("a choice of calendars made before the person left", () => {
  it.each([
    { chosen: false, name: "nothing was chosen for" },
    { chosen: true, name: "another was chosen for" },
  ])(
    "loses to the leaving when sent once they are back in a group $name",
    async ({ chosen }) => {
      const { groupId, guest, inviteCode, maker, makerId, phone } =
        await sharing();
      if (chosen) {
        await show(phone, groupId, 2000, []);
        await push(makerId);
      }
      // Made offline, on a clock as a device has it.
      const before = Date.now() - 1000;
      await call("GroupService/LeaveGroup", { groupId }, maker);
      await call(
        "GroupService/JoinGroup",
        { displayName: "さくら", inviteCode },
        maker
      );
      await show(phone, groupId, before, ["", "oshi"]);
      await push(makerId);
      const { held } = await awayDevice(groupId, guest, makerId)();
      expect(held.shown).toStrictEqual([""]);
      expect(held.values).toStrictEqual(OWN);
      // One made since they are back is taken.
      await show(phone, groupId, Date.now() + 1000, ["oshi"]);
      await push(makerId);
      expect(
        (await awayDevice(groupId, guest, makerId)()).held.values
      ).toStrictEqual(LIVE);
    }
  );
});

describe("a push and a choice of calendars that cross", () => {
  it("leave the same, an edit and the choice in either order", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    const reader = awayDevice(groupId, guest, makerId);
    // Shown, then changed, in one push; then changed and hidden in one.
    await show(phone, groupId, 2000, ["", "oshi"]);
    await setDay(phone, 2500, "oshi", "2026-12-01", "late");
    await push(makerId);
    expect((await reader()).held.values).toStrictEqual({
      ...OWN,
      'calendar "oshi"': LIVE['calendar "oshi"'],
      ...filled("oshi", "live", "late"),
    });
    await setDay(phone, 3000, "oshi", "2026-12-01", "live");
    await show(phone, groupId, 3500, [""]);
    await push(makerId);
    expect((await reader()).held.values).toStrictEqual(OWN);
    // Changed, then shown.
    await setDay(phone, 4000, "oshi", "2026-12-01", "late");
    await show(phone, groupId, 4500, ["oshi"]);
    await push(makerId);
    expect((await reader()).held.values).toStrictEqual({
      'calendar "oshi"': LIVE['calendar "oshi"'],
      ...filled("oshi", "live", "late"),
    });
  });

  it("keep nothing of a calendar hidden before a push of it arrives, or comes again", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    await show(phone, groupId, 2000, ["", "oshi"]);
    await push(makerId);
    await show(phone, groupId, 3000, [""]);
    await push(makerId);
    const reader = awayDevice(groupId, guest, makerId);
    const { held } = await reader();
    expect(held.values).toStrictEqual(OWN);

    // The push that showed it, come late: as of a cursor long past.
    const group = env.GROUPS.getByName(groupId);
    const late = pushOf([
      sharesChange(groupId, 1n, ["", "oshi"]),
      {
        kind: {
          case: "day",
          value: {
            calendarId: "oshi",
            date: "2026-12-01",
            field: DayField.PATTERN,
            hlc: clock(1000),
            value: "live",
          },
        },
      },
      {
        kind: {
          case: "calendar",
          value: { calendar: OSHI, hlc: clock(1000), id: "oshi" },
        },
      },
    ]);
    await group.takeMemberShifts(makerId, late, ["oshi"]);
    await group.takeMemberShifts(makerId, late, ["oshi"]);
    const after = await reader();
    expect(after.changes).toStrictEqual([]);
    expect(after.held.shown).toStrictEqual([""]);
  });

  it("bring a calendar whole when it is shown as another push is on its way", async () => {
    const { groupId, guest, makerId, phone, user } = await sharing();
    await amidPush(user, (instance, socket) => {
      showAmid(instance, socket, groupId, 2000, ["", "oshi"]);
    });
    await setDay(phone, 2000, "", "2026-12-05", "day");
    await push(makerId);
    await push(makerId);
    expect(
      (await awayDevice(groupId, guest, makerId)()).held.values
    ).toMatchObject(LIVE);
  });

  it("bring a calendar whole when it was hidden and shown again before a push whose answer was lost came again", async () => {
    const { groupId, guest, makerId, phone, user } = await sharing();
    await show(phone, groupId, 2000, ["", "oshi"]);
    await push(makerId);
    const reader = awayDevice(groupId, guest, makerId);
    const had = structuredClone((await reader()).held.values);

    await amidPush(
      user,
      (instance, socket) => {
        showAmid(instance, socket, groupId, 4000, ["", "oshi"]);
      },
      { losesAnswer: true }
    );
    await show(phone, groupId, 3000, [""]);
    await push(makerId);
    await push(makerId);
    const { held } = await reader();
    expect(held.shown).toStrictEqual(["", "oshi"]);
    expect(held.values).toStrictEqual(had);
    // Hidden and shown again before any push: the group never hears.
    await show(phone, groupId, 5000, [""]);
    await show(phone, groupId, 6000, ["", "oshi"]);
    await push(makerId);
    expect((await reader()).held.values).toStrictEqual(had);
  });

  it("give everything to a group joined again as a push to it was on its way", async () => {
    const { groupId, guest, maker, makerId, inviteCode, phone, user } =
      await sharing();
    await amidPush(user, async () => {
      await call("GroupService/LeaveGroup", { groupId }, maker);
      await call(
        "GroupService/JoinGroup",
        { displayName: "さくら", inviteCode },
        maker
      );
    });
    await setDay(phone, 2000, "", "2026-12-05", "day");
    await push(makerId);
    await push(makerId);
    expect(
      (await awayDevice(groupId, guest, makerId)()).held.values
    ).toStrictEqual({
      ...OWN,
      [`day "" 2026-12-05 ${DayField.PATTERN}`]: "day",
    });
  });
});

describe("a member whose calendars change", () => {
  it("is sent to the group only when what it shows does", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    const reader = awayDevice(groupId, guest, makerId);
    await reader();
    // Another calendar's value, not shown, and the "" calendar's switch.
    await setCalendar(phone, 2000, "oshi", { ...OSHI, name: "ライブ" });
    await push(makerId);
    const { changes } = await reader();
    expect(changes.filter(({ kind }) => !isNotice(kind))).toStrictEqual([]);
  });
});
