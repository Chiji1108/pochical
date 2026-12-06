import { SHIFT_CHANGE_LINES } from "@pochical/design/limits";
import { expect, test } from "vitest";

import { shiftNoticeText } from "../src/lib/design-shift-notice";

const day = (month: number, date: number) => new Date(2026, month - 1, date);

test("days only filled in say their months", () => {
  expect(
    shiftNoticeText("家族", "ゆうき", [
      { after: "出勤", date: day(10, 1) },
      { after: "休み", date: day(9, 30) },
    ])
  ).toEqual({ body: "ゆうきが9月・10月のシフトを入力しました", title: "家族" });
});

test("changed days are a line each, in date order", () => {
  expect(
    shiftNoticeText("家族", "ゆうき", [
      { after: "在宅", before: "出勤", date: day(9, 30) },
      { after: "休み", before: "出勤", date: day(9, 26) },
    ]).body
  ).toBe(
    "ゆうきがシフトを変更しました\n9月26日(土) 出勤→休み\n9月30日(水) 出勤→在宅"
  );
});

test("a day emptied says 未入力, and days filled beside changes are counted", () => {
  expect(
    shiftNoticeText("家族", "ゆうき", [
      { before: "出勤", date: day(9, 26) },
      { after: "休み", date: day(10, 1) },
    ]).body
  ).toBe("ゆうきがシフトを変更しました\n9月26日(土) 出勤→未入力\nほか1日");
});

test("past the lines it names, the rest are counted", () => {
  const changes = Array.from(
    { length: SHIFT_CHANGE_LINES + 2 },
    (_, index) => ({
      after: "休み",
      before: "出勤",
      date: day(9, index + 1),
    })
  );
  const lines = shiftNoticeText("家族", "ゆうき", changes).body.split("\n");
  expect(lines).toHaveLength(SHIFT_CHANGE_LINES + 2);
  expect(lines.at(-1)).toBe("ほか2日");
});
