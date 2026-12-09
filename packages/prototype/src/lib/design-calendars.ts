import { createContext, useContext } from "react";

import { dateKey, periodStarts } from "./design-days";
import type { OwnDays } from "./design-days";
import { presetList } from "./design-patterns";
import type { Pattern } from "./design-patterns";
import { createUserStore } from "./design-user-store";
import type { UserStore } from "./design-user-store";

// Trying several calendars (#1314): beside the person's own shifts, each
// calendar they add is one more of the same kind, a pattern a day, kept
// apart: plans of their own, as 推し活, or someone else's shifts. Each
// added calendar holds its days and patterns in a store of its own, so
// the calendar screen draws and enters it as it does the person's.

export type CalendarKind = "plans" | "person";

// What a calendar's blank day means (#1314): not entered yet, as a
// full-time roster's, so entering asks about it; a day off, as a part-time
// one's, counted as one and never asked; or nothing, as plans', where a
// day with none is the usual.
export type Blanks = "unentered" | "off" | "none";

export const BlanksContext = createContext<{
  blanks: Blanks;
  // 空いた日はいつも休み, offered where a blank day is asked about.
  onAlwaysOff?: () => void;
}>({ blanks: "unentered" });

export const useBlanks = () => useContext(BlanksContext);

export const blanksOfKind = (kind: CalendarKind): Blanks =>
  kind === "plans" ? "none" : "unentered";

// The day a calendar's pages start (spec/vectors/calendars.json,
// period): its own シフトの期間, else the account's, chosen before
// calendars had their own, else the month. One no month is sure to have
// is read as none. Plans always go by the month.
export const periodStartOf = (
  blanks: Blanks,
  own: number | undefined,
  account: number
) => {
  if (blanks === "none") {
    return 1;
  }
  return own !== undefined && periodStarts.includes(own) ? own : account;
};

export const blankWordOf = (blanks: Blanks) => {
  if (blanks === "off") {
    return "休み";
  }
  return blanks === "none" ? "" : undefined;
};

export type AddedCalendar = {
  id: string;
  name: string;
  kind: CalendarKind;
  store: UserStore;
};

// The one every person has: their own shifts.
export const OWN_CALENDAR = "mine";

const plan = (
  id: string,
  name: string,
  emoji: string,
  symbol: string,
  icon: Pattern["icon"],
  color: number
): Pattern => ({ color, countsAsOff: false, emoji, icon, id, name, symbol });

// Ready-made sets for plans of one's own (#1314), as the shifts have one
// a job: a calendar of plans starts with the set picked, and its patterns
// are then its own to add to, rename and remove.
export type PlanSet = {
  id: string;
  title: string;
  note: string;
  emoji: string;
  patterns: Pattern[];
};

export const planSets: PlanSet[] = [
  {
    emoji: "🎤",
    id: "oshi",
    note: "ライブ・配信・発売日・遠征",
    patterns: [
      plan("live", "ライブ", "🎤", "ラ", "microphone", 6),
      plan("stream", "配信", "📺", "配", "videoCamera", 3),
      plan("event", "イベント", "🎫", "イ", "ticket", 5),
      plan("release", "発売日", "💿", "発", "music", 2),
      plan("lottery", "抽選", "🍀", "抽", "star", 4),
      plan("trip", "遠征", "✈️", "遠", "plane", 8),
      plan("birthday", "誕生日", "🎂", "誕", "cake", 9),
    ],
    title: "推し活",
  },
  {
    emoji: "🏃",
    id: "hobby",
    note: "ジム・習いごと・練習・旅行",
    patterns: [
      plan("gym", "ジム", "🏋️", "ジ", "dumbbell", 3),
      plan("yoga", "ヨガ", "🧘", "ヨ", "leaf", 4),
      plan("lesson", "習いごと", "🎨", "習", "palette", 6),
      plan("practice", "練習", "🏃", "練", "run", 2),
      plan("match", "試合", "🏆", "試", "trophy", 5),
      plan("travel", "旅行", "🧳", "旅", "suitcase", 8),
    ],
    title: "趣味・習いごと",
  },
  {
    emoji: "🏠",
    id: "life",
    note: "通院・美容院・飲み会・記念日",
    patterns: [
      plan("clinic", "通院", "🏥", "通", "hospital", 1),
      plan("salon", "美容院", "✂️", "美", "scissors", 6),
      plan("drinks", "飲み会", "🍻", "飲", "beer", 5),
      plan("date", "デート", "💕", "デ", "heart", 9),
      plan("anniversary", "記念日", "🎁", "記", "gift", 4),
      plan("errand", "用事", "📌", "用", "mapPin", 2),
    ],
    title: "くらし",
  },
];

const shiftPatterns = () => presetList(["day", "night", "after", "off"]);

function daysOf(month: Date, shifts: Record<number, string>): OwnDays {
  return Object.fromEntries(
    Object.entries(shifts).map(([day, shift]) => [
      dateKey(new Date(month.getFullYear(), month.getMonth(), Number(day))),
      { shift },
    ])
  );
}

// Someone's month on a cycle, from `from` on.
function cycleOf(month: Date, cycle: string[], from: number) {
  const days: Record<number, string> = {};
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  for (let day = 1; day <= last.getDate(); day += 1) {
    days[day] = cycle[(day + from) % cycle.length];
  }
  return days;
}

export function newCalendar(
  id: string,
  name: string,
  kind: CalendarKind,
  schedule: OwnDays = {},
  // The set a calendar of plans starts with.
  set: PlanSet = planSets[0]
): AddedCalendar {
  return {
    id,
    kind,
    name,
    store: createUserStore({
      patterns: kind === "plans" ? set.patterns : shiftPatterns(),
      profile: { name },
      rules: [],
      schedule,
    }),
  };
}

export function sampleCalendars(month: Date): AddedCalendar[] {
  return [
    newCalendar(
      "oshi",
      "推し活",
      "plans",
      daysOf(month, {
        12: "event",
        19: "trip",
        20: "live",
        23: "birthday",
        30: "release",
        5: "live",
      })
    ),
    newCalendar(
      "partner",
      "けんた",
      "person",
      daysOf(
        month,
        cycleOf(month, ["day", "day", "night", "after", "off", "off"], 2)
      )
    ),
  ];
}
