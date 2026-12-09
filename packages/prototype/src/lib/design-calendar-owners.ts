import { createContext } from "react";

import { planSets } from "./design-calendars";
import { dateKey } from "./design-days";
import { chatKey, groupChat } from "./design-group-data";
import type { Chat } from "./design-group-data";
import { presetList } from "./design-patterns";
import type { Pattern } from "./design-patterns";
import { drawings } from "./drawings";

// Who a calendar is whose, and who enters it (#1314): its 持ち主 is always
// one person, and only they change who else enters it, change its owner
// or delete it. It is shown to the groups they pick, and in each it is
// entered, besides by its owner, by the people of that group they pick or
// by everyone in it (このグループのみんな, which follows who is in the
// group); each group shown also says whether its changes are told there
// (変更を知らせる). Hiding it from a group drops that group's editors.
// 編集できる人を変える and 持ち主を変える are two things: changing its owner
// leaves who enters it as it is, the old owner staying an ordinary
// editor; the new owner takes it by a card in the group's chat, or asks
// for it there and the owner changes it.

// Who enters a calendar in one group besides its owner: everyone in the
// group, or the people picked, none at first.
export type Editors = "everyone" | readonly string[];

// A calendar as one group has it.
export type Share = { editors: Editors; notify: boolean };

export type OwnedCalendar = {
  id: string;
  name: string;
  // シフト, whose blank days are 未入力 or 休み, or 予定, whose are nothing.
  kind: "shift" | "plans";
  // Its owner's own say over it, each calendar its own (no one calendar
  // the others go by): whether リマインド tells of its days and whether
  // its days go to the device's calendar, on for shifts and off for plans.
  remind: boolean;
  addToDevice: boolean;
  owner: string;
  // The owner's own shifts, which the groups know by the owner's face and
  // name, rather than one kept for someone else.
  own?: boolean;
  // The groups it is shown to, by group id.
  shares: Record<string, Share>;
  // Its days, by date key, over the shifts going round from `round`.
  days: Record<string, string>;
  round?: readonly string[];
};

// A calendar's owner changing, said by a card in a group's chat: the
// owner offering it (〔受け取る〕 for the one it is for alone), or the one
// it is for asking for it (〔持ち主を変える〕 for the owner alone). Done or
// called off, the card shrinks to a line.
export type Handover = {
  id: string;
  calendar: string;
  group: string;
  from: string;
  to: string;
  asked: boolean;
  state: "waiting" | "done" | "cancelled";
};

export type Owners = {
  // Who looks at the phone, by their id here.
  me: string;
  calendars: OwnedCalendar[];
  handovers: Handover[];
  // The calendars the one looking has hidden for themselves: left off
  // home and its changes not told to them, while the groups' tables and
  // chats, the shared place, show them as for everyone. Who owns and
  // edits them is unchanged.
  hidden: string[];
};

export type OwnerPerson = { id: string; name: string; photo?: string };

// Whom the shop's sample is seen by: its manager, the part-timer whose
// shifts the manager keeps, or another part-timer.
export type ShopViewer = "tencho" | "a" | "b";

// The two sample groups: a shop of three, and a couple.
export const SHOP = "shop";
export const COUPLE = "couple";

// The person's own shifts, whoever they are.
export const MINE = "mine";

const drawingOf = (id: (typeof drawings)[number]["id"]) =>
  drawings.find((drawing) => drawing.id === id)?.src;

export const ownerPeople: Record<string, OwnerPerson> = {
  a: { id: "a", name: "Aさん", photo: drawingOf("rabbit") },
  b: { id: "b", name: "Bさん", photo: drawingOf("penguin") },
  partner: { id: "partner", name: "ゆうき", photo: drawingOf("bear") },
  tencho: { id: "tencho", name: "店長", photo: drawingOf("coffee") },
};

// Who is in each sample group, the one looking among them.
export function peopleIn(groupId: string, me: string): string[] {
  if (groupId === SHOP) {
    return ["tencho", "a", "b"];
  }
  return groupId === COUPLE ? [me, "partner"] : [];
}

const shiftPatterns = presetList(["early", "late", "off"]);
const planPatterns = (
  planSets.find((set) => set.id === "life")?.patterns ?? []
).filter((pattern) => ["date", "drinks", "anniversary"].includes(pattern.id));

// What is entered in it: the shop's shifts, or the couple's plans.
export function patternsOf(calendar: OwnedCalendar): Pattern[] {
  return calendar.kind === "plans" ? planPatterns : shiftPatterns;
}

// A new calendar's リマインド and 端末カレンダーに追加: on for shifts, off
// for plans.
export function ownerSays(kind: OwnedCalendar["kind"]) {
  return { addToDevice: kind === "shift", remind: kind === "shift" };
}

const shift = (notify = true): Share => ({ editors: [], notify });

// The change of owner the shop's chat starts with, as /demo picks: none,
// 店長 offering 「Aさん」 to Aさん, or Aさん asking for it.
export type HandoverSample = "none" | "offer" | "ask";

const SAMPLE_HANDOVER = "sample";

export function sampleOwners(
  me: ShopViewer,
  handover: HandoverSample = "none"
): Owners {
  // Each one's own shifts: the shop's people show theirs to the shop, but
  // Aさん, who has just joined and entered nothing; the one looking shows
  // theirs to the couple too.
  const own = (person: string, round: readonly string[]): OwnedCalendar => ({
    days: {},
    id: person === me ? MINE : `own-${person}`,
    kind: "shift",
    ...ownerSays("shift"),
    name: person === me ? "自分のシフト" : ownerPeople[person].name,
    own: true,
    owner: person,
    round,
    shares: {
      ...(person === "a" ? {} : { [SHOP]: shift() }),
      ...(person === me ? { [COUPLE]: shift() } : {}),
    },
  });
  return {
    calendars: [
      own("tencho", ["early", "early", "late", "late", "off", "early", "off"]),
      // Aさん's shifts, which the manager entered before she had the app.
      {
        days: {},
        id: "for-a",
        kind: "shift",
        ...ownerSays("shift"),
        name: "Aさん",
        owner: "tencho",
        round: ["off", "late", "late", "off", "early", "early", "off"],
        shares: { [SHOP]: shift() },
      },
      own("b", ["late", "off", "late", "late", "early", "off", "off"]),
      ...(me === "a" ? [own("a", [])] : []),
      // The couple's plans, kept by the partner and edited by both as
      // everyone in the couple.
      {
        days: {},
        id: "together",
        kind: "plans",
        ...ownerSays("plans"),
        name: "ふたりの予定",
        owner: "partner",
        round: ["", "", "", "", "", "drinks", "date"],
        shares: { [COUPLE]: { editors: "everyone", notify: false } },
      },
    ],
    handovers:
      handover === "none"
        ? []
        : [
            {
              asked: handover === "ask",
              calendar: "for-a",
              from: "tencho",
              group: SHOP,
              id: SAMPLE_HANDOVER,
              state: "waiting",
              to: "a",
            },
          ],
    hidden: [],
    me,
  };
}

// Days from a fixed Sunday, for the shifts that go round.
function dayNumber(date: Date) {
  const base = Date.UTC(2026, 0, 4);
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day - base) / 86_400_000);
}

export function shiftOn(calendar: OwnedCalendar, date: Date) {
  const key = dateKey(date);
  if (key in calendar.days) {
    return calendar.days[key] || undefined;
  }
  const { round } = calendar;
  if (!round || round.length === 0) {
    return;
  }
  return round[dayNumber(date) % round.length] || undefined;
}

export function isOwner(calendar: OwnedCalendar, person: string) {
  return calendar.owner === person;
}

// Whether a person enters a calendar in a group: its owner, or an editor
// the group's share names.
export function canEnter(
  calendar: OwnedCalendar,
  groupId: string,
  person: string
) {
  if (calendar.owner === person) {
    return true;
  }
  const share = calendar.shares[groupId];
  if (!share) {
    return false;
  }
  return share.editors === "everyone" || share.editors.includes(person);
}

// The people who enter it in a group, its owner among them, in the
// group's order.
export function editorsIn(
  calendar: OwnedCalendar,
  groupId: string,
  me: string
) {
  return peopleIn(groupId, me).filter((person) =>
    canEnter(calendar, groupId, person)
  );
}

// The calendars the one looking has besides their own shifts: theirs,
// and those they edit, which they may hide from their own screens.
export function editableBy(owners: Owners) {
  return owners.calendars.filter(
    (calendar) =>
      calendar.id !== MINE &&
      (calendar.owner === owners.me ||
        Object.keys(calendar.shares).some((groupId) =>
          canEnter(calendar, groupId, owners.me)
        ))
  );
}

// The calendars a group is shown.
export function shownIn(owners: Owners, groupId: string) {
  return owners.calendars.filter((calendar) => groupId in calendar.shares);
}

export function withCalendar(
  owners: Owners,
  id: string,
  change: (calendar: OwnedCalendar) => OwnedCalendar
): Owners {
  return {
    ...owners,
    calendars: owners.calendars.map((calendar) =>
      calendar.id === id ? change(calendar) : calendar
    ),
  };
}

// Shows a calendar to a group, as a shift calendar's changes are told and
// a plans one's are not, or hides it, dropping the group's editors.
export function withShown(
  calendar: OwnedCalendar,
  groupId: string,
  shown: boolean
): OwnedCalendar {
  const { [groupId]: _, ...rest } = calendar.shares;
  return {
    ...calendar,
    shares: shown
      ? {
          ...rest,
          [groupId]: { editors: [], notify: calendar.kind === "shift" },
        }
      : rest,
  };
}

export function withShare(
  calendar: OwnedCalendar,
  groupId: string,
  share: Partial<Share>
): OwnedCalendar {
  const now = calendar.shares[groupId] ?? { editors: [], notify: false };
  return {
    ...calendar,
    shares: { ...calendar.shares, [groupId]: { ...now, ...share } },
  };
}

// The calendar with another owner, who enters it as its owner always
// does; who else enters it stays as it was, the old owner among them, as
// an ordinary editor the new owner may take off.
export function withOwner(calendar: OwnedCalendar, to: string): OwnedCalendar {
  const from = calendar.owner;
  const shares = Object.fromEntries(
    Object.entries(calendar.shares).map(([groupId, share]) => {
      if (share.editors === "everyone") {
        return [groupId, share];
      }
      const others = share.editors.filter((person) => person !== to);
      return [groupId, { ...share, editors: [...others, from] }];
    })
  );
  return { ...calendar, owner: to, shares };
}

// A handover's card, done or called off.
export function withHandover(
  owners: Owners,
  id: string,
  state: Handover["state"]
): Owners {
  return {
    ...owners,
    handovers: owners.handovers.map((handover) =>
      handover.id === id ? { ...handover, state } : handover
    ),
  };
}

// Entering a day of a calendar from its row in a group's table, for the
// rows of those who enter it.
export const EnterDayContext = createContext<
  ((calendarId: string, date: Date) => void) | undefined
>(undefined);

// The sample groups as the list keeps them: the one looking is in the
// shop by their role there.
export function ownerGroups(me: ShopViewer) {
  return [
    {
      id: SHOP,
      mark: { emoji: "☕", kind: "emoji" as const },
      mine: { name: ownerPeople[me].name, photo: ownerPeople[me].photo },
      name: "カフェ ポチ",
    },
    {
      id: COUPLE,
      mark: { emoji: "💞", kind: "emoji" as const },
      name: "ふたり",
    },
  ];
}

// The shop's chat with the sample change of owner's card, unread, if any.
export function ownerChats(handover: HandoverSample): Record<string, Chat> {
  if (handover === "none") {
    return {};
  }
  return {
    [chatKey(SHOP, groupChat)]: {
      messages: [
        {
          content: { id: SAMPLE_HANDOVER, kind: "handover" },
          from: "tencho",
          id: "handover-sample",
          time: "9:30",
          when: "今日",
        },
      ],
      unread: 1,
    },
  };
}
