import { css, cva, cx } from "@pochical/styled-system/css";
import { useContext } from "react";
import type { CSSProperties } from "react";

import {
  dateKey,
  formatMonthDay,
  formatSlash,
  movesText,
  timeChangeOf,
  timeRange,
} from "../lib/design-days";
import type { DayEntry } from "../lib/design-days";
import { isDayOff, presetPatterns, usePatterns } from "../lib/design-patterns";
import type { Pattern, Shift } from "../lib/design-patterns";
import { designToday } from "../lib/design-today";
import { dayName } from "../lib/text-limits";
import { told } from "./design-told";
import { holidayName, useWeek } from "./design-week";
import {
  CellNamesContext,
  MarkGlyph,
  OffFaintContext,
  ShiftMark,
  ShiftMarkStyleContext,
  useDisplayColor,
  useOffLooks,
} from "./shift-mark";

// A day of a month: its date, and its shift's mark with the name under
// it when names are shown. The group's month of one person draws its days
// with the same parts.
export const dayCell = cva({
  base: {
    "&:is(button)": { cursor: "pointer" },
    "&:is(button):active": { transform: "scale(0.94)" },
    _hover: { "&:is(button):not([data-active])": { bg: "accent.hover" } },
    alignItems: "center",
    bg: "transparent",
    border: 0,
    borderRadius: "md",
    display: "flex",
    flexDirection: "column",
    fontSize: "11px",
    gap: "2px",
    height: "64px",
    minWidth: 0,
    paddingBlock: "4px",
    // None at the sides, a button's own included, which browsers set
    // apart: a shift's name is centered in the same room everywhere.
    paddingInline: 0,
    position: "relative",
  },
  variants: {
    // Picked: the day being entered or opened.
    active: {
      true: {
        outline: "2px solid token(colors.accent.default)",
        outlineOffset: "-2px",
      },
    },
    // A day off in its own pattern's tint, set as --off-tint.
    off: { true: { bg: "var(--off-tint, token(colors.calendar.offTint))" } },
    // A day of the month before or after: the same day, faded whole, as on
    // the group's calendar.
    outside: { true: { opacity: 0.35 } },
    // Today, on the calendar, also has the day framed, as a grid of days
    // shows it; lighter than the picked day's frame, which wins when both
    // are on it. Drawn wholly inside the day: a frame reaching past it
    // showed as a hairline at the edge of the page beside, the pages lying
    // edge to edge.
    today: {
      true: {
        outline: "1.5px solid token(colors.accent.focus)",
        outlineOffset: "-1.5px",
      },
    },
    // The group's month of one person: a day you are off too, framed. Not
    // with the picked day's frame, which is on it instead. The frame stays
    // inside the day, or it would show at the edge of the month beside.
    together: {
      true: {
        outline: "1.5px solid token(colors.accent.border)",
        outlineOffset: "-1.5px",
      },
    },
  },
});

// Today, wherever a date is shown: the date in the accent, heavier, so
// it shows on a day off's tile too. Only its color and weight change,
// so nothing around it moves or is covered, as the weekday beside the
// date in 一覧 would be by a shape. The accent is what says today on
// every screen; each layout may add what suits it, as the calendar's
// frame round the day and 一覧's bar at the row's start.
export const todayMark = css({ color: "accent.default", fontWeight: 800 });

export const dayParts = {
  date: css({ flexShrink: 0, fontWeight: 600, lineHeight: "14px" }),
  dateOutside: css({ fontWeight: 400 }),
  holiday: css({ color: "calendar.holiday" }),
  // A shift's name under its mark, on one line: a day's row has room for
  // no more. It comes shortened by dayName; the … here is only for a
  // name of wide letters.
  label: css({
    color: "text.secondary",
    flexShrink: 0,
    fontSize: "9px",
    lineHeight: "12px",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  }),
  mark: css({
    display: "grid",
    flexShrink: 0,
    fontFamily: "emoji",
    fontSize: "20px",
    height: "24px",
    lineHeight: 1,
    placeItems: "center",
  }),
  // Another calendar's mark, in the day's top corner beside the date.
  companion: css({
    display: "flex",
    insetInlineEnd: "2px",
    pointerEvents: "none",
    position: "absolute",
    top: "3px",
  }),
  // Without a name under it, the mark takes the room below the date.
  markAlone: css({ flex: 1, height: "auto" }),
  // 休みの見せ方 空白, while entering or in the week view.
  markFaint: css({ opacity: 0.35 }),
  // A note: a highlighter stroke under the date, as in a paper diary.
  noted: css({
    // On a day off's tile, the tile's own color a step deeper, or the
    // stroke would be as pale as the tile and vanish into it.
    "[data-off] &": {
      _before: {
        bg: "oklch(from var(--off-tint) calc(l + var(--note-on-tile-lightness)) calc(c * var(--note-on-tile-chroma)) h)",
      },
    },
    _before: {
      bg: "calendar.noteMarker",
      borderRadius: "2xs",
      content: '""',
      inset: "45% -3px -1px",
      position: "absolute",
      zIndex: -1,
    },
    isolation: "isolate",
    position: "relative",
  }),
};

// The shift's mark, with 早出 and 残業 drawn on its sides.
function CellShift({
  shift,
  early = false,
  late = false,
  faint = false,
}: {
  shift: Shift;
  early?: boolean;
  late?: boolean;
  faint?: boolean;
}) {
  const book = usePatterns();
  const style = useContext(ShiftMarkStyleContext);
  const { names } = useContext(CellNamesContext);
  const withName = names[style];
  let size = style === "badge" ? 26 : 24;
  if (withName) {
    size = style === "badge" ? 22 : 21;
  }
  return (
    <>
      <span
        className={cx(
          dayParts.mark,
          told.pop,
          !withName && dayParts.markAlone,
          faint && dayParts.markFaint
        )}
      >
        <ShiftMark early={early} late={late} shift={shift} size={size} />
      </span>
      {withName && (
        <span className={dayParts.label}>
          {dayName(book[shift]?.name ?? "")}
        </span>
      )}
    </>
  );
}

// Days off take a light tint of their own pattern color, not the theme,
// when the setting for the current look asks for it.
function dayOffStyle(
  dayOff: boolean,
  highlight: boolean,
  tint: string
): CSSProperties | undefined {
  if (!(highlight && dayOff)) {
    return;
  }
  return { "--off-tint": tint };
}

// What a screen reader says after the date.
function dayDetails(
  date: Date,
  pattern: Pattern | undefined,
  entry?: DayEntry,
  note?: string
) {
  const change = timeChangeOf(entry, pattern);
  const moves = movesText(change);
  return [
    holidayName(date) ?? "",
    pattern?.name ?? "未入力",
    change && entry
      ? `${moves || "時間変更"} ${timeRange(entry, pattern)}`
      : "",
    note ? "メモあり" : "",
  ].filter(Boolean);
}

export function DayCell({
  date,
  entry,
  note: ownNote,
  outside,
  editing,
  active,
  onPress,
  plain = false,
  dimmed = false,
  faint: fainted = false,
  preview = false,
  withMonth = false,
  companion,
  className,
}: {
  // Another calendar's pattern on the day, set beside it (添えて見る,
  // #1314): small in its top corner, apart from the day's own mark.
  companion?: Pattern;
  date: Date;
  entry: DayEntry | undefined;
  // The day's memo, its own whether it has a shift or not
  // (spec/shift-patterns.md, A day's memo); the entry's unless given.
  note?: string;
  outside: boolean;
  editing: boolean;
  active: boolean;
  onPress: () => void;
  // Not one of the days the calendar is showing someone on: faded like
  // the days around the month, so theirs stand out.
  dimmed?: boolean;
  // Only the shift, for the saved image: no today frame, no note stroke.
  plain?: boolean;
  // A shift still to come of an order being typed: its mark faint.
  faint?: boolean;
  // A blank day drawn faint as the gap sheet would fill it, read as the
  // blank it still is.
  preview?: boolean;
  // Dated with its month, 11/1: the 1st where a シフトの期間's page turns
  // the month (spec/calendar.md, The shift period).
  withMonth?: boolean;
  className?: string;
}) {
  const faint = fainted || preview;
  // A picture of the month keeps to the month; on screen the days around it
  // show what they hold, faded, and open like any other day.
  const blank = outside && plain;
  const shift = blank ? undefined : entry?.shift;
  const book = usePatterns();
  const markStyle = useContext(ShiftMarkStyleContext);
  const pattern = shift === undefined ? undefined : book[shift];
  const offLook = useOffLooks()(shift);
  const { tint } = useDisplayColor(pattern?.color ?? presetPatterns.off.color);
  // Days off left blank come back faint while entering and in the week
  // view, where they are what is being looked at.
  const faintHere = useContext(OffFaintContext) || editing;
  const dayOff = isDayOff(pattern);
  const blankOff = dayOff && offLook === "blank";
  // A preview shows whatever the look: it is what would be filled.
  const hideOff = blankOff && !faintHere && !preview;
  const faintOff = blankOff && faintHere;
  const offStyle =
    hideOff || faintOff || faint
      ? undefined
      : dayOffStyle(dayOff, offLook === "highlight", tint);
  const today = dateKey(date) === dateKey(designToday);
  const holiday = useWeek().isColoredHoliday(date);
  const change = blank ? undefined : timeChangeOf(entry, pattern);
  // A note is about the day, not the shift, so the date is marked, with a
  // stroke as in a paper diary, apart from the shift's 早出 and 残業
  // corners, and only on the person's own calendar. Other time
  // changes, a later start or an earlier end, show when the day is opened.
  const note = ownNote ?? entry?.note;
  const noted = !plain && Boolean(note);
  // The picked frame wins over today's.
  const cellClass = cx(
    dayCell({
      active,
      off: Boolean(offStyle),
      outside: outside || dimmed,
      today: today && !editing && !active && !plain,
    }),
    className
  );
  // Today's mark, but not in a saved picture, which is for any day.
  const onToday = today && !plain;
  const content = (
    <>
      <span
        className={cx(
          dayParts.date,
          outside && dayParts.dateOutside,
          holiday && !onToday && dayParts.holiday
        )}
      >
        <span className={cx(onToday && todayMark, noted && dayParts.noted)}>
          {withMonth ? formatSlash(date) : date.getDate()}
        </span>
      </span>
      {shift && !hideOff && (
        <CellShift
          early={change?.early}
          faint={faint || faintOff}
          late={change?.late}
          shift={shift}
        />
      )}
      {companion && !plain && (
        <span className={dayParts.companion}>
          <MarkGlyph look={companion} size={12} style={markStyle} />
        </span>
      )}
    </>
  );
  if (blank) {
    return (
      <div
        className={cellClass}
        data-off={offStyle ? "" : undefined}
        style={offStyle}
      >
        {content}
      </div>
    );
  }
  const details = [
    ...(preview
      ? dayDetails(date, undefined, undefined, note)
      : dayDetails(date, pattern, entry, note)),
    ...(companion ? [companion.name] : []),
  ];
  return (
    <button
      aria-haspopup={editing ? undefined : "dialog"}
      aria-label={`${formatMonthDay(date)}、${details.join("、")}`}
      aria-pressed={editing ? active : undefined}
      className={cellClass}
      data-active={active || undefined}
      data-off={offStyle ? "" : undefined}
      onClick={onPress}
      style={offStyle}
      type="button"
    >
      {content}
    </button>
  );
}
