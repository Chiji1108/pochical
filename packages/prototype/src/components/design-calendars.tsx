import { Menu } from "@ark-ui/react";
import { css } from "@pochical/styled-system/css";
import { CalendarDays, Check, EyeOff, Plus, Settings } from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";

import { MINE } from "../lib/design-calendar-owners";
import { OWN_CALENDAR, planSets } from "../lib/design-calendars";
import type {
  AddedCalendar,
  Blanks,
  CalendarKind,
  PlanSet,
} from "../lib/design-calendars";
import { dateKey, formatYearMonth, monthAfter } from "../lib/design-days";
import type { Schedule } from "../lib/design-days";
import { memberPatternOf, meFrom } from "../lib/design-group-data";
import type { Group, Member, Profile } from "../lib/design-group-data";
import type { Pattern } from "../lib/design-patterns";
import { designToday } from "../lib/design-today";
import { useCalendarOwners, useGroupCalendars } from "./design-calendar-owners";
import { Chip } from "./design-choices";
import { DayRow, DayRowsTable, densityOf } from "./design-group-shifts-days";
import { menuStyle } from "./design-menu";
import { MiniMonth } from "./design-mini-month";
import type { DayMark } from "./design-mini-month";
import { inlineMonthTitle } from "./design-month-name";
import { Sheet, SheetHeading } from "./design-sheet";
import {
  iconButtonStyle,
  OptionCard,
  Screen,
  ScreenScroll,
  optionList,
} from "./design-ui";

// Trying several calendars (#1314): which one the calendar tab shows, the
// person's own calendars side by side, and adding one.

const styles = {
  menuLabel: css({
    color: "text.secondary",
    fontSize: "13px",
    padding: "4px 12px",
  }),
  menuText: css({ flex: 1 }),
  // One row, scrolling sideways when the calendars outrun the screen.
  chips: css({
    display: "flex",
    flexShrink: 0,
    gap: "8px",
    overflowX: "auto",
    padding: "0 16px 12px",
    scrollbarWidth: "none",
  }),
  chip: css({ flexShrink: 0, whiteSpace: "nowrap" }),
  field: css({
    bg: "background.secondary",
    border: 0,
    borderRadius: "lg",
    fontSize: "17px",
    padding: "12px 16px",
    width: "100%",
  }),
  form: css({ display: "flex", flexDirection: "column", gap: "16px" }),
  bar: css({
    alignItems: "center",
    display: "flex",
    gap: "12px",
    justifyContent: "space-between",
    padding: "4px 8px 12px",
  }),
  heading: css({ margin: 0 }),
  swipe: css({
    display: "flex",
    flex: 1,
    flexDirection: "column",
    minHeight: 0,
  }),
  note: css({ color: "text.secondary", fontSize: "13px" }),
  kind: css({ alignItems: "center", display: "flex", gap: "16px" }),
  kindNote: css({ flex: 1, fontSize: "15px", margin: 0 }),
  kindMonth: css({ flexShrink: 0, width: "112px" }),
  group: css({
    color: "text.secondary",
    fontSize: "13px",
    fontWeight: 600,
    margin: "0 0 -8px",
  }),
};

export const OWN_NAME = "自分のシフト";

function nameOf(calendars: AddedCalendar[], id: string) {
  return calendars.find((calendar) => calendar.id === id)?.name ?? OWN_NAME;
}

// The calendars' 📅 (#1314), always at the end of the month's corner, in
// one piece of glass with 今月 and the save menu: where they are managed,
// as the chips under the heading only switch between them. Its menu:
// adding one, the settings of the one shown, 並べて見る (each calendar on
// or off, more than one laid out side by side, the last one staying on),
// one set beside the month's days (添えて見る), and the calendars hidden
// from home, to show again. Hiding is in a calendar's settings.
export function CalendarMenu({
  calendars,
  picked,
  companion,
  onToggle,
  onCompanion,
  onAdd,
}: {
  calendars: AddedCalendar[];
  picked: readonly string[];
  // The calendar whose marks sit in the corner of the month's days.
  companion?: string;
  onToggle: (id: string) => void;
  onCompanion: (id: string | undefined) => void;
  onAdd: () => void;
}) {
  const owners = useCalendarOwners();
  const groupCalendars = useGroupCalendars();
  const all = [...calendars, ...groupCalendars];
  const ids = [OWN_CALENDAR, ...all.map((calendar) => calendar.id)];
  const shown = ids.filter((id) => picked.includes(id));
  const one = shown.length === 1 ? shown[0] : undefined;
  // What is set beside the month is one of the person's own calendars.
  const others = [
    OWN_CALENDAR,
    ...calendars.map((calendar) => calendar.id),
  ].filter((id) => id !== one);
  const hidden = owners?.owners.hidden.length ?? 0;
  const groupShown = groupCalendars.some((calendar) => calendar.id === one);
  return (
    <Menu.Root
      closeOnSelect={false}
      positioning={{ gutter: 6, placement: "bottom-end" }}
    >
      <Menu.Trigger aria-label="カレンダー" className={iconButtonStyle()}>
        <CalendarDays aria-hidden="true" size={21} />
      </Menu.Trigger>
      <Menu.Positioner>
        <Menu.Content className={menuStyle.content}>
          <Menu.Item
            className={menuStyle.item}
            closeOnSelect
            onSelect={onAdd}
            value="add"
          >
            <Plus aria-hidden="true" size={20} />
            <Menu.ItemText>カレンダーを追加</Menu.ItemText>
          </Menu.Item>
          {owners && (one === OWN_CALENDAR || groupShown) && (
            <Menu.Item
              className={menuStyle.item}
              closeOnSelect
              onSelect={() => {
                owners.openCalendar(
                  one === OWN_CALENDAR ? MINE : (one ?? MINE)
                );
              }}
              value="settings"
            >
              <Settings aria-hidden="true" size={20} />
              <Menu.ItemText>カレンダーの設定</Menu.ItemText>
            </Menu.Item>
          )}
          {ids.length > 1 && (
            <>
              <Menu.Separator className={menuStyle.separator} />
              <Menu.ItemGroup>
                <Menu.ItemGroupLabel className={styles.menuLabel}>
                  並べて見る
                </Menu.ItemGroupLabel>
                {ids.map((id) => (
                  <Menu.CheckboxItem
                    checked={picked.includes(id)}
                    className={menuStyle.item}
                    key={id}
                    onCheckedChange={() => {
                      onToggle(id);
                    }}
                    value={id}
                  >
                    <Menu.ItemText className={styles.menuText}>
                      {nameOf(all, id)}
                    </Menu.ItemText>
                    <Menu.ItemIndicator>
                      <Check aria-hidden="true" size={18} />
                    </Menu.ItemIndicator>
                  </Menu.CheckboxItem>
                ))}
              </Menu.ItemGroup>
            </>
          )}
          {one !== undefined && !groupShown && others.length > 0 && (
            <>
              <Menu.Separator className={menuStyle.separator} />
              <Menu.RadioItemGroup
                onValueChange={(details) => {
                  onCompanion(
                    details.value === NO_COMPANION ? undefined : details.value
                  );
                }}
                value={companion ?? NO_COMPANION}
              >
                <Menu.ItemGroupLabel className={styles.menuLabel}>
                  添えて見る
                </Menu.ItemGroupLabel>
                {[NO_COMPANION, ...others].map((id) => (
                  <Menu.RadioItem
                    className={menuStyle.item}
                    key={id}
                    value={id}
                  >
                    <Menu.ItemText className={styles.menuText}>
                      {id === NO_COMPANION ? "なし" : nameOf(all, id)}
                    </Menu.ItemText>
                    <Menu.ItemIndicator>
                      <Check aria-hidden="true" size={18} />
                    </Menu.ItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioItemGroup>
            </>
          )}
          {owners && hidden > 0 && (
            <>
              <Menu.Separator className={menuStyle.separator} />
              <Menu.Item
                className={menuStyle.item}
                closeOnSelect
                onSelect={() => {
                  owners.openHidden();
                }}
                value="hidden"
              >
                <EyeOff aria-hidden="true" size={20} />
                <Menu.ItemText className={styles.menuText}>
                  非表示のカレンダー（{hidden}）
                </Menu.ItemText>
              </Menu.Item>
            </>
          )}
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
  );
}

// The calendars as chips under the heading (#1314), only once there is
// more than one: a tap shows that one alone, and a row longer than the
// screen scrolls sideways. Managing them is the 📅's.
export function CalendarChips({
  calendars,
  picked,
  onPick,
}: {
  calendars: AddedCalendar[];
  picked: readonly string[];
  onPick: (id: string) => void;
}) {
  const all = [...calendars, ...useGroupCalendars()];
  const ids = [OWN_CALENDAR, ...all.map((calendar) => calendar.id)];
  // The chip picked kept in sight, as one just added comes at the end:
  // the row alone scrolls, never the page around it.
  const row = useRef<HTMLDivElement>(null);
  const first = ids.find((id) => picked.includes(id));
  useEffect(() => {
    const element = row.current;
    const chip = element?.querySelector(`[data-calendar="${first}"]`);
    if (!element || !chip) {
      return;
    }
    const bounds = element.getBoundingClientRect();
    const place = chip.getBoundingClientRect();
    if (place.left < bounds.left) {
      element.scrollLeft -= bounds.left - place.left;
    } else if (place.right > bounds.right) {
      element.scrollLeft += place.right - bounds.right;
    }
  }, [first]);
  if (ids.length < 2) {
    return null;
  }
  return (
    <div
      aria-label="表示するカレンダー"
      className={styles.chips}
      ref={row}
      role="group"
    >
      {ids.map((id) => (
        <Chip
          className={styles.chip}
          data-calendar={id}
          key={id}
          onClick={() => {
            onPick(id);
          }}
          selected={picked.includes(id)}
        >
          {nameOf(all, id)}
        </Chip>
      ))}
    </div>
  );
}

const NO_COMPANION = "none";

// Follows every added calendar's store, so the table shows what was just
// entered in any of them.
export function useFollow(calendars: AddedCalendar[]) {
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
    blankOn: () => blanks,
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
  calendarMenu,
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
  // The 📅 and the chips, as on the month.
  calendarMenu: ReactNode;
  chips: ReactNode;
}) {
  const all = [...calendars, ...useGroupCalendars()];
  useFollow(all);
  const mine = {
    ...meFrom(schedule, patterns, profile.photo),
    blankOn: () => blanksOf(OWN_CALENDAR),
    name: OWN_NAME,
  };
  const [swipeFrom, setSwipeFrom] = useState<number>();
  const rows = [
    ...(picked.includes(OWN_CALENDAR) ? [mine] : []),
    ...all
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
      <div className={styles.bar}>
        <h3 className={styles.heading}>
          <span className={inlineMonthTitle}>{formatYearMonth(month)}</span>
        </h3>
        {calendarMenu}
      </div>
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

// カレンダーを追加: a name, then what it holds: plans of one's own from a
// ready-made set (推し活, 趣味・習いごと, くらし), whose patterns it starts
// with, or someone's shifts, which start with the shifts' own.
// What each kind makes stand out, said in a line and shown in a small
// month as the year page draws it (#1314): a シフト's days off tinted, a
// 予定's days with a plan barred. A tint always means 休み.
const sampleShiftOff = new Set([3, 4, 9, 13, 14, 19, 24, 25, 30]);
const samplePlans = new Set([5, 12, 19, 20, 23, 30]);

function KindPreview({
  note,
  markOf,
}: {
  note: string;
  markOf: (date: Date) => DayMark | undefined;
}) {
  return (
    <div className={styles.kind}>
      <p className={styles.kindNote}>{note}</p>
      <div className={styles.kindMonth}>
        <MiniMonth markOf={markOf} month={designToday} />
      </div>
    </div>
  );
}

export function AddCalendarSheet({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (name: string, kind: CalendarKind, set?: PlanSet) => void;
}) {
  const [name, setName] = useState("");
  const add = (kind: CalendarKind, fallback: string, set?: PlanSet) => {
    onAdd(name.trim() || fallback, kind, set);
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
        <h4 className={styles.group}>シフト</h4>
        <KindPreview
          markOf={(date) =>
            sampleShiftOff.has(date.getDate()) ? "off" : undefined
          }
          note="休みの日が目立ちます。次の休みやみんなの休みに使われます。"
        />
        <div className={optionList}>
          <OptionCard
            icon="👥"
            note="家族や同僚のシフトを入れておく"
            onClick={() => {
              add("person", "けんた");
            }}
            title="ほかの人のシフト"
          />
        </div>
        <h4 className={styles.group}>予定</h4>
        <KindPreview
          markOf={(date) =>
            samplePlans.has(date.getDate()) ? "plan" : undefined
          }
          note="予定のある日が目立ちます。"
        />
        <div className={optionList}>
          {planSets.map((set) => (
            <OptionCard
              icon={set.emoji}
              key={set.id}
              note={set.note}
              onClick={() => {
                add("plans", set.title, set);
              }}
              title={set.title}
            />
          ))}
        </div>
        <p className={styles.note}>
          予定の種類は、あとから足したり名前を変えたりできます。グループやウィジェット、端末カレンダーに出るのは「自分のシフト」だけです。
        </p>
      </div>
    </Sheet>
  );
}
