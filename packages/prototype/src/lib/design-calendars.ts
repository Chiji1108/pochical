import { createContext, useContext } from "react";

import { dateKey } from "./design-days";
import type { OwnDays } from "./design-days";
import { presetList } from "./design-patterns";
import type { Pattern } from "./design-patterns";
import { createUserStore } from "./design-user-store";
import type { UserStore } from "./design-user-store";

// Trying several calendars (#1314): the person's own shifts stay the
// calendar the groups, widgets and the device calendar read, and each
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

// Ready-made patterns for plans of one's own, as 推し活's.
export const planPatterns: Pattern[] = [
  plan("live", "ライブ", "🎤", "ラ", "microphone", 6),
  plan("event", "イベント", "🎫", "イ", "ticket", 5),
  plan("trip", "遠征", "✈️", "遠", "plane", 8),
  plan("release", "発売日", "💿", "発", "music", 2),
  plan("birthday", "誕生日", "🎂", "誕", "cake", 9),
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
  schedule: OwnDays = {}
): AddedCalendar {
  return {
    id,
    kind,
    name,
    store: createUserStore({
      patterns: kind === "plans" ? planPatterns : shiftPatterns(),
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
