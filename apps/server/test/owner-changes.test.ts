import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DayField, OwnerChange_State } from "../src/gen/pochical/v1/sync_pb";
import { UserDO } from "../src/user-do";
import { call, signInAnonymously, userIdOf } from "./helpers";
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

// A calendar's owner changed (spec/sync-protocol.md, Passing a calendar
// on; spec/chat.md, Changing a calendar's owner): proposed by one of the
// two, confirmed by the other, and the calendar then the new owner's own,
// with everything in it.

const DAY = "2030-04-01";

/** Everything a person's devices are sent, caught up afresh. */
const ownOf = async (token: string) => {
  const { frames } = await device(token);
  return changesIn(await frames.next()).map(({ kind }) => kind);
};

/** Everything a member's devices are sent of the group, caught up afresh. */
const groupOf = async (groupId: string, token: string) => {
  const { frames } = await syncSocket(`/v1/groups/${groupId}/socket`, token);
  return changesIn(await frames.next()).map(({ kind }) => kind);
};

/** The group's changes of owner, as its chat says them. */
const cardsOf = async (groupId: string, token: string) => {
  const held = await groupOf(groupId, token);
  return held.flatMap((kind) => {
    const content =
      kind.case === "chatLine" ? kind.value.content?.kind : undefined;
    return kind.case === "chatLine" &&
      content?.case === "notice" &&
      content.value.ownerChange !== undefined
      ? [
          {
            ...content.value.ownerChange,
            by: kind.value.authorId,
            seq: String(kind.value.seq),
          },
        ]
      : [];
  });
};

/**
 * A group of two whose maker, 店長, keeps 「Aさん」's shifts beside their
 * own: a day of them, its pattern and an order, and a day's people, with
 * no one else entering them.
 */
const shop = async (calendars: Record<string, unknown>[] = [{}]) => {
  const group = await pair();
  const guestId = await userIdOf(group.guest);
  const phone = await device(group.maker);
  sendFrame(phone.socket, {
    case: "calendarEdits",
    value: {
      edits: [
        {
          kind: {
            case: "calendar",
            value: {
              calendar: { name: "Aさん", remind: false },
              hlc: clock(1),
              id: "a-san",
            },
          },
          opId: "calendar",
        },
        {
          kind: {
            case: "shares",
            value: {
              calendars: [
                { calendarId: "" },
                ...calendars.map((share) => ({
                  calendarId: "a-san",
                  ...share,
                })),
              ],
              groupId: group.groupId,
              hlc: clock(2),
            },
          },
          opId: "shares",
        },
      ],
    },
  });
  await untilAcked(phone.frames, "shares");
  sendFrame(phone.socket, {
    case: "patternEdits",
    value: {
      edits: [
        {
          kind: {
            case: "pattern",
            value: {
              calendarId: "a-san",
              hlc: clock(3),
              id: "day",
              pattern: { emoji: "☀️", icon: "sun", name: "早番", symbol: "早" },
            },
          },
          opId: "pattern",
        },
        {
          kind: {
            case: "order",
            value: { calendarId: "a-san", hlc: clock(4), ids: ["day"] },
          },
          opId: "order",
        },
      ],
    },
  });
  await untilAcked(phone.frames, "order");
  const days = [
    edit("day", DAY, DayField.PATTERN, "day", 5),
    edit("people", DAY, DayField.PEOPLE, '["c"]', 6),
  ];
  sendFrame(phone.socket, {
    case: "dayEdits",
    value: {
      edits: days.map((one) => ({
        ...one,
        value: { ...one.value, calendarId: "a-san" },
      })),
    },
  });
  await untilAcked(phone.frames, "people");
  await push(group.makerId);
  const propose = async (
    token: string,
    toUserId: string,
    more: Record<string, string> = {}
  ) =>
    await call(
      "GroupService/ProposeOwnerChange",
      {
        calendarId: "a-san",
        groupId: group.groupId,
        ownerId: group.makerId,
        toUserId,
        ...more,
      },
      token
    );
  const answer = async (token: string, seq: string, confirmed: boolean) =>
    await call(
      "GroupService/AnswerOwnerChange",
      { confirmed, groupId: group.groupId, seq },
      token
    );
  return { ...group, answer, guestId, phone, propose };
};

/** Someone more in a group. */
const joined = async (inviteCode: string, displayName: string) => {
  const token = await signInAnonymously();
  await call("GroupService/JoinGroup", { displayName, inviteCode }, token);
  return token;
};

/** The card waiting in the group, its only one. */
const onlyCard = async (groupId: string, token: string) => {
  const [card, ...rest] = await cardsOf(groupId, token);
  expect(rest).toStrictEqual([]);
  return card ?? expect.unreachable("no card");
};

/** The shop once its guest took the calendar, its id now theirs. */
const taken = async () => {
  const made = await shop();
  const { answer, groupId, guest, guestId, maker, makerId, propose } = made;
  await propose(maker, guestId);
  const { seq } = await onlyCard(groupId, guest);
  const { status } = await answer(guest, seq, true);
  expect(status).toBe(200);
  await push(makerId);
  await push(guestId);
  const theirs = await ownOf(guest);
  const id = theirs.find((kind) => kind.case === "calendar")?.value.id ?? "";
  return { ...made, id, seq };
};

const codeOf = async (response: Response) => {
  const { code } = (await response.json()) as { code?: string };
  return code;
};

/** Another calendar for someone, beside their "". */
const addCalendar = async (token: string, id: string) => {
  const { frames, socket } = await device(token);
  sendFrame(socket, {
    case: "calendarEdits",
    value: {
      edits: [
        {
          kind: {
            case: "calendar",
            value: { calendar: { name: id }, hlc: clock(1), id },
          },
          opId: id,
        },
      ],
    },
  });
  await untilAcked(frames, id);
};

describe("a calendar's owner changed", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("waits for the one it is offered to", async () => {
    const { answer, groupId, guest, guestId, maker, makerId, propose } =
      await shop();
    const offered = await propose(maker, guestId);
    expect(offered.status).toBe(200);
    const card = await onlyCard(groupId, guest);
    expect(card).toMatchObject({
      asked: false,
      by: makerId,
      calendarId: "a-san",
      calendarName: "Aさん",
      fromUserId: makerId,
      state: OwnerChange_State.WAITING,
      toUserId: guestId,
    });
    await expect(codeOf(await answer(maker, card.seq, true))).resolves.toBe(
      "permission_denied"
    );
    const owned = await ownOf(guest);
    expect(owned.some((kind) => kind.case === "calendar")).toBeFalsy();
  });

  it("is then theirs whole, but for its people and how it reminded", async () => {
    const { guest, id } = await taken();
    const theirs = await ownOf(guest);
    const calendar = theirs.find((kind) => kind.case === "calendar")?.value;
    expect(id).not.toBe("a-san");
    expect(calendar?.calendar?.name).toBe("Aさん");
    expect(calendar?.calendar?.remind).toBeUndefined();
    expect(theirs.filter((kind) => kind.case === "day")).toMatchObject([
      {
        value: {
          calendarId: id,
          date: DAY,
          field: DayField.PATTERN,
          value: "day",
        },
      },
    ]);
    expect(
      theirs.filter(
        (kind) => kind.case === "pattern" || kind.case === "patternOrder"
      )
    ).toMatchObject([
      { value: { calendarId: id, id: "day", pattern: { name: "早番" } } },
      { value: { calendarId: id, ids: ["day"] } },
    ]);
  });

  it("leaves its old owner where it went, and nothing of it", async () => {
    const { guestId, id, maker } = await taken();
    const left = await ownOf(maker);
    expect(
      left.find((kind) => kind.case === "calendar" && kind.value.id === "a-san")
        ?.value
    ).toMatchObject({ movedToCalendar: id, movedToUser: guestId });
    expect(
      left.flatMap((kind) => (kind.case === "day" ? [kind.value.value] : []))
    ).toStrictEqual([undefined, undefined]);
  });

  it("is the new owner's in the group, the old one editing it on", async () => {
    const { groupId, guestId, id, maker, makerId } = await taken();
    const held = await groupOf(groupId, maker);
    const shown = (userId: string) =>
      held.find(
        (kind) => kind.case === "member" && kind.value.userId === userId
      )?.value;
    expect(shown(makerId)).toMatchObject({ shownCalendars: { ids: [""] } });
    expect(shown(guestId)).toMatchObject({
      editedCalendars: [
        { calendarId: id, editors: { people: [{ userId: makerId }] } },
      ],
      shownCalendars: { ids: ["", id] },
    });
    expect(
      held.find(
        (kind) =>
          kind.case === "memberCalendar" && kind.value.calendar?.id === "a-san"
      )?.value
    ).toMatchObject({
      calendar: { movedToCalendar: id, movedToUser: guestId },
      userId: makerId,
    });
    expect(
      held.flatMap((kind) =>
        kind.case === "memberDay" && kind.value.day?.value !== undefined
          ? [kind.value]
          : []
      )
    ).toMatchObject([{ day: { calendarId: id, date: DAY }, userId: guestId }]);
  });

  it("is said once, confirmed once or twice", async () => {
    const { answer, groupId, guest, maker, seq } = await taken();
    const again = await answer(guest, seq, true);
    expect(again.status).toBe(200);
    await expect(onlyCard(groupId, maker)).resolves.toMatchObject({
      state: OwnerChange_State.DONE,
    });
  });

  it("is asked for by who is to own it, for its owner to confirm", async () => {
    const { answer, groupId, guest, guestId, maker, propose } = await shop();
    const told = vi.spyOn(UserDO.prototype, "setUnread");
    const keysTold = () =>
      told.mock.calls.flatMap((call_) => {
        const line = call_.at(4);
        return typeof line === "object" && "alert" in line
          ? [line.alert.body]
          : [];
      });
    await propose(guest, guestId);
    const card = await onlyCard(groupId, maker);
    expect(card).toMatchObject({ asked: true, by: guestId });
    await membersTold(groupId);
    expect(keysTold()).toStrictEqual([
      { args: ["ゆうき", "Aさん"], key: "OWNER_ASKED" },
    ]);
    await answer(maker, card.seq, true);
    await membersTold(groupId);
    expect(keysTold()).toContainEqual({
      args: ["Aさん"],
      key: "OWNER_CHANGED",
    });
    const left = await ownOf(maker);
    expect(left.find((kind) => kind.case === "calendar")?.value).toMatchObject({
      movedToUser: guestId,
    });
  });

  it("is called off by either, by an offer to another, and by one of them leaving", async () => {
    const { answer, groupId, guest, guestId, inviteCode, maker, propose } =
      await shop();
    await propose(maker, guestId);
    // The same again is the same card.
    await propose(maker, guestId);
    const card = await onlyCard(groupId, maker);
    await answer(maker, card.seq, false);
    await expect(codeOf(await answer(guest, card.seq, true))).resolves.toBe(
      "failed_precondition"
    );

    const third = await joined(inviteCode, "B");
    await propose(maker, guestId);
    await propose(maker, await userIdOf(third));
    const states = async () => {
      const cards = await cardsOf(groupId, maker);
      return cards.map(({ state }) => state);
    };
    await expect(states()).resolves.toStrictEqual([
      OwnerChange_State.CANCELLED,
      OwnerChange_State.CANCELLED,
      OwnerChange_State.WAITING,
    ]);
    await call("GroupService/LeaveGroup", { groupId }, third);
    await expect(states()).resolves.toStrictEqual([
      OwnerChange_State.CANCELLED,
      OwnerChange_State.CANCELLED,
      OwnerChange_State.CANCELLED,
    ]);
  });

  it("is proposed by the two alone, of a calendar shown, never an account's last", async () => {
    const { groupId, guest, guestId, inviteCode, maker, makerId, propose } =
      await shop();
    const third = await joined(inviteCode, "B");
    const answers = [
      await propose(third, guestId),
      await propose(maker, makerId),
      await propose(maker, "no-one"),
      await propose(maker, guestId, { calendarId: "other" }),
      // The guest has their "" calendar alone.
      await propose(guest, makerId, { calendarId: "", ownerId: guestId }),
    ];
    const codes = await Promise.all(
      answers.map(async (response) => await codeOf(response))
    );
    expect(codes).toStrictEqual([
      "permission_denied",
      "permission_denied",
      "not_found",
      "not_found",
      "failed_precondition",
    ]);
    await expect(cardsOf(groupId, maker)).resolves.toStrictEqual([]);
  });

  it("finds a calendar shown no more gone, its card called off", async () => {
    const { answer, groupId, guest, guestId, maker, phone, propose } =
      await shop();
    await propose(maker, guestId);
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: {
              case: "shares",
              value: {
                calendars: [{ calendarId: "" }],
                groupId,
                hlc: clock(10),
              },
            },
            opId: "hidden",
          },
        ],
      },
    });
    await untilAcked(phone.frames, "hidden");
    const card = await onlyCard(groupId, guest);
    await expect(codeOf(await answer(guest, card.seq, true))).resolves.toBe(
      "not_found"
    );
    await expect(onlyCard(groupId, guest)).resolves.toMatchObject({
      state: OwnerChange_State.CANCELLED,
    });
  });

  it("is not called off once confirmed, however close the two come", async () => {
    const { answer, groupId, guest, guestId, maker, propose } = await shop();
    await propose(maker, guestId);
    const { seq } = await onlyCard(groupId, guest);
    const [confirmed, cancelled] = await Promise.all([
      answer(guest, seq, true),
      answer(maker, seq, false),
    ]);
    const { state } = await onlyCard(groupId, guest);
    // Whichever came first stands, and the other hears so.
    expect([confirmed.ok, cancelled.ok, state]).toStrictEqual(
      confirmed.ok
        ? [true, false, OwnerChange_State.DONE]
        : [false, true, OwnerChange_State.CANCELLED]
    );
  });

  it("is not replaced by another offer once confirmed", async () => {
    const { answer, groupId, guest, guestId, inviteCode, maker, propose } =
      await shop();
    const thirdId = await userIdOf(await joined(inviteCode, "B"));
    await propose(maker, guestId);
    const { seq } = await onlyCard(groupId, guest);
    const [confirmed, offered] = await Promise.all([
      answer(guest, seq, true),
      propose(maker, thirdId),
    ]);
    const cards = await cardsOf(groupId, guest);
    const states = cards.map(({ state }) => state);
    // Whichever came first stands, and the other hears so.
    expect([confirmed.ok, offered.ok, states]).toStrictEqual(
      confirmed.ok
        ? [true, false, [OwnerChange_State.DONE]]
        : [
            false,
            true,
            [OwnerChange_State.CANCELLED, OwnerChange_State.WAITING],
          ]
    );
  });

  it("keeps where it went when its old owner leaves as it goes", async () => {
    const { answer, groupId, guest, guestId, maker, makerId, propose } =
      await shop();
    await propose(maker, guestId);
    const { seq } = await onlyCard(groupId, guest);
    const [confirmed] = await Promise.all([
      answer(guest, seq, true),
      call("GroupService/LeaveGroup", { groupId }, maker),
    ]);
    const { state } = await onlyCard(groupId, guest);
    const held = await groupOf(groupId, guest);
    const went = held.some(
      (kind) =>
        kind.case === "memberCalendar" &&
        kind.value.userId === makerId &&
        kind.value.calendar?.movedToUser === guestId
    );
    // Whichever came first stands whole.
    expect([state, went]).toStrictEqual(
      confirmed.ok
        ? [OwnerChange_State.DONE, true]
        : [OwnerChange_State.CANCELLED, false]
    );
  });

  it("is told to another group of both, whose own cards of it settle", async () => {
    const { answer, groupId, guest, guestId, maker, makerId, phone, propose } =
      await shop();
    const created = await call(
      "GroupService/CreateGroup",
      {
        displayName: "店長",
        mark: { emoji: "☕" },
        name: "べつのグループ",
        requestId: crypto.randomUUID(),
      },
      maker
    );
    const other = (await created.json()) as {
      groupId: string;
      inviteCode: string;
    };
    await call(
      "GroupService/JoinGroup",
      { displayName: "ゆうき", inviteCode: other.inviteCode },
      guest
    );
    const third = await joined(other.inviteCode, "C");
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: {
              case: "shares",
              value: {
                calendars: [{ calendarId: "a-san" }],
                groupId: other.groupId,
                hlc: clock(20),
              },
            },
            opId: "other",
          },
        ],
      },
    });
    await untilAcked(phone.frames, "other");
    await push(makerId);
    await propose(maker, await userIdOf(third), { groupId: other.groupId });
    await propose(maker, guestId);
    const { seq } = await onlyCard(groupId, guest);
    await answer(guest, seq, true);
    await push(makerId);
    await expect(onlyCard(other.groupId, third)).resolves.toMatchObject({
      state: OwnerChange_State.CANCELLED,
    });
    const held = await groupOf(other.groupId, third);
    expect(
      held.find(
        (kind) =>
          kind.case === "memberCalendar" && kind.value.calendar?.id === "a-san"
      )?.value
    ).toMatchObject({ calendar: { movedToUser: guestId }, userId: makerId });
  });

  it("is named no more by a card called off once its owner's account goes", async () => {
    const { groupId, guest, guestId, maker, makerId, propose } = await shop();
    await propose(maker, guestId);
    await env.GROUPS.getByName(groupId).deleteMember(makerId);
    await expect(onlyCard(groupId, guest)).resolves.toMatchObject({
      calendarName: "",
      state: OwnerChange_State.CANCELLED,
    });
  });

  it("keeps waiting while the new owner has no room for it", async () => {
    const { answer, groupId, guest, guestId, maker, propose } = await shop();
    await propose(maker, guestId);
    const card = await onlyCard(groupId, guest);
    vi.spyOn(UserDO.prototype, "hasCalendarRoom").mockReturnValueOnce(false);
    await expect(codeOf(await answer(guest, card.seq, true))).resolves.toBe(
      "resource_exhausted"
    );
    const { status } = await answer(guest, card.seq, true);
    expect(status).toBe(200);
  });

  it("reaches a new owner out of reach later, once, before the old one's account goes", async () => {
    const { answer, groupId, guest, guestId, maker, makerId, propose } =
      await shop();
    await propose(maker, guestId);
    const card = await onlyCard(groupId, guest);
    vi.spyOn(console, "error").mockReturnValue();
    const reached = vi
      .spyOn(UserDO.prototype, "takeCalendar")
      .mockImplementation(() => {
        throw new Error("out of reach");
      });
    await answer(guest, card.seq, true);
    const user = env.USERS.getByName(makerId);
    await expect(
      runInDurableObject(user, async (instance) => {
        await instance.erase();
      })
    ).rejects.toThrow("has not reached");
    reached.mockRestore();
    await user.erase();
    const theirs = await ownOf(guest);
    expect(
      theirs
        .filter((kind) => kind.case === "calendar")
        .map(({ value }) => value)
    ).toMatchObject([{ calendar: { name: "Aさん" } }]);
  });

  it('gives the "" calendar passed on an id of its own', async () => {
    const { answer, groupId, guest, guestId, maker, propose } = await shop();
    await propose(maker, guestId, { calendarId: "" });
    const card = await onlyCard(groupId, guest);
    expect(card.calendarName).toBe("シフト");
    await answer(guest, card.seq, true);
    const theirs = await ownOf(guest);
    const calendar = theirs.find((kind) => kind.case === "calendar")?.value;
    expect(calendar?.id).toMatch(/^[0-9a-f-]{36}$/u);
    const left = await ownOf(maker);
    expect(
      left.find((kind) => kind.case === "calendar" && kind.value.id === "")
        ?.value
    ).toMatchObject({ movedToUser: guestId });
  });
});

describe("leaving a group with calendars to pass on", () => {
  it("passes each at once to an editor there, said in the chat", async () => {
    const { groupId, guest, guestId, maker } = await shop([
      { editors: { everyone: true } },
    ]);
    const passes = [{ calendarId: "a-san", toUserId: guestId }];
    const left = await call(
      "GroupService/LeaveGroup",
      { groupId, passes },
      maker
    );
    expect(left.status).toBe(200);
    const theirs = await ownOf(guest);
    expect(
      theirs.find((kind) => kind.case === "calendar")?.value
    ).toMatchObject({ calendar: { name: "Aさん" } });
    await expect(onlyCard(groupId, guest)).resolves.toMatchObject({
      state: OwnerChange_State.DONE,
    });
    // Where it went stays for the rest, the leaver's other values gone.
    const held = await groupOf(groupId, guest);
    expect(
      held.flatMap((kind) =>
        kind.case === "memberCalendar" && kind.value.calendar?.id === "a-san"
          ? [kind.value.calendar.movedToUser]
          : []
      )
    ).toStrictEqual([guestId]);
    // A retry finds them out of it.
    const again = await call(
      "GroupService/LeaveGroup",
      { groupId, passes },
      maker
    );
    expect(again.status).toBe(200);
  });

  it("stays in it when one of them may not edit it", async () => {
    const { groupId, guestId, maker } = await shop();
    await addCalendar(maker, "more");
    const refused = await call(
      "GroupService/LeaveGroup",
      { groupId, passes: [{ calendarId: "a-san", toUserId: guestId }] },
      maker
    );
    await expect(codeOf(refused)).resolves.toBe("permission_denied");
    await expect(cardsOf(groupId, maker)).resolves.toStrictEqual([]);
  });
});
