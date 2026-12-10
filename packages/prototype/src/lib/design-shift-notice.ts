import { SHIFT_CHANGE_LINES } from "@pochical/design/limits";

import { formatDay, formatMonth } from "./design-days";

// What a member's shifts changing says (#1316; spec/chat.md, Shifts
// changed): their line in 全体チャット for what they entered in one go, and
// its notification, titled with the group's name. Days only filled in say
// the months they are in. Days that had a shift and now have another, or
// none, are named a line each with what they were and are, as what the
// reader acts on (an outpatient day to close) is which day changed. The
// chat is its history, read again in シフトの変更 and a day's sheet. Past a
// few lines, the rest is counted. Named as the chat's notices name people,
// without さん.

export type ShiftChange = {
  date: Date;
  // The shift's name before and after; none for a day not entered.
  before?: string;
  after?: string;
};

const NOT_ENTERED = "未入力";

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
// notification's words and 変更履歴's row alike. A calendar the group's
// tables say by its own name is named for シフト; `owner` is how whose
// shifts an editor changed is called (Aさん, あなた).
export function shiftChangeLines(
  changes: ShiftChange[],
  calendar = "",
  owner = ""
) {
  const whose = owner === "" ? "" : `${owner}の`;
  const days = changes.toSorted(
    (one, other) => one.date.getTime() - other.date.getTime()
  );
  const changed = days.filter((change) => change.before !== undefined);
  if (changed.length === 0) {
    return {
      lines: [],
      what:
        calendar === ""
          ? `${whose}${monthsOf(days)}のシフトを入力しました`
          : `「${calendar}」に${monthsOf(days)}分を入力しました`,
    };
  }
  const named = changed.slice(0, SHIFT_CHANGE_LINES);
  const others = days.length - named.length;
  return {
    lines: [
      ...named.map(
        (change) =>
          `${formatDay(change.date)} ${change.before}→${change.after ?? NOT_ENTERED}`
      ),
      ...(others > 0 ? [`ほか${others}日`] : []),
    ],
    what: `${calendar === "" ? `${whose}シフト` : `「${calendar}」`}を変更しました`,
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
