import { css, cx } from "@pochical/styled-system/css";

import { dateKey, isSameMonth } from "../lib/design-days";
import { designToday } from "../lib/design-today";
import { useWeek } from "./design-week";

// How a day shows in a small month (#1314): tinted, which always means
// 休み, or a plan's short bar under its date.
export type DayMark = "off" | "plan";

// A month drawn small, its dates alone, as カレンダーを追加 shows what
// each kind makes stand out.
export function MiniMonth({
  month,
  markOf,
}: {
  month: Date;
  markOf: (date: Date) => DayMark | undefined;
}) {
  const week = useWeek();
  return (
    <span aria-hidden="true" className={styles.days}>
      {week.monthDates(month).map((date) => {
        if (!isSameMonth(date, month)) {
          return <span key={dateKey(date)} />;
        }
        const mark = markOf(date);
        return (
          <span
            className={cx(
              styles.day,
              mark === "off" && styles.off,
              mark === "plan" && styles.plan,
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
  days: css({
    display: "grid",
    fontSize: "9px",
    gridTemplateColumns: "repeat(7, 1fr)",
    lineHeight: "14px",
    rowGap: "1px",
    textAlign: "center",
  }),
  day: css({
    borderRadius: "full",
    fontVariantNumeric: "tabular-nums",
    position: "relative",
  }),
  off: css({ bg: "calendar.offTint" }),
  // A plan's short bar, the same under every date, in the row's own room.
  plan: css({
    _after: {
      bg: "accent.default",
      borderRadius: "full",
      bottom: "-1px",
      content: '""',
      height: "2px",
      left: "50%",
      position: "absolute",
      transform: "translateX(-50%)",
      width: "8px",
    },
  }),
  today: css({ color: "accent.default", fontWeight: 800 }),
};
