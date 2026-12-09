import { Menu } from "@ark-ui/react";
import { css } from "@pochical/styled-system/css";
import { CalendarDays, Check, EyeOff, Plus, Settings } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import type { ReactNode } from "react";

import { MINE } from "../lib/design-calendar-owners";
import { OWN_CALENDAR, planSets } from "../lib/design-calendars";
import type {
  AddedCalendar,
  Blanks,
  CalendarKind,
  PlanSet,
} from "../lib/design-calendars";
import { dateKey, monthAfter } from "../lib/design-days";
import type { Schedule } from "../lib/design-days";
import { memberPatternOf, meFrom } from "../lib/design-group-data";
import type { Group, Member, Profile } from "../lib/design-group-data";
import type { Pattern } from "../lib/design-patterns";
import { designToday } from "../lib/design-today";
import { useCalendarOwners, useGroupCalendars } from "./design-calendar-owners";
import { DayRow, DayRowsTable, densityOf } from "./design-group-shifts-days";
import { List, ListRow, SwitchRow } from "./design-list";
import { menuStyle } from "./design-menu";
import { MiniMonth } from "./design-mini-month";
import type { DayMark } from "./design-mini-month";
import { MonthName } from "./design-month-name";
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
  field: css({
    bg: "fill.quaternary",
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

// The calendars home shows besides one's own (#1314): those added and the
// groups' one owns or edits, less those hidden from home.
export function useShownCalendars(calendars: AddedCalendar[]) {
  const hidden = useCalendarOwners()?.owners.hidden ?? [];
  return [
    ...calendars.filter((calendar) => !hidden.includes(calendar.id)),
    ...useGroupCalendars(),
  ];
}

// The calendars' 📅 (#1314), always at the end of the month's corner, in
// one piece of glass with 今月 and the save menu, and where they are all
// managed. Its menu: the calendars, each turned on or off with a check
// (one on shows its month, more lay them out side by side, the last one
// staying on); then adding one, the settings of the one on (with more on,
// of the one picked among them), and the calendars hidden from home, to
// show again. Hiding is in a calendar's settings.
export function CalendarMenu({
  calendars,
  picked,
  onToggle,
  onAdd,
  onSettings,
}: {
  calendars: AddedCalendar[];
  picked: readonly string[];
  onToggle: (id: string) => void;
  onAdd: () => void;
  // An added calendar's settings, which are home's rather than a group's.
  onSettings: (id: string) => void;
}) {
  const owners = useCalendarOwners();
  const all = useShownCalendars(calendars);
  const ids = [OWN_CALENDAR, ...all.map((calendar) => calendar.id)];
  const on = ids.filter((id) => picked.includes(id));
  const hidden = owners?.owners.hidden.length ?? 0;
  const openSettings = (id: string) => {
    if (calendars.some((calendar) => calendar.id === id)) {
      onSettings(id);
      return;
    }
    owners?.openCalendar(id === OWN_CALENDAR ? MINE : id);
  };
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
          {ids.length > 1 && (
            <>
              <Menu.ItemGroup>
                <Menu.ItemGroupLabel className={styles.menuLabel}>
                  表示するカレンダー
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
              <Menu.Separator className={menuStyle.separator} />
            </>
          )}
          <Menu.Item
            className={menuStyle.item}
            closeOnSelect
            onSelect={onAdd}
            value="add"
          >
            <Plus aria-hidden="true" size={20} />
            <Menu.ItemText>カレンダーを追加</Menu.ItemText>
          </Menu.Item>
          {on.length === 1 && (
            <Menu.Item
              className={menuStyle.item}
              closeOnSelect
              onSelect={() => {
                openSettings(on[0] ?? OWN_CALENDAR);
              }}
              value="settings"
            >
              <Settings aria-hidden="true" size={20} />
              <Menu.ItemText>カレンダーの設定</Menu.ItemText>
            </Menu.Item>
          )}
          {on.length > 1 && (
            <>
              <Menu.Separator className={menuStyle.separator} />
              <Menu.ItemGroup>
                <Menu.ItemGroupLabel className={styles.menuLabel}>
                  カレンダーの設定
                </Menu.ItemGroupLabel>
                {on.map((id) => (
                  <Menu.Item
                    className={menuStyle.item}
                    closeOnSelect
                    key={id}
                    onSelect={() => {
                      openSettings(id);
                    }}
                    value={`settings-${id}`}
                  >
                    <Settings aria-hidden="true" size={20} />
                    <Menu.ItemText className={styles.menuText}>
                      {nameOf(all, id)}
                    </Menu.ItemText>
                  </Menu.Item>
                ))}
              </Menu.ItemGroup>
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

// Which calendar the month is of, small beside its year (#1314): its
// name, or how many are side by side; nothing while one's own is the only
// one.
export function CalendarLabel({
  calendars,
  picked,
}: {
  calendars: AddedCalendar[];
  picked: readonly string[];
}) {
  const all = useShownCalendars(calendars);
  if (all.length === 0) {
    return null;
  }
  const label =
    picked.length > 1
      ? `${picked.length}つのカレンダー`
      : nameOf(all, picked[0] ?? OWN_CALENDAR);
  return <> · {label}</>;
}

// An added calendar's settings (#1314), home's own as it is shown to no
// group: its name, hiding it from home, and removing it.
export function AddedCalendarSheet({
  calendar,
  onClose,
  onRename,
  onRemove,
}: {
  calendar: AddedCalendar | undefined;
  onClose: () => void;
  onRename: (name: string) => void;
  onRemove: () => void;
}) {
  const owners = useCalendarOwners();
  return (
    <Sheet
      label="カレンダーの設定"
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
      open={calendar !== undefined}
    >
      {calendar && (
        <>
          <SheetHeading onClose={onClose} title={calendar.name} />
          <div className={styles.form}>
            <input
              aria-label="名前"
              className={styles.field}
              defaultValue={calendar.name}
              key={calendar.id}
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (name && name !== calendar.name) {
                  onRename(name);
                }
              }}
            />
            <List>
              <SwitchRow
                checked={false}
                detail="非表示のカレンダーから、また表示できます"
                label="ホームに表示しない"
                onChange={() => {
                  owners?.setHidden(calendar.id, true);
                  onClose();
                }}
              />
            </List>
            <List>
              <ListRow danger label="カレンダーを消す" onClick={onRemove} />
            </List>
          </div>
        </>
      )}
    </Sheet>
  );
}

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
  calendarLabel,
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
  // The 📅, and the label beside the year, as on the month.
  calendarMenu: ReactNode;
  calendarLabel: ReactNode;
}) {
  const all = useShownCalendars(calendars);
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
          <MonthName calendar={calendarLabel} month={month} />
        </h3>
        {calendarMenu}
      </div>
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
