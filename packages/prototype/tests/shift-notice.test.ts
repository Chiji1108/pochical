import { expect, test } from "vitest";

import { shiftNoticeText } from "../src/lib/design-shift-notice";

// What the lines say is spec/vectors/shift-changes.json's; this is the
// notification around them.
test("a notification is titled with the group and says its writer did it", () => {
  expect(
    shiftNoticeText("家族", "ゆうき", [
      { after: "休み", before: "出勤", date: new Date(2026, 8, 26) },
    ])
  ).toEqual({
    body: "ゆうきがシフトを変更しました\n9月26日(土) 出勤→休み",
    title: "家族",
  });
});
