import { css, cx } from "@pochical/styled-system/css";
import { ChevronLeft } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { flushSync } from "react-dom";

import { useBlanks } from "../lib/design-calendars";
import { dateKey, isSameMonth } from "../lib/design-days";
import { isDayOff } from "../lib/design-patterns";
import { designToday } from "../lib/design-today";
import { useShownDays, useUser } from "../lib/design-user-store";
import { useReducedMotion } from "../lib/device-media";
import { monthTitleOf } from "./design-month-name";
import { TabBar } from "./design-tab-bar";
import type { Tab } from "./design-tab-bar";
import { barCapsule, Screen } from "./design-ui";
import { useWeek } from "./design-week";

// The year above the month, as iOS's カレンダー has it (#1314): the
// month's page goes back to its year, 〈 2026年, and the year's twelve small
// months show where its days off fall; one tapped opens its month.

// The years the page scrolls through, around the one it opens on.
const YEARS_AROUND = 2;

// The tapped month grows into the month's page and shrinks back into its
// place among the twelve, as iOS's navigationTransition(.zoom) and
// Compose's shared elements do: here a view transition between the small
// month and the month's days, both named by `name`. With reduced motion,
// or where the browser has none, the page just changes.
export function useMonthZoom() {
  const reduceMotion = useReducedMotion();
  // One phone's names, apart from another phone's on the same page.
  const name = `month-zoom-${useId().replaceAll(/[^\w-]/gu, "")}`;
  const zoom = (change: () => void) => {
    if (reduceMotion || !("startViewTransition" in document)) {
      change();
      return;
    }
    document.startViewTransition(() => {
      flushSync(change);
    });
  };
  return { name, zoom };
}

// The month's way back to its year: 〈 2026年.
export function YearBackButton({
  year,
  onClick,
}: {
  year: number;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={`${year}年に戻る`}
      className={cx(barCapsule, styles.back)}
      onClick={onClick}
      type="button"
    >
      <ChevronLeft aria-hidden="true" size={22} />
      {year}年
    </button>
  );
}

export function YearPage({
  month,
  zoomName,
  trailing,
  onPick,
  onTab,
  hidden = false,
}: {
  hidden?: boolean;
  // The month the page came from, which the zoom shrinks into.
  month: Date;
  zoomName: string;
  // The bar's end, as on the month: which calendar is shown.
  trailing?: ReactNode;
  onPick: (month: Date) => void;
  onTab: (tab: Tab) => void;
}) {
  const year = month.getFullYear();
  const scroll = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLElement>(null);
  // Opened on the year it came from, its month in sight, before the
  // zoom's picture is taken.
  useLayoutEffect(() => {
    const scroller = scroll.current;
    const section = from.current;
    if (scroller && section) {
      scroller.scrollTop +=
        section.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top;
    }
  }, []);
  const years = Array.from(
    { length: YEARS_AROUND * 2 + 1 },
    (_, index) => year - YEARS_AROUND + index
  );
  return (
    <Screen hidden={hidden}>
      <div className={styles.bar}>{trailing}</div>
      <div className={styles.scroll} ref={scroll}>
        {years.map((shown) => (
          <YearSection
            from={from}
            key={shown}
            month={month}
            onPick={onPick}
            year={shown}
            zoomName={zoomName}
          />
        ))}
      </div>
      <TabBar active="calendar" onSelect={onTab} />
    </Screen>
  );
}

function YearSection({
  year,
  month,
  from,
  zoomName,
  onPick,
}: {
  year: number;
  month: Date;
  from: RefObject<HTMLElement | null>;
  zoomName: string;
  onPick: (month: Date) => void;
}) {
  // The calendar's days through the year's end, and which are tinted as
  // the month's summary counts them: a day-off pattern's, a blank day
  // too where blanks are days off, and on a calendar of plans, the
  // plans.
  const schedule = useShownDays(new Date(year, 11, 1));
  const patterns = useUser((state) => state.patterns);
  const { blanks } = useBlanks();
  const off = new Set(patterns.filter(isDayOff).map(({ id }) => id));
  const isOff = (date: Date) => {
    const shift = schedule[dateKey(date)]?.shift;
    if (blanks === "none") {
      return shift !== undefined;
    }
    return shift === undefined ? blanks === "off" : off.has(shift);
  };
  const { english } = useWeek();
  return (
    <section
      aria-label={`${year}年`}
      className={styles.year}
      ref={year === month.getFullYear() ? from : undefined}
    >
      <h2
        className={cx(
          styles.yearName,
          year === designToday.getFullYear() && styles.now
        )}
      >
        {year}年
      </h2>
      <div className={styles.months}>
        {Array.from({ length: 12 }, (_, index) => {
          const shown = new Date(year, index, 1);
          const came = isSameMonth(shown, month);
          return (
            <button
              aria-label={`${year}年${index + 1}月`}
              className={styles.month}
              key={index}
              onClick={() => {
                onPick(shown);
              }}
              style={came ? { viewTransitionName: zoomName } : undefined}
              type="button"
            >
              <span
                className={cx(
                  styles.monthName,
                  isSameMonth(shown, designToday) && styles.now
                )}
              >
                {monthTitleOf(shown, english)}
              </span>
              <MiniMonth isOff={isOff} month={shown} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

function MiniMonth({
  month,
  isOff,
}: {
  month: Date;
  isOff: (date: Date) => boolean;
}) {
  const week = useWeek();
  return (
    <span aria-hidden="true" className={styles.days}>
      {week.monthDates(month).map((date) => {
        if (!isSameMonth(date, month)) {
          return <span key={dateKey(date)} />;
        }
        return (
          <span
            className={cx(
              styles.day,
              isOff(date) && styles.off,
              dateKey(date) === dateKey(designToday) && styles.today
            )}
            key={dateKey(date)}
          >
            {date.getDate()}
          </span>
        );
      })}
    </span>
  );
}

const styles = {
  back: css({
    flexShrink: 0,
    gap: "2px",
    paddingInline: "8px 14px",
    textStyle: "body",
    whiteSpace: "nowrap",
  }),
  bar: css({
    display: "flex",
    flexShrink: 0,
    justifyContent: "flex-end",
    minHeight: "touch",
    padding: "0 8px 4px",
  }),
  scroll: css({ flex: 1, overflowY: "auto", paddingInline: "16px" }),
  year: css({
    borderBottom: "1px solid token(colors.separator)",
    paddingBlock: "8px 20px",
  }),
  yearName: css({ fontSize: "32px", fontWeight: 700, margin: "0 0 12px" }),
  now: css({ color: "accent.default" }),
  months: css({
    columnGap: "12px",
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    rowGap: "18px",
  }),
  month: css({
    bg: "background.primary",
    border: 0,
    color: "text.primary",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: 0,
    textAlign: "left",
  }),
  monthName: css({ fontSize: "17px", fontWeight: 700 }),
  days: css({
    display: "grid",
    fontSize: "9px",
    gridTemplateColumns: "repeat(7, 1fr)",
    lineHeight: "14px",
    rowGap: "1px",
    textAlign: "center",
  }),
  day: css({ borderRadius: "full", fontVariantNumeric: "tabular-nums" }),
  off: css({ bg: "calendar.offTint" }),
  today: css({ color: "accent.default", fontWeight: 800 }),
};
