import { css, cva } from "@pochical/styled-system/css";
import { Check, Plus } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import type { ReactNode } from "react";

import { OWN_CALENDAR } from "../lib/design-calendars";
import type { AddedCalendar, CalendarKind } from "../lib/design-calendars";
import { dateKey } from "../lib/design-days";
import type { Schedule } from "../lib/design-days";
import { memberPatternOf, meFrom } from "../lib/design-group-data";
import type { Group, Member, Profile } from "../lib/design-group-data";
import type { Pattern } from "../lib/design-patterns";
import { PhotoAvatar } from "./design-group-parts";
import { MemberTable } from "./design-group-shifts-weeks";
import { Sheet, SheetHeading } from "./design-sheet";
import { OptionCard, Screen, ScreenScroll, optionList } from "./design-ui";
import { useWeek } from "./design-week";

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
  check: css({
    bg: "accent.default",
    borderRadius: "full",
    bottom: "-2px",
    color: "white",
    display: "grid",
    height: "14px",
    placeItems: "center",
    position: "absolute",
    right: "-4px",
    width: "14px",
  }),
  // A calendar picked: filled, with a check over its face, as TimeTree's
  // and Google Calendar's chips show the calendars in sight.
  chip: cva({
    base: {
      alignItems: "center",
      bg: "transparent",
      border: "1px solid token(colors.separator)",
      borderRadius: "full",
      color: "text.primary",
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
          bg: "accent.subtle",
          borderColor: "accent.default",
          fontWeight: 600,
        },
      },
    },
  }),
  // In sight while entering too, so a day is never put in the wrong one.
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
  face: css({ position: "relative" }),
  field: css({
    bg: "background.secondary",
    border: 0,
    borderRadius: "lg",
    fontSize: "17px",
    padding: "12px 16px",
    width: "100%",
  }),
  form: css({ display: "flex", flexDirection: "column", gap: "16px" }),
  heading: css({
    alignItems: "baseline",
    display: "flex",
    gap: "4px",
    padding: "0 8px 12px",
  }),
  month: css({ fontSize: "34px", fontWeight: 400, lineHeight: 1 }),
  note: css({ color: "text.secondary", fontSize: "13px" }),
  year: css({ color: "text.secondary", fontSize: "13px" }),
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
            <span className={styles.face}>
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
              {on && (
                <span aria-hidden="true" className={styles.check}>
                  <Check size={10} strokeWidth={3} />
                </span>
              )}
            </span>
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

function memberOf(calendar: AddedCalendar): Member {
  const { patterns, schedule } = calendar.store.getState();
  return {
    id: calendar.id,
    name: calendar.name,
    patterns: patterns.map(memberPatternOf),
    shiftOn: (date) => schedule[dateKey(date)]?.shift,
  };
}

// More than one calendar picked: the month's days with a row for each, as
// the group's table draws its members, the person's own shifts first.
export function SideBySide({
  calendars,
  picked,
  month,
  schedule,
  patterns,
  profile,
  chips,
}: {
  calendars: AddedCalendar[];
  picked: readonly string[];
  month: Date;
  schedule: Schedule;
  patterns: Pattern[];
  profile: Profile;
  chips: ReactNode;
}) {
  useFollow(calendars);
  const { monthDates } = useWeek();
  const mine = { ...meFrom(schedule, patterns, profile.photo), name: OWN_NAME };
  const rows = [
    ...(picked.includes(OWN_CALENDAR) ? [mine] : []),
    ...calendars
      .filter((calendar) => picked.includes(calendar.id))
      .map(memberOf),
  ];
  const table: Group = {
    id: "side-by-side",
    mark: { emoji: "📅", kind: "emoji" },
    members: rows,
    name: "並べて見る",
  };
  return (
    <Screen>
      <div className={styles.heading}>
        <span className={styles.year}>{month.getFullYear()}</span>
        <span className={styles.month}>{month.getMonth() + 1}</span>
        <span>月</span>
      </div>
      {chips}
      <ScreenScroll>
        <MemberTable dates={monthDates(month)} group={table} month={month} />
      </ScreenScroll>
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
