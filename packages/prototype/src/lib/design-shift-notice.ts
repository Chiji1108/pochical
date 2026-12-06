import { formatDay, formatMonth } from "./design-days";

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

// The sample's: ゆうき, of 家族, moving two days of the sample month
// tonight, which the family's group chat has as her line.
export const sampleShiftNotice = {
  changes: [
    { after: "休み", before: "出勤", date: new Date(2026, 8, 26) },
    { after: "在宅", before: "出勤", date: new Date(2026, 8, 30) },
  ] satisfies ShiftChange[],
  groupId: "family",
  memberId: "yuki",
};
