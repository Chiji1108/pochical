import { dayRules } from "./days";
import { holidays } from "./holidays";

// How a day follows a person's repeating orders (spec/shift-patterns.md,
// Repeating orders; spec/vectors/repeat.json), worked out one day at a
// time, for the web's calendars and for the server, which works a day out
// only to say what a member's day showed (spec/sync-protocol.md, Group
// projection). The native apps write the same against the same vectors.
// Days are "YYYY-MM-DD", as they are kept.

/** An order as the wire carries it (pochical.v1.RepeatOrder). */
export type DayOrder = {
  // The first day it applies.
  start: string;
  // A day that falls on the sequence's first shift; none, the start.
  anchor?: string;
  // Pattern ids, one a day; empty ends repeating from its start.
  sequence: readonly string[];
  // 祝日は休みにする: holidays of `holidayCountry` take `holidayShift`.
  holidaysOff?: boolean;
  holidayShift?: string;
  holidayCountry?: string;
};

const DAY_MS = 86_400_000;

const msOf = (day: string) =>
  Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10))
  );

/** The name of `day`'s national holiday in `country`; none on other days. */
export const holidayOn = (country: string, day: string): string | undefined =>
  holidays[country]?.[day];

/**
 * The shift a sequence gives `day`, counted in whole days from `anchor`,
 * which falls on its first shift, days before it counting backwards; a
 * holiday of `country` takes `holidayShift` instead, when there is one.
 */
export const sequenceShiftOn = (
  sequence: readonly string[],
  anchor: string,
  day: string,
  holidayShift?: string,
  country?: string
): string | undefined => {
  if (sequence.length === 0) {
    return undefined;
  }
  if (
    holidayShift !== undefined &&
    country !== undefined &&
    holidayOn(country, day) !== undefined
  ) {
    return holidayShift;
  }
  const offset = Math.round((msOf(day) - msOf(anchor)) / DAY_MS);
  const { length } = sequence;
  return sequence[((offset % length) + length) % length];
};

/**
 * The shift `day` takes from the latest of `orders` starting on or before
 * it; none before the first, or where that order ends repeating.
 */
export const orderShiftOn = (
  orders: readonly DayOrder[],
  day: string
): string | undefined => {
  let current: DayOrder | undefined;
  for (const order of orders) {
    if (
      order.start <= day &&
      (current === undefined || order.start >= current.start)
    ) {
      current = order;
    }
  }
  if (current === undefined) {
    return undefined;
  }
  return sequenceShiftOn(
    current.sequence,
    current.anchor ?? current.start,
    day,
    current.holidaysOff === true ? current.holidayShift : undefined,
    current.holidayCountry
  );
};

/**
 * The shift `day` shows: its own, else its orders'; none for a day cleared
 * on purpose (dayRules.noShift) or of a pattern not `known`, as one
 * deleted.
 */
export const shownShiftOn = (
  own: string | undefined,
  orders: readonly DayOrder[],
  known: (id: string) => boolean,
  day: string
): string | undefined => {
  const shift = own ?? orderShiftOn(orders, day);
  return shift === undefined || shift === dayRules.noShift || !known(shift)
    ? undefined
    : shift;
};
