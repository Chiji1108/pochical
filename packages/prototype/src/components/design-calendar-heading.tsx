import { css } from "@pochical/styled-system/css";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  X,
} from "lucide-react";
import type { MotionValue } from "motion/react";
import type { ReactNode } from "react";

import type { Period } from "../lib/design-days";
import {
  addDays,
  dateKey,
  formatMonthFromToday,
  isSameMonth,
  monthAfter,
} from "../lib/design-days";
import { useAppFeatures } from "../lib/design-features";
import { useSettings } from "../lib/design-settings-store";
import { designToday } from "../lib/design-today";
import { useReducedMotion } from "../lib/device-media";
import { DoneButton, TodayButton } from "./design-header";
import { SummaryRow } from "./design-list";
import { IconMenu, MenuItem } from "./design-menu";
import { MonthName } from "./design-month-name";
import { MonthTitleButton, monthTitle } from "./design-month-picker";
import { usePages } from "./design-pages";
import {
  monthIndex,
  RollingName,
  TodayCorner,
  useTurn,
} from "./design-rolling";
import { BarGroup, IconButton, srOnly } from "./design-ui";
import { useWeek } from "./design-week";

// The month at the top: the year over its number, "‹ 今月 ›" in the middle
// so it never moves with the month's width, and the screen's action on the
// right, lined up with the month digits rather than the two lines.
export const heading = {
  // The arrows kept for screen readers and the keyboard, as a skip link
  // is: out of sight until one of them has focus.
  arrowsOnFocus: css({
    "&:not(:focus-within)": {
      clipPath: "inset(50%)",
      height: "1px",
      overflow: "hidden",
      position: "absolute",
      whiteSpace: "nowrap",
      width: "1px",
    },
    display: "flex",
  }),
  // 今月 and the save menu are of different kinds, so they stand apart.
  backAtEnd: css({ display: "flex", marginRight: "12px" }),
  // Without the arrows: 今月 and the screen's action, together on the
  // month digits' line.
  corner: css({
    alignItems: "center",
    alignSelf: "flex-end",
    display: "flex",
    marginBottom: "-4px",
  }),
  bar: css({
    alignItems: "center",
    display: "flex",
    flexShrink: 0,
    justifyContent: "space-between",
    padding: "0 8px 12px",
    position: "relative",
  }),
  step: css({
    bg: "transparent",
    border: 0,
    borderRadius: "md",
    color: "text.tertiary",
    display: "grid",
    height: "40px",
    placeItems: "center",
    width: "36px",
  }),
  title: css({ flexShrink: 0, fontWeight: 400, margin: 0 }),
  titles: css({ display: "flex", flexDirection: "column", minWidth: 0 }),
  // Nothing to name while there is one calendar.
  subtitle: css({
    "&:empty": { display: "none" },
    color: "text.secondary",
    margin: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    textStyle: "footnote",
    whiteSpace: "nowrap",
  }),
};

// 今月のお休み, or 10月のお休み away from this month. The month and the
// number roll as the heading's name does, following a drag of the pages
// to the month coming in, so the row is already right as the page
// lands; the words around them stay put. A シフトの期間's page is この期間,
// as the heading over it names its days (spec/calendar.md, The shift
// period); only its number rolls.
export function MonthSummary({
  month,
  byPeriod = false,
  days,
  onOpen,
  person,
  progress,
  swiped = false,
  beside,
  plans = false,
}: {
  // A calendar of plans counts them rather than days off (#1314).
  plans?: boolean;
  month: Date;
  byPeriod?: boolean;
  // The days off, or with `person` the days they are on.
  days: number;
  onOpen: () => void;
  person?: string;
  progress?: MotionValue<number>;
  swiped?: boolean;
  // The same count in the months before and after, while the pages can be
  // dragged.
  beside?: { previous: number; next: number };
}) {
  const offWord = plans ? "の予定" : "のお休み";
  const counted = person === undefined ? offWord : `、${person}と一緒`;
  const reduceMotion = useReducedMotion();
  const turn = useTurn(monthIndex(month), swiped);
  const monthOf = (by: number) =>
    byPeriod ? "この期間" : formatMonthFromToday(monthAfter(month, by));
  const dragged = progress && beside;
  return (
    <SummaryRow
      unit={plans ? "件" : "日"}
      days={
        <>
          <span className={srOnly}>{days}</span>
          <span aria-hidden="true">
            <RollingName
              end
              fade
              next={dragged ? String(beside.next) : undefined}
              previous={dragged ? String(beside.previous) : undefined}
              progress={progress}
              still={reduceMotion}
              text={String(days)}
              turn={turn}
            />
          </span>
        </>
      }
      label={
        <>
          <span className={srOnly}>
            {monthOf(0)}
            {counted}
          </span>
          <span aria-hidden="true">
            <RollingName
              fade
              next={dragged ? monthOf(1) : undefined}
              previous={dragged ? monthOf(-1) : undefined}
              progress={progress}
              still={reduceMotion}
              text={monthOf(0)}
              turn={turn}
            />
            {counted}
          </span>
        </>
      }
      onOpen={onOpen}
    />
  );
}

// The year over the month. Looking at months, its name opens a choice of
// months, left plain like minical's so the heading stays a picture: the
// swipe and the input's date picker are the ways that show. With the
// カレンダー page's おたのしみ it changes the sky over the calendar
// instead.
export function MonthHeading({
  month,
  period,
  mode,
  onPick,
  onSurprise,
  progress,
  swiped,
  beside,
  inline = false,
  subtitle,
}: {
  // On one line, as a navigation bar's title (#1314).
  inline?: boolean;
  // Under the title, as iOS 26's navigationSubtitle and Material 3's
  // TopAppBar subtitle: the calendar shown, where there are several.
  subtitle?: ReactNode;
  month: Date;
  // A シフトの期間's page, named by its days rather than its month.
  period?: Period;
  mode: "view" | "edit" | "week";
  onPick: (month: Date) => void;
  onSurprise: () => void;
  // The pages being dragged, which the name follows to the month the page
  // coming in shows.
  progress: MotionValue<number>;
  swiped: boolean;
  beside?: { previous: Date; next: Date };
}) {
  const tap = useSettings((state) => state.device.monthTap);
  const name = (
    <MonthName
      beside={beside}
      inline={inline}
      month={month}
      period={period}
      progress={progress}
      swiped={swiped}
    />
  );
  let title = (
    <h3 className={heading.title}>
      <MonthTitleButton chevron={false} month={month} onPick={onPick}>
        <span>{name}</span>
      </MonthTitleButton>
    </h3>
  );
  if (mode !== "view") {
    title = <h3 className={heading.title}>{name}</h3>;
  } else if (tap === "surprise") {
    title = (
      <h3 className={heading.title}>
        <button
          className={monthTitle}
          data-month-title=""
          onClick={onSurprise}
          type="button"
        >
          <span>{name}</span>
        </button>
      </h3>
    );
  }
  if (subtitle === undefined || mode !== "view") {
    return title;
  }
  return (
    <div className={heading.titles}>
      {title}
      <p className={heading.subtitle}>{subtitle}</p>
    </div>
  );
}

// "‹ 今月 ›" sits in the middle of the heading, so it never moves with the
// width of the month; 今月 (or 今週 in the week view) stays visible and is
// disabled when there is nowhere to go back to. With `atEnd`, the month
// view has the right-hand corner free, so "今月 ‹ ›" takes it, the arrows
// together at the edge; entering drops them, as its date picker changes
// the month, leaving 完了 alone there. Without `arrows`, a swipe alone
// turns the page, as in the platforms' calendars: the corner holds 今月
// while away from it, then the save menu, 完了 or ×, and the arrows stay for
// screen readers, as a native calendar's accessibility actions, showing
// only while the keyboard is on them.
export function HeadingActions({
  calendarMenu,
  mode,
  month,
  detailDate,
  onStep,
  onThisMonth,
  onThisWeek,
  onDone,
  onImage,
  onCalendar,
  closeLabel,
  progress,
  swiped,
}: {
  // Which calendars are shown, beside the save menu in one piece of glass
  // (#1314).
  calendarMenu?: ReactNode;
  mode: "view" | "edit" | "week";
  month: Date;
  detailDate: Date | undefined;
  // On the month, what its × leaves in place of the save menu, while it
  // shows something other than the plain month (someone's days).
  closeLabel?: string;
  // The months' pages being dragged, which 今月 follows.
  progress: MotionValue<number>;
  swiped: boolean;
  onStep: (direction: 1 | -1) => void;
  onThisMonth: () => void;
  // Back to this week, opened on today.
  onThisWeek: () => void;
  onDone: () => void;
  // The save menu's two ways.
  onImage: () => void;
  onCalendar: () => void;
}) {
  const weekTools = useWeek();
  const pages = usePages();
  const week = mode === "week";
  // A シフトの期間's page is no month: its way back is to the page
  // holding today.
  let unit: "週" | "月" | "日" = "月";
  if (week) {
    unit = "週";
  } else if (pages.byPeriod) {
    unit = "日";
  }
  // What the arrows move by: a week, a month, or a period.
  const stepUnit = week || !pages.byPeriod ? unit : "期間";
  const atToday = week
    ? weekTools
        .weekDates(detailDate ?? designToday)
        .some((date) => dateKey(date) === dateKey(designToday))
    : isSameMonth(month, pages.today);
  const previous = (
    <button
      aria-label={`前の${stepUnit}`}
      className={heading.step}
      onClick={() => {
        onStep(-1);
      }}
      type="button"
    >
      <ChevronLeft aria-hidden="true" size={21} />
    </button>
  );
  // Seen only while away from this month or week, or coming into sight
  // as the pages leave it, so never dimmed.
  const back = (
    <TodayButton onClick={week ? onThisWeek : onThisMonth} unit={unit} />
  );
  const isThisWeek = (days: number) =>
    weekTools
      .weekDates(addDays(detailDate ?? designToday, days))
      .some((date) => dateKey(date) === dateKey(designToday));
  const isThisMonth = (by: number) =>
    isSameMonth(monthAfter(month, by), pages.today);
  const next = (
    <button
      aria-label={`次の${stepUnit}`}
      className={heading.step}
      onClick={() => {
        onStep(1);
      }}
      type="button"
    >
      <ChevronRight aria-hidden="true" size={21} />
    </button>
  );
  return (
    <SwipeCorner
      back={
        <TodayCorner
          atToday={atToday}
          className={heading.backAtEnd}
          nextIsToday={week ? isThisWeek(7) : isThisMonth(1)}
          previousIsToday={week ? isThisWeek(-7) : isThisMonth(-1)}
          progress={mode === "edit" ? undefined : progress}
          swiped={swiped}
        >
          {back}
        </TodayCorner>
      }
      calendarMenu={calendarMenu}
      closeLabel={closeLabel}
      mode={mode}
      next={next}
      saveLabel={
        pages.byPeriod ? "この期間のシフトを保存" : "この月のシフトを保存"
      }
      onCalendar={onCalendar}
      onDone={onDone}
      onImage={onImage}
      previous={previous}
    />
  );
}

// The heading's corner when a swipe alone turns the page: the arrows for
// the keyboard and screen readers, 今月 while away, then the screen's
// own: the save menu on the month, 完了 to finish ポチポチ入力, and × to
// close an opened week. The week saves each change as it is made, so it
// has nothing to finish; 完了 there read as editing, and its accent drew
// the eye to leaving rather than to the day. The month showing someone's
// days has × too, as it is a view to leave, not a month to save.
function SwipeCorner({
  calendarMenu,
  saveLabel,
  closeLabel,
  mode,
  previous,
  next,
  back,
  onImage,
  onCalendar,
  onDone,
}: {
  calendarMenu?: ReactNode;
  saveLabel: string;
  closeLabel?: string;
  mode: "view" | "edit" | "week";
  previous: ReactNode;
  next: ReactNode;
  back: ReactNode;
  onImage: () => void;
  onCalendar: () => void;
  onDone: () => void;
}) {
  const saves = useAppFeatures().has("save");
  const saveMenu = (
    <IconMenu
      icon={<Download aria-hidden="true" size={21} />}
      label={saveLabel}
    >
      <MenuItem
        icon={<ImageIcon aria-hidden="true" size={18} />}
        onSelect={onImage}
        value="image"
      >
        画像で保存
      </MenuItem>
      <MenuItem
        icon={<CalendarPlus aria-hidden="true" size={18} />}
        onSelect={onCalendar}
        value="calendar"
      >
        端末カレンダーに追加
      </MenuItem>
    </IconMenu>
  );
  return (
    <div className={heading.corner}>
      {mode !== "edit" && (
        <div className={heading.arrowsOnFocus}>
          {previous}
          {next}
        </div>
      )}
      {mode !== "edit" && back}
      {mode === "view" && closeLabel === undefined && calendarMenu ? (
        <BarGroup>
          {calendarMenu}
          {saves && saveMenu}
        </BarGroup>
      ) : null}
      {mode === "view" && closeLabel === undefined && !calendarMenu && saves
        ? saveMenu
        : null}
      {mode === "edit" && <DoneButton onClick={onDone} />}
      {mode === "week" && (
        <IconButton label="閉じる" onClick={onDone}>
          <X aria-hidden="true" size={20} />
        </IconButton>
      )}
      {mode === "view" && closeLabel !== undefined && (
        <IconButton label={closeLabel} onClick={onDone}>
          <X aria-hidden="true" size={20} />
        </IconButton>
      )}
    </div>
  );
}
