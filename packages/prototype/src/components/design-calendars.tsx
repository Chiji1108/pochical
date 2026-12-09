import { Menu } from "@ark-ui/react";
import { css, cx } from "@pochical/styled-system/css";
import {
  CalendarDays,
  Check,
  ChevronDown,
  EyeOff,
  Plus,
  Settings,
} from "lucide-react";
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
import { dateKey, formatYearMonth, monthAfter } from "../lib/design-days";
import type { Schedule } from "../lib/design-days";
import { memberPatternOf, meFrom } from "../lib/design-group-data";
import type { Group, Member, Profile } from "../lib/design-group-data";
import type { Pattern } from "../lib/design-patterns";
import { useCalendarOwners, useGroupCalendars } from "./design-calendar-owners";
import { DayRow, DayRowsTable, densityOf } from "./design-group-shifts-days";
import { menuStyle } from "./design-menu";
import { inlineMonthTitle } from "./design-month-name";
import { Sheet, SheetHeading } from "./design-sheet";
import {
  barCapsule,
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
  // The calendar button's words, as wide as the bar spares them.
  named: css({ maxWidth: "200px", paddingInline: "12px" }),
  icon: css({ flexShrink: 0 }),
  name: css({
    fontSize: "15px",
    fontWeight: 600,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  }),
  chevron: css({ color: "text.tertiary", flexShrink: 0 }),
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

// Which calendars the calendar tab shows (#1314), from a trailing button
// beside the save menu, the two in one piece of glass as iOS 26 groups a
// bar's neighbors: 〔📅 推し活 ▾〕 naming the calendar shown, its icon
// alone while there is one. Its menu only picks:
// each calendar of one's own and of the groups' one edits on or off (one
// on shows its month, more lay them out side by side, the last one
// staying on), one to set beside the month's days (添えて見る), the
// calendars hidden from home to show again, then the settings of the one
// shown and adding one. Hiding is in a calendar's settings.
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
  // The button names the calendar shown once there is more than one, cut
  // short with … when long: 〔📅 推し活 ▾〕; with one, its icon alone.
  const several = ids.length > 1;
  const shownNames = shown.map((id) => nameOf(all, id)).join("・");
  return (
    <Menu.Root
      closeOnSelect={false}
      positioning={{ gutter: 6, placement: "bottom-end" }}
    >
      <Menu.Trigger
        aria-label={`表示するカレンダー: ${shownNames}`}
        className={several ? cx(barCapsule, styles.named) : iconButtonStyle()}
      >
        <CalendarDays aria-hidden="true" className={styles.icon} size={21} />
        {several && (
          <>
            <span className={styles.name}>{shownNames}</span>
            <ChevronDown
              aria-hidden="true"
              className={styles.chevron}
              size={16}
            />
          </>
        )}
      </Menu.Trigger>
      <Menu.Positioner>
        <Menu.Content className={menuStyle.content}>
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
            {owners && hidden > 0 && (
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
            )}
          </Menu.ItemGroup>
          {one !== undefined && !groupShown && (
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
          <Menu.Separator className={menuStyle.separator} />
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
          <Menu.Item
            className={menuStyle.item}
            closeOnSelect
            onSelect={onAdd}
            value="add"
          >
            <Plus aria-hidden="true" size={20} />
            <Menu.ItemText>カレンダーを追加</Menu.ItemText>
          </Menu.Item>
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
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
  switcher,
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
  // The bar's calendar menu, as on the month.
  switcher: ReactNode;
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
        {switcher}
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
        <h4 className={styles.group}>自分の予定</h4>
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
        <h4 className={styles.group}>ほかの人</h4>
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
        <p className={styles.note}>
          予定の種類は、あとから足したり名前を変えたりできます。グループやウィジェット、端末カレンダーに出るのは「自分のシフト」だけです。
        </p>
      </div>
    </Sheet>
  );
}
