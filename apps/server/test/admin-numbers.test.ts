import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { numbersOf } from "../src/admin-numbers";
import { DayField } from "../src/gen/pochical/v1/sync_pb";
import { memberOf, signInAnonymously, until, userIdOf } from "./helpers";
import { clock, device, edit, sendFrame } from "./sync-helpers";

// The admin site's 数字 (spec/admin.md, 数字).

const at = (iso: string): number => new Date(iso).getTime();

const none = { groupIds: [], months: [], repeats: [] };

describe("counting the numbers", () => {
  it("counts each month's people with a shift, entered or repeating, to the month after this", () => {
    const { months } = numbersOf(
      [
        {
          ...none,
          createdAtMs: at("2026-11-20T03:00:00Z"),
          months: ["2026-11"],
        },
        {
          ...none,
          createdAtMs: at("2026-12-02T03:00:00Z"),
          months: ["2026-12", "2027-01"],
        },
        {
          ...none,
          createdAtMs: at("2026-12-03T03:00:00Z"),
          // To the end of December, then by hand.
          repeats: [{ before: "2027-01-01", from: "2026-12-15" }],
        },
        {
          ...none,
          createdAtMs: at("2026-12-03T03:00:00Z"),
          repeats: [{ before: null, from: "2027-01-31" }],
        },
      ],
      at("2026-12-06T03:00:00Z")
    );
    expect(months).toStrictEqual([
      { month: "2027-01", withShifts: 2 },
      { month: "2026-12", withShifts: 2 },
      { month: "2026-11", withShifts: 1 },
    ]);
  });

  it("puts each person in the week they signed up in, by Japan's Monday", () => {
    const { users, weeks } = numbersOf(
      [
        // Sunday 23:30 in Japan, and half an hour later: Monday.
        { ...none, createdAtMs: at("2026-11-29T14:30:00Z") },
        {
          createdAtMs: at("2026-11-29T15:00:00Z"),
          groupIds: ["g"],
          months: ["2026-12", "2027-01"],
          repeats: [],
        },
        // Signed up in the week's December days: the month after is January.
        {
          ...none,
          createdAtMs: at("2026-12-01T03:00:00Z"),
          months: ["2026-12"],
        },
      ],
      at("2026-12-06T03:00:00Z")
    );
    expect(users).toBe(3);
    expect(weeks).toStrictEqual([
      {
        from: "2026-11-30",
        inGroup: 1,
        signedUp: 2,
        // The one of November has December; the one of December no January.
        withNextMonth: 1,
        withShifts: 2,
      },
      {
        from: "2026-11-23",
        inGroup: 0,
        signedUp: 1,
        withNextMonth: 0,
        withShifts: 0,
      },
    ]);
  });

  it("counts the groups by how many are in them, and who came after the first", () => {
    const inGroups = (...groupIds: string[]) => ({
      ...none,
      createdAtMs: at("2026-12-01T03:00:00Z"),
      groupIds,
    });
    const { groups } = numbersOf(
      [inGroups("a", "b"), inGroups("b", "c"), inGroups("c"), inGroups("c")],
      at("2026-12-06T03:00:00Z")
    );
    expect(groups).toStrictEqual({ alone: 1, joined: 3, more: 1, two: 1 });
  });

  it("has no months with no one", () => {
    expect(numbersOf([], at("2026-12-06T03:00:00Z"))).toStrictEqual({
      groups: { alone: 0, joined: 0, more: 0, two: 0 },
      months: [],
      users: 0,
      weeks: [],
    });
  });

  it("reads each user's groups, months and repeating orders from their own DO", async () => {
    const admin = exports.AdminEntrypoint;
    const before = await admin.numbers();
    const shiftsIn = (numbers: typeof before, month: string) =>
      numbers.months.find((one) => one.month === month)?.withShifts ?? 0;

    // Two in one group; the first enters a day and clears another, the
    // second repeats from a month on.
    const groupId = crypto.randomUUID();
    const first = await memberOf(groupId);
    const second = await memberOf(groupId);
    const phone = await device(first);
    // This month in Japan, as the count names it.
    const month = new Date(Date.now() + 9 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 7);
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: {
        edits: [
          edit("a", `${month}-05`, DayField.PATTERN, "night", 1000),
          edit("b", "2020-01-05", DayField.PATTERN, "", 1000),
          edit("c", "2020-02-05", DayField.NOTE, "棚卸し", 1000),
        ],
      },
    });
    // A calendar of their own counts as the one from before calendars.
    sendFrame(phone.socket, {
      case: "calendarEdits",
      value: {
        edits: [
          {
            kind: {
              case: "calendar",
              value: {
                calendar: { name: "推し活" },
                hlc: clock(1000),
                id: "oshi",
              },
            },
            opId: "made",
          },
        ],
      },
    });
    const oshi = edit("d", "2020-03-05", DayField.PATTERN, "live", 1000);
    sendFrame(phone.socket, {
      case: "dayEdits",
      value: {
        edits: [{ ...oshi, value: { ...oshi.value, calendarId: "oshi" } }],
      },
    });
    const other = await device(second);
    sendFrame(other.socket, {
      case: "repeatOrdersEdits",
      value: {
        edits: [
          {
            opId: "o",
            orders: {
              hlc: clock(1000),
              orders: [
                {
                  holidayCountry: "JP",
                  holidaysOff: false,
                  sequence: ["day", "off"],
                  start: `${month}-10`,
                },
              ],
            },
          },
        ],
      },
    });

    // The group tells each user's own DO of their place in it after it
    // answers, and the edits are taken as their frames arrive.
    await until(async () => {
      const now = await admin.numbers();
      return (
        now.groups.two === before.groups.two + 1 &&
        shiftsIn(now, month) === shiftsIn(before, month) + 2
      );
    });
    const after = await admin.numbers();
    expect(after.users).toBe(before.users + 2);
    expect(after.groups.joined).toBe(before.groups.joined + 1);
    // A day cleared and a day's memo are no shift.
    await expect(
      env.USERS.getByName(await userIdOf(first)).adminNumbers()
    ).resolves.toStrictEqual({
      groupIds: [groupId],
      months: [month, "2020-03"],
      repeats: [],
    });
    await expect(
      env.USERS.getByName(await userIdOf(second)).adminNumbers()
    ).resolves.toStrictEqual({
      groupIds: [groupId],
      months: [],
      repeats: [{ before: null, from: `${month}-10` }],
    });
  });

  it("counts someone with no DO yet as having nothing", async () => {
    await signInAnonymously();
    const { users, weeks } = await exports.AdminEntrypoint.numbers();
    expect(weeks.reduce((sum, week) => sum + week.signedUp, 0)).toBe(users);
  });
});
