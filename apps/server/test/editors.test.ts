import { create, toBinary } from "@bufbuild/protobuf";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { EditorEditsSchema } from "../src/gen/pochical/v1/sync_pb";
import {
  ChangesSchema,
  DayField,
  RefusedSend_Reason,
} from "../src/gen/pochical/v1/sync_pb";
import { UserDO } from "../src/user-do";
import editorsNeed from "../src/user-do-migrations/0034_editors_need.sql";
import { call, signInAnonymously, userIdOf } from "./helpers";
import {
  changesIn,
  clock,
  device,
  pair,
  push,
  sendFrame,
  syncSocket,
  untilAcked,
} from "./sync-helpers";

// Someone else's calendar edited in a group (spec/sync-protocol.md,
// Editors): by whom its owner picks there and no one else, taken by the
// owner's own DO, so it reaches their devices and every group as their own
// edits do, and said in the chat by who made it.

const DAY = "2030-04-01";
const TODAY = "2030-03-30";

type Edits = NonNullable<MessageInitShape<typeof EditorEditsSchema>["kind"]>;
type Calendars = {
  calendarId: string;
  editors?: {
    everyone?: boolean;
    people?: { joinedAtMs: bigint; userId: string }[];
  };
  notifyChanges?: boolean;
}[];

const pattern = (id: string, name: string, calendarId = "", ms = 1) => ({
  kind: {
    case: "pattern" as const,
    value: {
      calendarId,
      hlc: clock(ms),
      id,
      pattern: { emoji: "☀️", icon: "sun", name, symbol: "日" },
    },
  },
  opId: `p-${id}-${ms}`,
});

const dayEdit = (
  value: string | undefined,
  ms: number,
  more: { calendarId?: string; date?: string; field?: DayField } = {}
) => ({
  opId: `d-${ms}`,
  value: {
    date: DAY,
    field: DayField.PATTERN,
    hlc: clock(ms, "manager"),
    value,
    ...more,
  },
});

const days = (...edits: ReturnType<typeof dayEdit>[]): Edits => ({
  case: "dayEdits",
  value: { edits },
});

/** A group of two, the maker with 日勤 and 休み, the guest at its socket. */
const workplace = async () => {
  const group = await pair();
  const guestId = await userIdOf(group.guest);
  const phone = await device(group.maker);
  sendFrame(phone.socket, {
    case: "patternEdits",
    value: {
      edits: [
        pattern("day", "日勤"),
        pattern("off", "休み"),
        {
          kind: {
            case: "order",
            value: { hlc: clock(1), ids: ["off", "day"] },
          },
          opId: "order",
        },
      ],
    },
  });
  await untilAcked(phone.frames, "order");
  await push(group.makerId);
  let ms = 100;
  /** How the group is shown the maker's calendars, pushed to it. */
  const show = async (calendars: Calendars, groupId = group.groupId) => {
    ms += 1;
    const opId = `s-${ms}`;
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: {
              case: "shares",
              value: { calendars, groupId, hlc: clock(ms) },
            },
            opId,
          },
        ],
      },
    });
    const acked = await untilAcked(phone.frames, opId);
    await push(group.makerId);
    return acked;
  };
  return { ...group, guestId, phone, show };
};

/** Everything a member's device has of the group, caught up afresh. */
const heldBy = async (groupId: string, token: string) => {
  const { frames, socket } = await syncSocket(
    `/v1/groups/${groupId}/socket`,
    token
  );
  const changes = changesIn(await frames.next());
  return { changes, frames, socket };
};

const joiningOf = async (groupId: string, token: string, userId: string) => {
  const { changes } = await heldBy(groupId, token);
  const member = changes
    .map(({ kind }) => (kind.case === "member" ? kind.value : undefined))
    .find((one) => one?.userId === userId);
  return member?.joinedAtMs ?? 0n;
};

/** Sends an editor's frame, giving what came of it: its ack, and changes. */
const pass = async (
  at: Awaited<ReturnType<typeof heldBy>>,
  ownerId: string,
  kind: Edits,
  opId: string,
  calendarId = ""
) => {
  sendFrame(at.socket, {
    case: "editorEdits",
    value: { calendarId, kind, ownerId },
  });
  const changes = [];
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- one frame after another
    const frame = await at.frames.next();
    if (frame.kind.case === "acked" && frame.kind.value.opIds.includes(opId)) {
      return { changes, refused: frame.kind.value.refused };
    }
    changes.push(...changesIn(frame));
  }
};

const REFUSED = [{ opId: "d-1000", reason: RefusedSend_Reason.NOT_AN_EDITOR }];

describe("a calendar's editors in a group", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("are said to its members, with the patterns' order for them to enter by", async () => {
    const { groupId, guest, makerId, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const { changes } = await heldBy(groupId, guest);
    expect(
      changes.find(
        ({ kind }) => kind.case === "member" && kind.value.userId === makerId
      )?.kind.value
    ).toMatchObject({
      editedCalendars: [{ calendarId: "", editors: { everyone: true } }],
      shownCalendars: { ids: [""] },
    });
    expect(
      changes.find(({ kind }) => kind.case === "memberPatternOrder")?.kind.value
    ).toMatchObject({ order: { ids: ["off", "day"] }, userId: makerId });
  });

  it("may be everyone: what they change reaches the group and its owner's devices", async () => {
    const { groupId, guest, makerId, phone, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    const { changes, refused } = await pass(
      at,
      makerId,
      days(dayEdit("day", 1000)),
      "d-1000"
    );
    expect(refused).toStrictEqual([]);
    expect(changes).toMatchObject([
      {
        kind: {
          case: "memberDay",
          value: { day: { date: DAY, value: "day" }, userId: makerId },
        },
      },
    ]);
    expect(changesIn(await phone.frames.next())).toMatchObject([
      { kind: { case: "day", value: { date: DAY, value: "day" } } },
    ]);
    // The push its owner's DO makes of it after changes nothing more.
    await push(makerId);
    sendFrame(at.socket, { case: "ping", value: { nonce: 1 } });
    await expect(at.frames.next()).resolves.toMatchObject({
      kind: { case: "pong" },
    });
  });

  it("change its patterns and repeating orders too", async () => {
    const { groupId, guest, makerId, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    const made = await pass(
      at,
      makerId,
      {
        case: "patternEdits",
        value: { edits: [pattern("late", "遅番", "", 1000)] },
      },
      "p-late-1000"
    );
    expect(made.changes).toMatchObject([
      { kind: { case: "memberPattern", value: { pattern: { id: "late" } } } },
    ]);
    const repeated = await pass(
      at,
      makerId,
      {
        case: "repeatOrdersEdits",
        value: {
          edits: [
            {
              opId: "o",
              orders: {
                hlc: clock(1001),
                orders: [
                  { holidayCountry: "JP", sequence: ["late"], start: DAY },
                ],
              },
            },
          ],
        },
      },
      "o"
    );
    expect(repeated.changes).toMatchObject([
      { kind: { case: "memberRepeatOrders" } },
    ]);
  });

  it("never read or write a day's memo or people, nor another calendar", async () => {
    const { groupId, guest, makerId, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    for (const [at_, more] of [
      { field: DayField.NOTE },
      { field: DayField.PEOPLE },
      { calendarId: "other" },
    ].entries()) {
      const ms = 1000 + at_;
      // oxlint-disable-next-line no-await-in-loop -- one after another
      const { changes, refused } = await pass(
        at,
        makerId,
        days(dayEdit("x", ms, more)),
        `d-${ms}`
      );
      expect({ changes, refused }).toStrictEqual({ changes: [], refused: [] });
    }
  });

  it("are no one until picked, and no one else once someone is", async () => {
    const { groupId, guest, inviteCode, makerId, guestId, show } =
      await workplace();
    const at = await heldBy(groupId, guest);
    const edit = days(dayEdit("day", 1000));
    const before = await pass(at, makerId, edit, "d-1000");
    expect(before).toMatchObject({ changes: [], refused: REFUSED });

    const third = await signInAnonymously();
    await call(
      "GroupService/JoinGroup",
      { displayName: "C", inviteCode },
      third
    );
    const joinedAtMs = await joiningOf(groupId, guest, guestId);
    await show([
      {
        calendarId: "",
        editors: { people: [{ joinedAtMs, userId: guestId }] },
      },
    ]);
    const other = await heldBy(groupId, third);
    await expect(pass(other, makerId, edit, "d-1000")).resolves.toMatchObject({
      refused: REFUSED,
    });
    const picked = await heldBy(groupId, guest);
    await expect(pass(picked, makerId, edit, "d-1000")).resolves.toMatchObject({
      refused: [],
    });
  });

  it("are so no more once they leave, though they come back, or the calendar is shown no more", async () => {
    const { groupId, guest, guestId, inviteCode, makerId, show } =
      await workplace();
    const joinedAtMs = await joiningOf(groupId, guest, guestId);
    const people = [{ joinedAtMs, userId: guestId }];
    await show([{ calendarId: "", editors: { people } }]);
    await call("GroupService/LeaveGroup", { groupId }, guest);
    await call(
      "GroupService/JoinGroup",
      { displayName: "ゆうき", inviteCode },
      guest
    );
    const edit = days(dayEdit("day", 1000));
    const back = await heldBy(groupId, guest);
    await expect(pass(back, makerId, edit, "d-1000")).resolves.toMatchObject({
      refused: REFUSED,
    });
    await show([{ calendarId: "", editors: { everyone: true } }]);
    await show([]);
    await expect(pass(back, makerId, edit, "d-1000")).resolves.toMatchObject({
      refused: REFUSED,
    });
  });

  it("are kept as each person once, and everyone with no one picked", async () => {
    const { maker, show } = await workplace();
    const person = { joinedAtMs: 1n, userId: "a" };
    await show([{ calendarId: "", editors: { people: [person, person] } }]);
    const sharesOf = async () => {
      const { frames } = await device(maker);
      return changesIn(await frames.next())
        .map(({ kind }) => kind)
        .filter((kind) => kind.case === "calendarShares")
        .flatMap((kind) => kind.value.calendars);
    };
    const [once] = await sharesOf();
    expect(once?.editors?.people).toMatchObject([person]);
    await show([
      { calendarId: "", editors: { everyone: true, people: [person] } },
    ]);
    const [all] = await sharesOf();
    expect(all?.editors).toMatchObject({ everyone: true, people: [] });
  });

  it("send again what the owner's DO could not be asked", async () => {
    const { groupId, guest, makerId, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    vi.spyOn(console, "error").mockReturnValue();
    vi.spyOn(UserDO.prototype, "takeEditorEdits").mockImplementationOnce(() => {
      throw new Error("out of reach");
    });
    const { promise: closed, resolve } = Promise.withResolvers<number>();
    at.socket.addEventListener("close", ({ code }) => {
      resolve(code);
    });
    sendFrame(at.socket, {
      case: "editorEdits",
      value: {
        calendarId: "",
        kind: days(dayEdit("day", 1000)),
        ownerId: makerId,
      },
    });
    await expect(closed).resolves.toBe(1011);
    const again = await heldBy(groupId, guest);
    await expect(
      pass(again, makerId, days(dayEdit("day", 1000)), "d-1000")
    ).resolves.toMatchObject({ refused: [] });
  });
});

/** The group's lines of shifts changed, who wrote each and whose days. */
const linesOf = async (groupId: string, token: string) => {
  const { changes } = await heldBy(groupId, token);
  return changes.flatMap(({ kind }) =>
    kind.case === "chatLine" && kind.value.content?.kind.case === "shifts"
      ? [
          {
            by: kind.value.authorId,
            dates: kind.value.content.kind.value.days.map(({ date }) => date),
            of: kind.value.content.kind.value.ownerId,
          },
        ]
      : []
  );
};

describe("what an editor needs of a calendar from before editors", () => {
  it("goes to its groups with the next push, with nothing else of it", async () => {
    const { groupId, makerId, show } = await workplace();
    const user = env.USERS.getByName(makerId);
    const group = env.GROUPS.getByName(groupId);
    const orders = async () =>
      await runInDurableObject(
        group,
        (_, { storage }) =>
          storage.sql.exec("select * from member_pattern_orders").toArray()
            .length
      );
    await runInDurableObject(group, (_, { storage }) => {
      storage.sql.exec("delete from member_pattern_orders");
    });
    await show([{ calendarId: "", notifyChanges: true }]);
    await expect(orders()).resolves.toBe(0);
    await runInDurableObject(user, (_, { storage }) => {
      storage.sql.exec(editorsNeed);
    });
    await show([{ calendarId: "", editors: { everyone: true } }]);
    await expect(orders()).resolves.toBe(1);
  });
});

describe("an editor's changes in the chat", () => {
  it("are the editor's line, naming whose days, and the owner's own the owner's", async () => {
    const { groupId, guest, guestId, makerId, phone, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    await pass(at, makerId, days(dayEdit("day", 1000)), "d-1000");
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: { edits: [dayEdit("off", 1001, { date: "2030-04-02" })] },
    });
    await untilAcked(phone.frames, "d-1001");
    await pass(
      at,
      makerId,
      {
        case: "entryFinished",
        value: { finished: { today: TODAY }, opId: "f" },
      },
      "f"
    );
    await push(makerId);
    await expect(linesOf(groupId, guest)).resolves.toStrictEqual([
      { by: makerId, dates: ["2030-04-02"], of: "" },
      { by: guestId, dates: [DAY], of: makerId },
    ]);
  });

  it("wait their turn: a finish sent right after the days says them", async () => {
    const { groupId, guest, guestId, makerId, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    sendFrame(at.socket, {
      case: "editorEdits",
      value: {
        calendarId: "",
        kind: days(dayEdit("day", 1000)),
        ownerId: makerId,
      },
    });
    await pass(
      at,
      makerId,
      {
        case: "entryFinished",
        value: { finished: { today: TODAY }, opId: "f" },
      },
      "f"
    );
    await push(makerId);
    await expect(linesOf(groupId, guest)).resolves.toStrictEqual([
      { by: guestId, dates: [DAY], of: makerId },
    ]);
  });

  it("stay the editor's when an older push of the owner's comes after", async () => {
    const { groupId, guest, guestId, makerId, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    await pass(at, makerId, days(dayEdit("day", 1000)), "d-1000");
    const late = create(ChangesSchema, {
      changes: [
        {
          cursor: 1n,
          kind: { case: "day", value: dayEdit("off", 900).value },
        },
        {
          cursor: 2n,
          kind: { case: "entryFinished", value: { today: TODAY } },
        },
      ],
    });
    await env.GROUPS.getByName(groupId).takeMemberShifts(
      makerId,
      toBinary(ChangesSchema, late)
    );
    await expect(linesOf(groupId, guest)).resolves.toStrictEqual([
      { by: guestId, dates: [DAY], of: makerId },
    ]);
  });

  it("are not the editor's where the value did not fit", async () => {
    const { groupId, guest, makerId, phone, show } = await workplace();
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: { edits: [dayEdit("day", 900)] },
    });
    await untilAcked(phone.frames, "d-900");
    await pass(at, makerId, days(dayEdit("no id", 1000)), "d-1000");
    await pass(
      at,
      makerId,
      {
        case: "entryFinished",
        value: { finished: { today: TODAY }, opId: "f" },
      },
      "f"
    );
    await push(makerId);
    await expect(linesOf(groupId, guest)).resolves.toStrictEqual([
      { by: makerId, dates: [DAY], of: "" },
    ]);
  });

  it("are the owner's line in a group the editor is not in", async () => {
    const { groupId, guest, maker, makerId, show } = await workplace();
    const made = await call(
      "GroupService/CreateGroup",
      {
        displayName: "さくら",
        mark: { emoji: "🎈" },
        name: "友だち",
        requestId: crypto.randomUUID(),
      },
      maker
    );
    const { groupId: friends } = await made.json<{ groupId: string }>();
    await push(makerId);
    await show([{ calendarId: "", editors: { everyone: true } }]);
    const at = await heldBy(groupId, guest);
    await pass(at, makerId, days(dayEdit("day", 1000)), "d-1000");
    await pass(
      at,
      makerId,
      {
        case: "entryFinished",
        value: { finished: { today: TODAY }, opId: "f" },
      },
      "f"
    );
    await push(makerId);
    await expect(linesOf(friends, maker)).resolves.toStrictEqual([
      { by: makerId, dates: [DAY], of: "" },
    ]);
  });
});

/** A person's calendars kept off home, set, and as their devices have them. */
const hide = async (
  token: string,
  calendars: { calendarId: string; ownerId: string }[]
) => {
  const { frames, socket } = await device(token);
  sendFrame(socket, {
    case: "calendarEdits",
    value: {
      edits: [
        {
          kind: { case: "hidden", value: { calendars, hlc: clock(1) } },
          opId: "h",
        },
      ],
    },
  });
  await untilAcked(frames, "h");
  const again = await device(token);
  return changesIn(await again.frames.next())
    .map(({ kind }) => kind)
    .find((kind) => kind.case === "hiddenCalendars")?.value.calendars;
};

describe("calendars kept off home", () => {
  it("are kept for every device of theirs, each once", async () => {
    const token = await signInAnonymously();
    const one = { calendarId: "", ownerId: "a" };
    await expect(hide(token, [one])).resolves.toMatchObject([one]);
    await expect(
      hide(await signInAnonymously(), [one, one])
    ).resolves.toStrictEqual([]);
  });

  it("notify of no shifts changed in them, and others still do", async () => {
    const { groupId, guest, guestId, makerId } = await workplace();
    const user = env.USERS.getByName(guestId);
    /** How many chats have a line notified, for a read to take back. */
    const notified = async () =>
      await runInDurableObject(
        user,
        (_, { storage }) =>
          storage.sql.exec("select * from chat_notified").toArray().length
      );
    const tell = async (ownerId: string, groupCursor: number) =>
      await user.setUnread(
        groupId,
        "",
        { count: 1, mentions: 0, shifts: 1 },
        groupCursor,
        {
          alert: {
            body: { args: [], key: "CHAT_GROUP_SHIFTS" },
            groupId,
            line: { authorId: makerId, seq: 1 },
            threadId: "",
            title: { args: [], key: "CHAT_TITLE" },
          },
          calendar: { calendarId: "", ownerId },
          mentioned: false,
          shifts: true,
        }
      );
    await hide(guest, [{ calendarId: "", ownerId: makerId }]);
    await tell(makerId, 1000);
    await expect(notified()).resolves.toBe(0);
    await tell("someone-else", 1001);
    await expect(notified()).resolves.toBe(1);
  });
});
