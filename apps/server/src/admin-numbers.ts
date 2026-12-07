// The numbers the admin site's 数字 shows (spec/admin.md, 数字): how many
// people have their shifts in, month by month, how those who signed up
// each week went on, and how many groups took a second person. Counted as
// the page opens from every user's own DO, people only, never what they
// entered.
import { drizzle } from "drizzle-orm/d1";

import { eachAtMost } from "./bucket-audit";
import { user } from "./db/auth-schema";

/** Days a repeating order gives shifts on: from a day, up to another. */
export type RepeatSpan = { from: string; before: string | null };

/** What a user's own DO says of them for the count (UserDO.adminNumbers). */
export type OwnNumbers = {
  /** The groups they are in now. */
  groupIds: string[];
  /** The months, "YYYY-MM", with a shift entered on a day of theirs. */
  months: string[];
  repeats: RepeatSpan[];
};

type Person = OwnNumbers & { createdAtMs: number };

export type Numbers = {
  /** Everyone with an account. */
  users: number;
  /** Each month from the first sign-up to the one after this, latest first. */
  months: {
    month: string;
    /** Who has a shift in it, entered or given by a repeating order. */
    withShifts: number;
  }[];
  /** Those who signed up in each week, by its Monday in Japan, latest first. */
  weeks: {
    from: string;
    signedUp: number;
    /** Who has a shift in any month. */
    withShifts: number;
    /** Who has one in the month after the month they signed up in. */
    withNextMonth: number;
    /** Who is in a group now. */
    inGroup: number;
  }[];
  /** The groups with someone in them, by how many. */
  groups: {
    alone: number;
    two: number;
    more: number;
    /** Everyone in a group beyond its first: who came by an invitation. */
    joined: number;
  };
};

const JAPAN_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The day in Japan, "YYYY-MM-DD". */
const japanDay = (ms: number): string =>
  new Date(ms + JAPAN_MS).toISOString().slice(0, 10);

/** The Monday of the week in Japan. */
const japanMonday = (ms: number): string => {
  const sinceMonday = (new Date(ms + JAPAN_MS).getUTCDay() + 6) % 7;
  return japanDay(ms - sinceMonday * DAY_MS);
};

/** The month after "YYYY-MM". */
const monthAfter = (month: string): string => {
  const [year = 0, of = 0] = month.split("-").map(Number);
  // Date's months count from 0, so `of` is already the one after.
  return new Date(Date.UTC(year, of, 1)).toISOString().slice(0, 7);
};

const hasShiftsIn = (person: OwnNumbers, month: string): boolean =>
  person.months.includes(month) ||
  person.repeats.some(
    ({ before, from }) =>
      from.slice(0, 7) <= month && (before === null || before > `${month}-01`)
  );

/** The numbers of these people, as of `nowMs`. */
export const numbersOf = (people: Person[], nowMs: number): Numbers => {
  const signedUpIn = (person: Person) =>
    japanDay(person.createdAtMs).slice(0, 7);

  const months: Numbers["months"] = [];
  const first = people.map(signedUpIn).toSorted().at(0);
  const last = monthAfter(japanDay(nowMs).slice(0, 7));
  for (
    let month = first ?? monthAfter(last);
    month <= last;
    month = monthAfter(month)
  ) {
    months.unshift({
      month,
      withShifts: people.filter((person) => hasShiftsIn(person, month)).length,
    });
  }

  const weeks = new Map<string, Numbers["weeks"][number]>();
  const sizes = new Map<string, number>();
  for (const person of people) {
    const from = japanMonday(person.createdAtMs);
    const week = weeks.get(from) ?? {
      from,
      inGroup: 0,
      signedUp: 0,
      withNextMonth: 0,
      withShifts: 0,
    };
    weeks.set(from, week);
    week.signedUp += 1;
    if (person.months.length > 0 || person.repeats.length > 0) {
      week.withShifts += 1;
    }
    if (hasShiftsIn(person, monthAfter(signedUpIn(person)))) {
      week.withNextMonth += 1;
    }
    if (person.groupIds.length > 0) {
      week.inGroup += 1;
    }
    for (const groupId of person.groupIds) {
      sizes.set(groupId, (sizes.get(groupId) ?? 0) + 1);
    }
  }

  const groups = { alone: 0, joined: 0, more: 0, two: 0 };
  for (const size of sizes.values()) {
    if (size === 1) {
      groups.alone += 1;
    } else if (size === 2) {
      groups.two += 1;
    } else {
      groups.more += 1;
    }
    groups.joined += size - 1;
  }

  return {
    groups,
    months,
    users: people.length,
    weeks: [...weeks.values()].toSorted((a, b) => b.from.localeCompare(a.from)),
  };
};

/**
 * The numbers now. Every user's own DO is asked, each one D1 has a row
 * for, so asking makes none: a subrequest a user, within the Worker's
 * 10,000 a request until there are that many.
 */
export const countNumbers = async (
  env: Env,
  nowMs: number
): Promise<Numbers> => {
  const rows = await drizzle(env.DB)
    .select({ createdAt: user.createdAt, userId: user.id })
    .from(user)
    .all();
  const people: Person[] = [];
  await eachAtMost(rows, async ({ createdAt, userId }) => {
    const own = await env.USERS.getByName(userId).adminNumbers();
    people.push({ ...own, createdAtMs: createdAt.getTime() });
  });
  return numbersOf(people, nowMs);
};
