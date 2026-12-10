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
  CalendarValueSchema,
  ClientFrameSchema,
  DayField,
  DayValueSchema,
  PatternValueSchema,
  RepeatOrdersSchema,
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
  );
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

const put = ({ values }: Held, key: string, value: unknown): void => {
  if (value === undefined) {
    Reflect.deleteProperty(values, key);
  } else {
    values[key] = value;
  }
};

/** Takes a group's change as the apps do: each the value from now on. */
const take = (held: Held, userId: string, { kind }: Change): void => {
  if (kind.case === "member" && kind.value.userId === userId) {
    held.shown = kind.value.shownCalendars?.ids;
  } else if (kind.case === "memberDay") {
    const { day = create(DayValueSchema) } = kind.value;
    put(held, `day "${day.calendarId}" ${day.date} ${day.field}`, day.value);
  } else if (kind.case === "memberPattern") {
    const { pattern = create(PatternValueSchema) } = kind.value;
    put(
      held,
      `pattern "${pattern.calendarId}" ${pattern.id}`,
      pattern.pattern?.name
    );
  } else if (kind.case === "memberRepeatOrders") {
    const { orders = create(RepeatOrdersSchema) } = kind.value;
    put(
      held,
      `orders "${orders.calendarId}"`,
      orders.orders.length === 0
        ? undefined
        : orders.orders.map(({ sequence }) => sequence)
    );
  } else if (kind.case === "memberCalendar") {
    const { calendar = create(CalendarValueSchema) } = kind.value;
    put(
      held,
      `calendar "${calendar.id}"`,
      calendar.calendar && toJson(CalendarSchema, calendar.calendar)
    );
  }
};

/**
 * A device of `token`'s in the group, of `protocol`, which keeps what it
 * was sent of `userId` and its cursor, and is away between its catch-ups:
 * each opens a socket from where it left off. `catchUp` answers what it
 * was sent, `holds` what it has then.
 */
const awayDevice = (
  groupId: string,
  token: string,
  userId: string,
  protocol = 3
) => {
  const held: Held = { shown: undefined, values: {} };
  let cursor = 0n;
  const catchUp = async (): Promise<Change[]> => {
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
    return changes;
  };
  const holds = async (): Promise<Held> => {
    await catchUp();
    return structuredClone(held);
  };
  return { catchUp, holds };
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
  return {
    ...group,
    phone,
    /** The maker out of the group, and in it again. */
    rejoin: async () => {
      await call(
        "GroupService/LeaveGroup",
        { groupId: group.groupId },
        group.maker
      );
      await call(
        "GroupService/JoinGroup",
        { displayName: "さくら", inviteCode: group.inviteCode },
        group.maker
      );
    },
    /** Which calendars the group is shown, pushed. */
    share: async (ms: number, calendarIds: string[]) => {
      await show(phone, group.groupId, ms, calendarIds);
      await push(group.makerId);
    },
    user: env.USERS.getByName(group.makerId),
  };
};

const OWN = filled("", "day");
const LIVE = {
  'calendar "oshi"': toJson(CalendarSchema, create(CalendarSchema, OSHI)),
  ...filled("oshi", "live"),
};

/** Every calendar's values at once, as a group shown both holds them. */
const BOTH = { ...OWN, ...LIVE };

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

/** The shares a fresh device of `token`'s, of `protocol`, is sent. */
const sharesSent = async (token: string, protocol = 3) => {
  const { frames } = await device(token, 0n, protocol);
  return changesIn(await frames.next()).flatMap(({ kind }) =>
    kind.case === "calendarShares" ? [kind.value] : []
  );
};

/** What each group is shown, as the User DO keeps it. */
const sharesKept = async (user: DurableObjectStub<UserDO>) =>
  await runInDurableObject(user, (_, { storage }) =>
    storage.sql.exec("select data, hlc_device from calendar_shares").toArray()
  );

describe("the calendars a group is shown", () => {
  it('are the "" calendar alone with nothing chosen', async () => {
    const { groupId, guest, makerId } = await sharing();
    await expect(
      awayDevice(groupId, guest, makerId).holds()
    ).resolves.toStrictEqual({ shown: [""], values: OWN });
  });

  it("are those chosen for it and no others, in the person's order, only what groups see of each", async () => {
    const { groupId, guest, makerId, phone, share } = await sharing();
    await setCalendar(phone, 2000, "secret", { name: "ひみつ" });
    await fill(phone, 2000, "secret", "hush");
    await orderCalendars(phone, 2000, ["oshi", "secret", ""]);
    await share(2000, ["", "oshi"]);

    // No memo, no plan set or switch, and nothing of "secret".
    await expect(
      awayDevice(groupId, guest, makerId).holds()
    ).resolves.toStrictEqual({ shown: ["oshi", ""], values: BOTH });
    await expect(keptOf(groupId, "secret")).resolves.toStrictEqual([
      0, 0, 0, 0,
    ]);
  });

  it("follow a new order, though nothing else of them changed", async () => {
    const { groupId, guest, makerId, phone, share } = await sharing();
    await orderCalendars(phone, 2000, ["oshi", ""]);
    await share(2000, ["", "oshi"]);
    const reader = awayDevice(groupId, guest, makerId);
    await expect(reader.holds()).resolves.toMatchObject({
      shown: ["oshi", ""],
    });
    await orderCalendars(phone, 3000, ["", "oshi"]);
    await push(makerId);
    await expect(reader.holds()).resolves.toMatchObject({
      shown: ["", "oshi"],
    });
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

    await expect(
      awayDevice(fans, maker, makerId).holds()
    ).resolves.toStrictEqual({ shown: ["oshi"], values: LIVE });
    await expect(
      awayDevice(groupId, maker, makerId).holds()
    ).resolves.toStrictEqual({ shown: [""], values: OWN });
  });

  it("are lost whole once shown no more, on the server and on a device away", async () => {
    const { groupId, guest, makerId, share } = await sharing();
    await share(2000, ["", "oshi"]);
    const reader = awayDevice(groupId, guest, makerId);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: ["", "oshi"],
      values: BOTH,
    });

    await share(3000, ["oshi"]);
    await expect(keptOf(groupId, "")).resolves.toStrictEqual([0, 0, 0, 0]);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: ["oshi"],
      values: LIVE,
    });
  });

  it('are lost on a device of protocol 2 too, which knows the "" calendar alone', async () => {
    const { groupId, guest, makerId, share } = await sharing();
    await share(2000, ["", "oshi"]);
    const old = awayDevice(groupId, guest, makerId, 2);
    const before = await old.holds();
    expect(before.values).toStrictEqual(OWN);

    await share(3000, ["oshi"]);
    const after = await old.holds();
    expect(after.values).toStrictEqual({});
  });

  it("may be none, for a device that had them and one that first catches up", async () => {
    const { groupId, guest, makerId, share } = await sharing();
    const reader = awayDevice(groupId, guest, makerId);
    await reader.catchUp();
    await share(2000, []);
    const none = { shown: [], values: {} };
    await expect(reader.holds()).resolves.toStrictEqual(none);
    await expect(
      awayDevice(groupId, guest, makerId).holds()
    ).resolves.toStrictEqual(none);
  });

  it.each([2, 3])(
    "come back whole once shown again, though nothing of them is newer, on protocol %i",
    async (protocol) => {
      const { groupId, guest, makerId, share } = await sharing();
      const reader = awayDevice(groupId, guest, makerId, protocol);
      const had = await reader.holds();
      expect(had.values).toStrictEqual(OWN);

      await share(2000, []);
      const hidden = await reader.holds();
      expect(hidden.values).toStrictEqual({});

      await share(3000, [""]);
      await expect(reader.holds()).resolves.toStrictEqual(had);
    }
  );

  it.each([2, 3])(
    "come back with what changed while they were hidden, on protocol %i",
    async (protocol) => {
      const { groupId, guest, makerId, phone, share } = await sharing();
      await setDay(phone, 1000, "", "2026-12-02", "day");
      await setDay(phone, 1000, "", "2026-12-03", "day");
      await push(makerId);
      const reader = awayDevice(groupId, guest, makerId, protocol);
      await reader.catchUp();

      await share(2000, []);
      await setDay(phone, 2500, "", "2026-12-02", "off");
      await setDay(phone, 2500, "", "2026-12-03", undefined);
      await push(makerId);
      await share(3000, [""]);
      const { values } = await reader.holds();
      expect(values).toStrictEqual({
        ...OWN,
        [`day "" 2026-12-02 ${DayField.PATTERN}`]: "off",
      });
    }
  );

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
    await reader.catchUp();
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
    const changes = await reader.catchUp();
    expect(
      changes.filter(({ kind }) => kind.case === "chatLine")
    ).toStrictEqual([]);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: ["", "oshi"],
      values: BOTH,
    });
  });

  it('lose one deleted, and never fall back to the "" calendar for it', async () => {
    const { groupId, guest, makerId, phone, share } = await sharing();
    await share(2000, ["oshi"]);
    const reader = awayDevice(groupId, guest, makerId);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: ["oshi"],
      values: LIVE,
    });
    await setCalendar(phone, 3000, "oshi", undefined);
    await push(makerId);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: [],
      values: {},
    });
  });

  it("send the group nothing when only what it is not shown changes", async () => {
    const { groupId, guest, makerId, phone } = await sharing();
    const reader = awayDevice(groupId, guest, makerId);
    await reader.catchUp();
    await setCalendar(phone, 2000, "oshi", { ...OSHI, name: "ライブ" });
    await push(makerId);
    const changes = await reader.catchUp();
    expect(changes.filter(({ kind }) => !isNotice(kind))).toStrictEqual([]);
  });
});

describe("a choice of calendars for a group", () => {
  it("is the newest of two devices' made at once", async () => {
    const { groupId, guest, maker, makerId, phone } = await sharing();
    const tablet = await device(maker);
    await show(phone, groupId, 2000, ["oshi"], "phone");
    await show(tablet, groupId, 1500, [], "tablet");
    await push(makerId);
    await expect(
      awayDevice(groupId, guest, makerId).holds()
    ).resolves.toStrictEqual({ shown: ["oshi"], values: LIVE });
  });

  it("goes to the person's devices of protocol 3 alone", async () => {
    const { groupId, maker, share } = await sharing();
    await share(2000, ["oshi"]);
    await expect(sharesSent(maker, 3)).resolves.toMatchObject([
      { calendars: [{ calendarId: "oshi" }], groupId, hlc: clock(2000) },
    ]);
    await expect(sharesSent(maker, 2)).resolves.toStrictEqual([]);
  });

  it("is corrected to each calendar once, of those kept", async () => {
    const { share, user } = await sharing();
    await share(2000, ["oshi", "gone", "", "oshi"]);
    await expect(sharesKept(user)).resolves.toStrictEqual([
      {
        data: JSON.stringify({ calendars: [{ calendarId: "oshi" }, {}] }),
        hlc_device: "server",
      },
    ]);
  });

  it("may name as many calendars as an account keeps", async () => {
    const { phone, share, user } = await sharing();
    const ids = Array.from(
      { length: syncLimits.calendars - 2 },
      (_, at) => `c${at}`
    );
    for (const id of ids) {
      // oxlint-disable-next-line no-await-in-loop -- one after another
      await setCalendar(phone, 2000, id, { name: id });
    }
    await share(2000, ["", "oshi", ...ids]);
    await expect(sharesKept(user)).resolves.toMatchObject([
      { hlc_device: "phone" },
    ]);
  });

  it("is only acknowledged with a clock no device stamped", async () => {
    const { groupId, phone, share, user } = await sharing();
    await share(2000, ["oshi"]);
    const kept = await sharesKept(user);
    await show(phone, groupId, 9000, [], "server");
    await expect(sharesKept(user)).resolves.toStrictEqual(kept);
  });

  it("is only acknowledged for a group the person is not in", async () => {
    const { phone, user } = await sharing();
    await show(phone, "elsewhere", 2000, ["oshi"]);
    await expect(sharesKept(user)).resolves.toStrictEqual([]);
  });
});

describe("a group the person left and is in again", () => {
  it('is shown the "" calendar alone, as at first', async () => {
    const { groupId, guest, makerId, rejoin, share } = await sharing();
    await share(2000, ["oshi"]);
    const reader = awayDevice(groupId, guest, makerId);
    await reader.catchUp();
    await rejoin();
    await push(makerId);
    await expect(reader.holds()).resolves.toMatchObject({
      shown: [""],
      values: OWN,
    });
    await expect(keptOf(groupId, "oshi")).resolves.toStrictEqual([0, 0, 0, 0]);
  });

  it("has every device of theirs hear so, one away throughout among them", async () => {
    const { groupId, maker, rejoin, share } = await sharing();
    await share(2000, ["oshi"]);
    await rejoin();
    await expect(sharesSent(maker)).resolves.toMatchObject([
      {
        calendars: [{ calendarId: "" }],
        groupId,
        hlc: { deviceId: "server" },
      },
    ]);
  });

  it("is owed no calendar that was still to go to it whole", async () => {
    const { groupId, maker, phone, user } = await sharing();
    await amidPush(user, () => {
      throw new Error("unreachable");
    });
    await show(phone, groupId, 2000, ["oshi"]);
    const owed = async () =>
      await runInDurableObject(user, (_, { storage }) =>
        storage.sql.exec("select calendar_id from calendar_pushes").toArray()
      );
    await expect(owed()).resolves.toStrictEqual([{ calendar_id: "oshi" }]);
    await call("GroupService/LeaveGroup", { groupId }, maker);
    await expect(owed()).resolves.toStrictEqual([]);
  });

  it.each([
    { chosen: false, name: "nothing was chosen for" },
    { chosen: true, name: "another was chosen for" },
  ])(
    "takes no choice made before the leaving and sent after, one $name",
    async ({ chosen }) => {
      const { groupId, guest, makerId, rejoin, share } = await sharing();
      if (chosen) {
        await share(2000, []);
      }
      // Made offline, on a clock as a device has it.
      const before = Date.now() - 1000;
      await rejoin();
      await share(before, ["", "oshi"]);
      await expect(
        awayDevice(groupId, guest, makerId).holds()
      ).resolves.toStrictEqual({ shown: [""], values: OWN });
      // One made since they are back is taken.
      await share(Date.now() + 1000, ["oshi"]);
      await expect(
        awayDevice(groupId, guest, makerId).holds()
      ).resolves.toStrictEqual({ shown: ["oshi"], values: LIVE });
    }
  );
});

describe("a push and a choice of calendars that cross", () => {
  const LATE = { ...LIVE, ...filled("oshi", "live", "late") };

  it("leave the same, an edit and the choice in either order", async () => {
    const { groupId, guest, makerId, phone, share } = await sharing();
    const reader = awayDevice(groupId, guest, makerId);
    // Shown, then changed, in one push; then changed and hidden in one.
    await show(phone, groupId, 2000, ["", "oshi"]);
    await setDay(phone, 2500, "oshi", "2026-12-01", "late");
    await push(makerId);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: ["", "oshi"],
      values: { ...OWN, ...LATE },
    });
    await setDay(phone, 3000, "oshi", "2026-12-01", "live");
    await share(3500, [""]);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: [""],
      values: OWN,
    });
    // Changed, then shown.
    await setDay(phone, 4000, "oshi", "2026-12-01", "late");
    await share(4500, ["oshi"]);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: ["oshi"],
      values: LATE,
    });
  });

  it("keep nothing of a calendar hidden before a push of it arrives, or comes again", async () => {
    const { groupId, guest, makerId, share } = await sharing();
    await share(2000, ["", "oshi"]);
    await share(3000, [""]);
    const reader = awayDevice(groupId, guest, makerId);
    const held = { shown: [""], values: OWN };
    await expect(reader.holds()).resolves.toStrictEqual(held);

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
    await expect(reader.catchUp()).resolves.toStrictEqual([]);
    await expect(reader.holds()).resolves.toStrictEqual(held);
  });

  it("bring a calendar whole when it is shown as another push is on its way", async () => {
    const { groupId, guest, makerId, phone, user } = await sharing();
    await amidPush(user, (instance, socket) => {
      showAmid(instance, socket, groupId, 2000, ["", "oshi"]);
    });
    await setDay(phone, 2000, "", "2026-12-05", "day");
    await push(makerId);
    await push(makerId);
    await expect(
      awayDevice(groupId, guest, makerId).holds()
    ).resolves.toMatchObject({ shown: ["", "oshi"], values: LIVE });
  });

  it("bring a calendar whole when it was hidden and shown again before a push whose answer was lost came again", async () => {
    const { groupId, guest, makerId, phone, share, user } = await sharing();
    await share(2000, ["", "oshi"]);
    const reader = awayDevice(groupId, guest, makerId);
    const had = await reader.holds();
    expect(had.values).toStrictEqual(BOTH);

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
    await expect(reader.holds()).resolves.toStrictEqual(had);
  });

  it("leave a calendar hidden and shown again before any push as it was", async () => {
    const { groupId, guest, makerId, phone, share } = await sharing();
    await share(2000, ["", "oshi"]);
    const reader = awayDevice(groupId, guest, makerId);
    await reader.catchUp();
    await show(phone, groupId, 3000, [""]);
    await share(4000, ["", "oshi"]);
    await expect(reader.holds()).resolves.toStrictEqual({
      shown: ["", "oshi"],
      values: BOTH,
    });
  });

  it("give everything to a group joined again as a push to it was on its way", async () => {
    const { groupId, guest, makerId, phone, rejoin, user } = await sharing();
    await amidPush(user, rejoin);
    await setDay(phone, 2000, "", "2026-12-05", "day");
    await push(makerId);
    await push(makerId);
    await expect(
      awayDevice(groupId, guest, makerId).holds()
    ).resolves.toStrictEqual({
      shown: [""],
      values: { ...OWN, [`day "" 2026-12-05 ${DayField.PATTERN}`]: "day" },
    });
  });
});
