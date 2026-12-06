import { dateKey, formatDay, formatMonth, formatMonthDay } from "./design-days";
import { designToday } from "./design-today";

// What a member's shifts changing tells the rest of a group (#1316): one
// notification for what they entered in one go, titled with the group's
// name. Days only filled in say the months they are in. Days that had a
// shift and now have another, or none, are named a line each with what
// they were and are, as what the reader acts on (an outpatient day to
// close) is which day changed, so the notification itself is the preview:
// no history is kept to show them again. Past a few lines, the rest is
// counted. Named as the chat's notices name people, without さん.

export type ShiftChange = {
  date: Date;
  // The shift's name before and after; none for a day not entered.
  before?: string;
  after?: string;
};

const NOT_ENTERED = "未入力";

// The changed days a notification names a line each; past them, ほかN日.
export const SHIFT_NOTICE_LINES = 4;

function monthsOf(changes: ShiftChange[]) {
  const months: string[] = [];
  for (const { date } of changes) {
    const month = formatMonth(date);
    if (!months.includes(month)) {
      months.push(month);
    }
  }
  return months.join("・");
}

// What was done, without who, and a line a day changed: the
// notification's words and 変更履歴's row alike.
export function shiftChangeLines(changes: ShiftChange[]) {
  const days = changes.toSorted(
    (one, other) => one.date.getTime() - other.date.getTime()
  );
  const changed = days.filter((change) => change.before !== undefined);
  if (changed.length === 0) {
    return { lines: [], what: `${monthsOf(days)}のシフトを入力しました` };
  }
  const named = changed.slice(0, SHIFT_NOTICE_LINES);
  const others = days.length - named.length;
  return {
    lines: [
      ...named.map(
        (change) =>
          `${formatDay(change.date)} ${change.before}→${change.after ?? NOT_ENTERED}`
      ),
      ...(others > 0 ? [`ほか${others}日`] : []),
    ],
    what: "シフトを変更しました",
  };
}

export function shiftNoticeText(
  group: string,
  name: string,
  changes: ShiftChange[]
) {
  const { what, lines } = shiftChangeLines(changes);
  return { body: [`${name}が${what}`, ...lines].join("\n"), title: group };
}

// What a member entered in one go, as one notification says it and the
// group's 変更履歴 keeps it (#1316): the server writes it as they finish,
// when 完了 closes ポチポチ入力, a day's sheet closes or another way of
// changing days saves (half an hour after the last change if the app is
// left before that), the difference between the days before and after, so
// a day changed and changed back says nothing. Kept for everyone in the
// group, as the shifts are, and gone with the member's shifts when they
// leave; each member's devices keep how far they have seen, as a chat's
// unread lines.
export type ShiftChangeBatch = {
  id: string;
  memberId: string;
  at: Date;
  changes: ShiftChange[];
};

// 今日 22:00, 昨日 19:10, 9月20日 8:30: when a batch was written.
export function changedAtText(at: Date) {
  const time = `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  const days = Math.round(
    (new Date(designToday).setHours(0, 0, 0, 0) -
      new Date(at).setHours(0, 0, 0, 0)) /
      DAY_MS
  );
  if (days === 0) {
    return `今日 ${time}`;
  }
  if (days === 1) {
    return `昨日 ${time}`;
  }
  return `${formatMonthDay(at)} ${time}`;
}

const DAY_MS = 86_400_000;

const filled = (month: number, from: number, shifts: string[]) =>
  shifts.map((after, index) => ({
    after,
    date: new Date(2026, month - 1, from + index),
  }));

// 家族's, newest first: ゆうき moving two days tonight, not seen yet;
// お母さん entering October yesterday, and ゆうき taking a day off last
// week, both seen.
export const sampleShiftChanges: ShiftChangeBatch[] = [
  {
    at: new Date(2026, 8, 24, 22, 0),
    changes: [
      { after: "休み", before: "出勤", date: new Date(2026, 8, 26) },
      { after: "在宅", before: "出勤", date: new Date(2026, 8, 30) },
    ],
    id: "family-3",
    memberId: "yuki",
  },
  {
    at: new Date(2026, 8, 23, 19, 10),
    changes: filled(10, 1, [
      "休み",
      "パート",
      "休み",
      "休み",
      "パート",
      "休み",
    ]),
    id: "family-2",
    memberId: "mother",
  },
  {
    at: new Date(2026, 8, 20, 8, 30),
    changes: [{ after: "休み", before: "出勤", date: new Date(2026, 8, 22) }],
    id: "family-1",
    memberId: "yuki",
  },
];

// Those the sample person has seen when the app opens.
export const sampleSeenChanges = ["family-1", "family-2"];

// The sample's notification: ゆうき's latest.
export const sampleShiftNotice = {
  ...sampleShiftChanges[0],
  groupId: "family",
};

// A group's changes, newest first: the sample's for 家族, none for the
// others.
export function changesOf(groupId: string) {
  return groupId === sampleShiftNotice.groupId ? sampleShiftChanges : [];
}

// Each member's days the batches changed, by date key, for the dots of a
// table opened on them.
export function changedDaysOf(batches: ShiftChangeBatch[]) {
  const days: Record<string, string[]> = {};
  for (const batch of batches) {
    const keys = batch.changes.map((change) => dateKey(change.date));
    days[batch.memberId] = [...(days[batch.memberId] ?? []), ...keys];
  }
  return days;
}
