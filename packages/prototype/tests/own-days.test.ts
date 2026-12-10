import { expect, test } from "vitest";

import {
  dateKey,
  editedOwnDays,
  giveDaysToOrder,
  keepDetails,
  withNote,
  workedOutThrough,
} from "../src/lib/design-days";

// How far /design works out a person's days. What their own days keep
// under a repeating order is pinned for every platform in
// spec/vectors/own-days.json and spec/vectors/repeat.json.
test("days are worked out through the month in view, however far", () => {
  const today = new Date(2026, 8, 24);
  const far = new Date(2031, 0, 1);
  expect(dateKey(workedOutThrough([], today))).toBe("2028-09-30");
  expect(dateKey(workedOutThrough([], today, far))).toBe("2033-01-31");
});

// The prototype's one calendar keeps the date's memo with its day, which
// the apps keep apart (spec/shift-patterns.md, A day's memo), so here
// every edit of the day has to leave it.
test("a memo stays as its day is entered, cleared and given to an order", () => {
  const key = "2026-10-05";
  const noted = withNote({}, key, "歯医者");
  const entered = editedOwnDays(noted, {}, {}, { [key]: { shift: "day" } });
  expect(entered).toEqual({ [key]: { note: "歯医者", shift: "day" } });
  expect(keepDetails({ note: "歯医者", shift: "day" }, "off").note).toBe(
    "歯医者"
  );
  const shown = { [key]: { shift: "day" } };
  expect(editedOwnDays(entered, {}, shown, {})).toEqual(noted);
  expect(giveDaysToOrder(entered, new Date(2026, 9, 1))).toEqual(noted);
  expect(withNote(noted, key, "")).toEqual({ [key]: undefined });
});
