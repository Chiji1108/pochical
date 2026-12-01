import { css } from "@pochical/styled-system/css";
import { CalendarPlus, Rows3 } from "lucide-react";
import { useEffect, useReducer, useState } from "react";

import { OWN_CALENDAR } from "../lib/design-calendars";
import type { AddedCalendar, CalendarKind } from "../lib/design-calendars";
import { dateKey } from "../lib/design-days";
import type { Schedule } from "../lib/design-days";
import { memberPatternOf, meFrom } from "../lib/design-group-data";
import type { Group, Member, Profile } from "../lib/design-group-data";
import type { Pattern } from "../lib/design-patterns";
import { PhotoAvatar } from "./design-group-parts";
import { MemberTable } from "./design-group-shifts-weeks";
import { PageHeader } from "./design-header";
import {
  MenuItem,
  MenuPicker,
  MenuSeparator,
  PullDownMenu,
} from "./design-menu";
import { Sheet, SheetHeading } from "./design-sheet";
import { OptionCard, Screen, ScreenScroll, optionList } from "./design-ui";
import { useWeek } from "./design-week";

// Trying several calendars (#1314): which one the calendar tab shows, the
// person's own calendars side by side, and adding one.

const styles = {
  field: css({
    bg: "background.secondary",
    border: 0,
    borderRadius: "lg",
    fontSize: "17px",
    padding: "12px 16px",
    width: "100%",
  }),
  form: css({ display: "flex", flexDirection: "column", gap: "16px" }),
  label: css({ alignItems: "center", display: "flex", gap: "8px" }),
  note: css({ color: "text.secondary", fontSize: "13px" }),
  // Another calendar than the person's own: said in the accent, so the
  // screen reads as not theirs at a glance.
  other: css({ color: "accent.default", fontWeight: 600 }),
  // Over the month's heading, where the calendar shown is named: in sight
  // while entering too, so a day is never put in the wrong one.
  switch: css({ display: "flex", padding: "0 8px 4px" }),
};

const OWN_NAME = "自分のシフト";

function nameOf(calendars: AddedCalendar[], id: string) {
  return calendars.find((calendar) => calendar.id === id)?.name ?? OWN_NAME;
}

export function CalendarSwitch({
  calendars,
  current,
  profile,
  onPick,
  onSideBySide,
  onAdd,
}: {
  calendars: AddedCalendar[];
  current: string;
  profile: Profile;
  onPick: (id: string) => void;
  onSideBySide: () => void;
  onAdd: () => void;
}) {
  const own = current === OWN_CALENDAR;
  const name = nameOf(calendars, current);
  const avatar = (id: string, size = 22) =>
    id === OWN_CALENDAR ? (
      <PhotoAvatar me name={profile.name} photo={profile.photo} size={size} />
    ) : (
      <PhotoAvatar name={nameOf(calendars, id)} size={size} />
    );
  return (
    <div className={styles.switch}>
      <PullDownMenu
        label={
          <span className={styles.label}>
            {avatar(current)}
            <span className={own ? undefined : styles.other}>{name}</span>
          </span>
        }
      >
        <MenuPicker
          onValueChange={onPick}
          options={[
            {
              icon: avatar(OWN_CALENDAR, 20),
              label: OWN_NAME,
              value: OWN_CALENDAR,
            },
            ...calendars.map((calendar) => ({
              icon: avatar(calendar.id, 20),
              label: calendar.name,
              value: calendar.id,
            })),
          ]}
          value={current}
        />
        <MenuSeparator />
        <MenuItem
          icon={<Rows3 size={18} />}
          onSelect={onSideBySide}
          value="side"
        >
          並べて見る
        </MenuItem>
        <MenuItem
          icon={<CalendarPlus size={18} />}
          onSelect={onAdd}
          value="add"
        >
          カレンダーを追加
        </MenuItem>
      </PullDownMenu>
    </div>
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

// 並べて見る: the person's calendars as the group's table draws its
// members, a row each under the dates, their own shifts first.
export function SideBySide({
  calendars,
  month,
  schedule,
  patterns,
  profile,
  onClose,
}: {
  calendars: AddedCalendar[];
  month: Date;
  schedule: Schedule;
  patterns: Pattern[];
  profile: Profile;
  onClose: () => void;
}) {
  useFollow(calendars);
  const { monthDates } = useWeek();
  const mine = { ...meFrom(schedule, patterns, profile.photo), name: OWN_NAME };
  const table: Group = {
    id: "side-by-side",
    mark: { emoji: "📅", kind: "emoji" },
    members: [mine, ...calendars.map(memberOf)],
    name: "並べて見る",
  };
  return (
    <Screen>
      <PageHeader back="カレンダー" onBack={onClose} title="並べて見る" />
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
