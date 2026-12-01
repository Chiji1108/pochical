import { css, cva } from "@pochical/styled-system/css";
import { Plus } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import type { ReactNode } from "react";

import { blankWordOf, OWN_CALENDAR } from "../lib/design-calendars";
import type {
  AddedCalendar,
  Blanks,
  CalendarKind,
} from "../lib/design-calendars";
import { dateKey, formatYearMonth, monthAfter } from "../lib/design-days";
import type { Schedule } from "../lib/design-days";
import { memberPatternOf, meFrom } from "../lib/design-group-data";
import type { Group, Member, Profile } from "../lib/design-group-data";
import type { Pattern } from "../lib/design-patterns";
import { PhotoAvatar } from "./design-group-parts";
import { DayRow, DayRowsTable, densityOf } from "./design-group-shifts-days";
import { inlineMonthTitle } from "./design-month-name";
import { Sheet, SheetHeading } from "./design-sheet";
import { OptionCard, Screen, ScreenScroll, optionList } from "./design-ui";

// Trying several calendars (#1314): which one the calendar tab shows, the
// person's own calendars side by side, and adding one.

const styles = {
  add: css({
    alignItems: "center",
    bg: "transparent",
    border: "1px dashed token(colors.separator)",
    borderRadius: "full",
    color: "text.secondary",
    display: "grid",
    flexShrink: 0,
    height: "36px",
    placeItems: "center",
    width: "36px",
  }),
  // Picked, framed in the accent; not, a quiet gray, as TimeTree's chips
  // set the calendars in sight apart from the rest.
  chip: cva({
    base: {
      alignItems: "center",
      bg: "background.secondary",
      border: "1.5px solid transparent",
      borderRadius: "full",
      color: "text.secondary",
      display: "flex",
      flexShrink: 0,
      fontSize: "14px",
      gap: "8px",
      height: "36px",
      padding: "0 12px 0 4px",
    },
    variants: {
      picked: {
        true: {
          bg: "accent.container",
          borderColor: "accent.default",
          color: "text.primary",
          fontWeight: 600,
        },
      },
    },
  }),
  chips: css({
    "&::-webkit-scrollbar": { display: "none" },
    border: 0,
    display: "flex",
    flexShrink: 0,
    gap: "8px",
    margin: 0,
    minWidth: 0,
    overflowX: "auto",
    padding: "0 8px 12px",
  }),
  field: css({
    bg: "background.secondary",
    border: 0,
    borderRadius: "lg",
    fontSize: "17px",
    padding: "12px 16px",
    width: "100%",
  }),
  form: css({ display: "flex", flexDirection: "column", gap: "16px" }),
  heading: css({ margin: 0, padding: "8px 8px 12px" }),
  swipe: css({
    display: "flex",
    flex: 1,
    flexDirection: "column",
    minHeight: 0,
  }),
  note: css({ color: "text.secondary", fontSize: "13px" }),
};

export const OWN_NAME = "自分のシフト";

function nameOf(calendars: AddedCalendar[], id: string) {
  return calendars.find((calendar) => calendar.id === id)?.name ?? OWN_NAME;
}

// The calendars as chips under the month's heading, each on or off: one
// on shows its month, more than one lays them out side by side.
export function CalendarChips({
  calendars,
  picked,
  profile,
  onToggle,
  onAdd,
}: {
  calendars: AddedCalendar[];
  picked: readonly string[];
  profile: Profile;
  onToggle: (id: string) => void;
  onAdd: () => void;
}) {
  const ids = [OWN_CALENDAR, ...calendars.map((calendar) => calendar.id)];
  return (
    <fieldset aria-label="表示するカレンダー" className={styles.chips}>
      {ids.map((id) => {
        const on = picked.includes(id);
        const name = nameOf(calendars, id);
        return (
          <button
            aria-pressed={on}
            className={styles.chip({ picked: on })}
            key={id}
            onClick={() => {
              onToggle(id);
            }}
            type="button"
          >
            {id === OWN_CALENDAR ? (
              <PhotoAvatar
                me
                name={profile.name}
                photo={profile.photo}
                size={28}
              />
            ) : (
              <PhotoAvatar name={name} size={28} />
            )}
            {name}
          </button>
        );
      })}
      <button
        aria-label="カレンダーを追加"
        className={styles.add}
        onClick={onAdd}
        type="button"
      >
        <Plus size={18} />
      </button>
    </fieldset>
  );
}

// Follows every added calendar's store, so the table shows what was just
// entered in any of them.
function useFollow(calendars: AddedCalendar[]) {
  const [, bump] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const stops = calendars.map((calendar) => calendar.store.subscribe(bump));
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, [calendars]);
}

function memberOf(calendar: AddedCalendar, blanks: Blanks): Member {
  const { patterns, schedule } = calendar.store.getState();
  return {
    blankWord: blankWordOf(blanks),
    id: calendar.id,
    name: calendar.name,
    patterns: patterns.map(memberPatternOf),
    shiftOn: (date) => schedule[dateKey(date)]?.shift,
  };
}

// More than one calendar picked: a row a day and a column a calendar, as
// the group's 一覧 draws its members, the person's own shifts first.
export function SideBySide({
  blanksOf,
  onMonth,
  calendars,
  picked,
  month,
  schedule,
  patterns,
  profile,
  chips,
}: {
  blanksOf: (id: string) => Blanks;
  // A swipe across the days turns the month, as on the month's page.
  onMonth: (month: Date) => void;
  calendars: AddedCalendar[];
  picked: readonly string[];
  month: Date;
  schedule: Schedule;
  patterns: Pattern[];
  profile: Profile;
  chips: ReactNode;
}) {
  useFollow(calendars);
  const mine = {
    ...meFrom(schedule, patterns, profile.photo),
    blankWord: blankWordOf(blanksOf(OWN_CALENDAR)),
    name: OWN_NAME,
  };
  const [swipeFrom, setSwipeFrom] = useState<number>();
  const rows = [
    ...(picked.includes(OWN_CALENDAR) ? [mine] : []),
    ...calendars
      .filter((calendar) => picked.includes(calendar.id))
      .map((calendar) => memberOf(calendar, blanksOf(calendar.id))),
  ];
  const table: Group = {
    id: "side-by-side",
    mark: { emoji: "📅", kind: "emoji" },
    members: rows,
    name: "並べて見る",
  };
  const density = densityOf(rows.length);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const days = Array.from(
    { length: last.getDate() },
    (_, index) => new Date(month.getFullYear(), month.getMonth(), index + 1)
  );
  return (
    <Screen>
      <h3 className={styles.heading}>
        <span className={inlineMonthTitle}>{formatYearMonth(month)}</span>
      </h3>
      {chips}
      <div
        className={styles.swipe}
        onPointerDown={(event) => {
          setSwipeFrom(event.clientX);
        }}
        onPointerUp={(event) => {
          const moved = swipeFrom === undefined ? 0 : event.clientX - swipeFrom;
          setSwipeFrom(undefined);
          if (Math.abs(moved) > 60) {
            onMonth(monthAfter(month, moved < 0 ? 1 : -1));
          }
        }}
      >
        <ScreenScroll>
          <DayRowsTable
            body={days.map((date) => (
              <DayRow
                date={date}
                key={dateKey(date)}
                members={rows}
                onPick={() => undefined}
                picked={false}
                scrolls={density === "scroll"}
                withNames={density === "names"}
              />
            ))}
            group={table}
            onMember={() => undefined}
          />
        </ScreenScroll>
      </div>
    </Screen>
  );
}

// カレンダーを追加: a name, then whether it is plans of one's own or
// someone's shifts, which decides the patterns it starts with.
export function AddCalendarSheet({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (name: string, kind: CalendarKind) => void;
}) {
  const [name, setName] = useState("");
  const add = (kind: CalendarKind, fallback: string) => {
    onAdd(name.trim() || fallback, kind);
    setName("");
  };
  return (
    <Sheet label="カレンダーを追加" onOpenChange={onOpenChange} open={open}>
      <SheetHeading
        onClose={() => {
          onOpenChange(false);
        }}
        title="カレンダーを追加"
      />
      <div className={styles.form}>
        <input
          aria-label="名前"
          className={styles.field}
          onChange={(event) => {
            setName(event.target.value);
          }}
          placeholder="名前（推し活、けんた など）"
          value={name}
        />
        <div className={optionList}>
          <OptionCard
            icon="🎤"
            note="ライブ・イベント・誕生日など"
            onClick={() => {
              add("plans", "推し活");
            }}
            title="自分の予定"
          />
          <OptionCard
            icon="👥"
            note="家族や同僚のシフトを入れておく"
            onClick={() => {
              add("person", "けんた");
            }}
            title="ほかの人のシフト"
          />
        </div>
        <p className={styles.note}>
          グループやウィジェット、端末カレンダーに出るのは「自分のシフト」だけです。
        </p>
      </div>
    </Sheet>
  );
}
