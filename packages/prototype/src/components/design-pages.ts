import { createContext, useContext } from "react";

import { OWN_CALENDAR } from "../lib/design-calendars";
import { isInPeriod, pageMonthOf, periodOf } from "../lib/design-days";
import { useSettings } from "../lib/design-settings-store";
import { designToday } from "../lib/design-today";
import { periodDatesFrom, useWeek } from "./design-week";

// Each calendar of shifts has its own シフトの期間 (#1314): the person's
// own keeps the one in the settings, the others' are home's, by id.
export const CalendarPeriodsContext = createContext<{
  of: (id: string) => number;
  set: (id: string, start: number) => void;
}>({ of: () => 1, set: () => undefined });

// The calendar on screen's シフトの期間, where it is not the person's own.
export const ShownPeriodContext = createContext<number | undefined>(undefined);

// A calendar's シフトの期間 and the way to change it.
export function useCalendarPeriod(id: string) {
  const own = useSettings((state) => state.device.periodStart);
  const setOwn = useSettings((state) => state.setPeriodStart);
  const periods = useContext(CalendarPeriodsContext);
  if (id === OWN_CALENDAR) {
    return { set: setOwn, start: own };
  }
  return {
    set: (start: number) => {
      periods.set(id, start);
    },
    start: periods.of(id),
  };
}

// The calendar's pages (spec/calendar.md, The shift period): each the
// period starting in the month that names it, which is the month itself
// unless the calendar shown has a シフトの期間. Only the calendar's own
// pages go by it; the widgets, a group's months and the order's calendar
// keep to months.
export function usePages() {
  const own = useSettings((state) => state.device.periodStart);
  const start = useContext(ShownPeriodContext) ?? own;
  const { weekStart } = useWeek();
  return {
    // Whether the pages are periods rather than months.
    byPeriod: start !== 1,
    // The days the page of `month` draws: whole weeks holding its period.
    datesOf: (month: Date) =>
      periodDatesFrom(periodOf(month, start), weekStart),
    // Whether a day is one of the page's own, not faded.
    holds: (month: Date, date: Date) =>
      isInPeriod(date, periodOf(month, start)),
    // The month naming the page that holds a day.
    monthOf: (date: Date) => pageMonthOf(date, start),
    periodOf: (month: Date) => periodOf(month, start),
    // The page holding today, which the calendar opens on and 今月 (今日)
    // brings back.
    today: pageMonthOf(designToday, start),
  };
}
