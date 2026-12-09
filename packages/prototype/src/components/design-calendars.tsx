import { Menu, useMenu } from "@ark-ui/react";
import { css } from "@pochical/styled-system/css";
import { CalendarDays, Check, Pencil, Plus } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import type { ReactNode } from "react";

import { editableBy, MINE } from "../lib/design-calendar-owners";
import { OWN_CALENDAR, planSets } from "../lib/design-calendars";
import type {
  AddedCalendar,
  Blanks,
  CalendarKind,
  PlanSet,
} from "../lib/design-calendars";
import { dateKey, monthAfter } from "../lib/design-days";
import type { Schedule } from "../lib/design-days";
import { useDevice } from "../lib/design-device";
import { memberPatternOf, meFrom } from "../lib/design-group-data";
import type { Group, Member, Profile } from "../lib/design-group-data";
import type { Pattern } from "../lib/design-patterns";
import { designToday } from "../lib/design-today";
import {
  OwnedCalendarSettings,
  RemoveCalendarRow,
  useCalendarOwners,
  useGroupCalendars,
} from "./design-calendar-owners";
import { DayRow, DayRowsTable, densityOf } from "./design-group-shifts-days";
import { BackButton, HeaderAction, PageHeader } from "./design-header";
import {
  AddRow,
  List,
  ListRow,
  listRow,
  SwitchRow,
  useRowClass,
} from "./design-list";
import { menuStyle } from "./design-menu";
import { MiniMonth } from "./design-mini-month";
import type { DayMark } from "./design-mini-month";
import { MonthName } from "./design-month-name";
import { PeriodSection } from "./design-period";
import { Sheet, SheetHeading } from "./design-sheet";
import { SortableList } from "./design-sortable-list";
import {
  Button,
  iconButtonStyle,
  Note,
  OptionCard,
  Screen,
  ScreenScroll,
  optionList,
} from "./design-ui";
import { PeriodDayStep, PeriodStep } from "./design-work-setup";

// Trying several calendars (#1314): which one the calendar tab shows, the
// person's own calendars side by side, and adding one.

const styles = {
  menuLabel: css({
    color: "text.secondary",
    fontSize: "13px",
    padding: "4px 12px",
  }),
  menuText: css({ flex: 1 }),
  // A hidden calendar's name, opening its settings, marked 非表示 under it.
  hiddenName: css({
    bg: "transparent",
    border: 0,
    color: "text.primary",
    cursor: "pointer",
    display: "flex",
    flex: 1,
    flexDirection: "column",
    padding: 0,
    textAlign: "start",
    textStyle: "body",
  }),
  hiddenMark: css({ color: "text.secondary", textStyle: "footnote" }),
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

export const OWN_NAME = "シフト";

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

// Ids in the order the person put the calendars in, any not placed yet
// after them as they come.
export function inOrder(ids: string[], order: readonly string[]) {
  const place = (id: string) => {
    const at = order.indexOf(id);
    return at === -1 ? order.length + ids.indexOf(id) : at;
  };
  return ids.toSorted((one, other) => place(one) - place(other));
}

// The calendars' 📅 (#1314), always at the end of the month's corner, in
// one piece of glass with 今月 and the save menu. One menu for home, held
// around both the month and the side-by-side view, so ticking a calendar
// that turns one into the other leaves it open: each view draws only its
// button (CalendarMenuButton). Its menu: the calendars shown on home, each
// ticked on or off (one on shows its month, more lay them out side by
// side, the last one staying on); カレンダーを追加; and カレンダーを編集…,
// the page of every calendar.
export function CalendarMenu({
  calendars,
  picked,
  order,
  onToggle,
  onAdd,
  onManage,
  children,
}: {
  calendars: AddedCalendar[];
  picked: readonly string[];
  order: readonly string[];
  onToggle: (id: string) => void;
  onAdd: () => void;
  onManage: () => void;
  children: ReactNode;
}) {
  const menu = useMenu({
    closeOnSelect: false,
    positioning: { gutter: 6, placement: "bottom-end" },
  });
  const all = useShownCalendars(calendars);
  const ids = inOrder(
    [OWN_CALENDAR, ...all.map((calendar) => calendar.id)],
    order
  );
  return (
    <Menu.RootProvider value={menu}>
      {children}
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
          <Menu.Item
            className={menuStyle.item}
            closeOnSelect
            onSelect={onManage}
            value="settings"
          >
            <Pencil aria-hidden="true" size={20} />
            <Menu.ItemText>カレンダーを編集…</Menu.ItemText>
          </Menu.Item>
        </Menu.Content>
      </Menu.Positioner>
    </Menu.RootProvider>
  );
}

// The 📅 itself, in whichever view is on.
export function CalendarMenuButton() {
  return (
    <Menu.Trigger aria-label="カレンダー" className={iconButtonStyle()}>
      <CalendarDays aria-hidden="true" size={21} />
    </Menu.Trigger>
  );
}

// カレンダーの設定 (#1314): every calendar the person has, their own, those
// added and the groups' they own or edit, those hidden from home among
// them, marked so and shown again here. A row opens that calendar's
// settings. 並べ替え puts them in the order the menu and the side-by-side
// view take. From the 📅's menu, over the calendar, and from 設定 ›
// カレンダー, as a page of 設定's: the content alone, in either screen.
export function CalendarsPage({
  calendars,
  order,
  back,
  onOrder,
  onBack,
  onAdd,
  onSettings,
}: {
  calendars: AddedCalendar[];
  order: readonly string[];
  // Where it goes back to.
  back: string;
  onOrder: (order: string[]) => void;
  onBack: () => void;
  onAdd: () => void;
  // A calendar's settings, pushed over the list.
  onSettings: (id: string) => void;
}) {
  const owners = useCalendarOwners();
  const rowClass = useRowClass(true);
  const [sorting, setSorting] = useState(false);
  const hidden = owners?.owners.hidden ?? [];
  const groupCalendars = owners ? editableBy(owners.owners) : [];
  const android = useDevice((state) => state.platform === "android");
  const named = [
    { id: OWN_CALENDAR, name: OWN_NAME },
    ...calendars,
    ...groupCalendars,
  ];
  const ids = inOrder(
    named.map((calendar) => calendar.id),
    order
  );
  const items = ids.map((id) => ({
    hidden: hidden.includes(id),
    id,
    name: named.find((calendar) => calendar.id === id)?.name ?? OWN_NAME,
  }));
  return (
    <>
      <PageHeader
        leading={
          <BackButton disabled={sorting} onClick={onBack}>
            {back}
          </BackButton>
        }
        trailing={
          <HeaderAction
            onClick={() => {
              setSorting(!sorting);
            }}
            prominent={sorting}
          >
            {sorting ? "完了" : "並べ替え"}
          </HeaderAction>
        }
        title="カレンダー"
      />
      {sorting ? (
        <SortableList
          items={items}
          label={(item) => item.name}
          onChange={(sorted) => {
            onOrder(sorted.map((item) => item.id));
          }}
        >
          {(item) => <span className={listRow.label}>{item.name}</span>}
        </SortableList>
      ) : (
        <List>
          {items.map((item) =>
            item.hidden ? (
              <div className={rowClass} data-list-row="" key={item.id}>
                <button
                  className={styles.hiddenName}
                  onClick={() => {
                    onSettings(item.id);
                  }}
                  type="button"
                >
                  {item.name}
                  <small className={styles.hiddenMark}>非表示</small>
                </button>
                <Button
                  aria-label={`「${item.name}」を表示する`}
                  onClick={() => {
                    owners?.setHidden(item.id, false);
                  }}
                  size="small"
                  variant="text"
                >
                  表示する
                </Button>
              </div>
            ) : (
              <ListRow
                key={item.id}
                label={item.name}
                onClick={() => {
                  onSettings(item.id);
                }}
              />
            )
          )}
        </List>
      )}
      {/* What Siri and the shortcuts read follows the order, rather
          than a choice of its own. */}
      {items.length > 1 && (
        <Note>
          {android
            ? "いちばん上のシフトのカレンダーを、ショートカットが使います"
            : "いちばん上のシフトのカレンダーを、Siri やショートカットが使います"}
        </Note>
      )}
      {!sorting && (
        <List>
          <AddRow label="カレンダーを追加" onClick={onAdd} />
        </List>
      )}
      <Note>
        {sorting
          ? "つまみを上下に動かして並べ替えます。カレンダーのメニューと、並べて見るときの列も、この順に並びます。"
          : "非表示のカレンダーは、ホームに出ません。グループの表には出ます。"}
      </Note>
    </>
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

// A calendar's settings (#1314), pushed over カレンダー's list as its
// rows' › say, with the way back to it. An added calendar's are home's
// own, as it is shown to no group: its name, its シフトの期間 if it holds
// shifts, hiding it from home, and removing it, which goes back to the
// list. One's own and the groups' are those the owners' sheet shows.
export function CalendarSettingsPage({
  id,
  calendars,
  onBack,
  onRename,
  onRemove,
}: {
  id: string;
  calendars: AddedCalendar[];
  onBack: () => void;
  onRename: (name: string) => void;
  onRemove: () => void;
}) {
  const owners = useCalendarOwners();
  const added = calendars.find((calendar) => calendar.id === id);
  const owned = owners?.owners.calendars.find(
    (calendar) => calendar.id === (id === OWN_CALENDAR ? MINE : id)
  );
  const hidden = owners?.owners.hidden ?? [];
  return (
    <>
      <PageHeader
        leading={<BackButton onClick={onBack}>カレンダー</BackButton>}
        title={added?.name ?? owned?.name ?? OWN_NAME}
      />
      {added ? (
        <div className={styles.form}>
          <input
            aria-label="名前"
            className={styles.field}
            defaultValue={added.name}
            key={added.id}
            onBlur={(event) => {
              const name = event.target.value.trim();
              if (name && name !== added.name) {
                onRename(name);
              }
            }}
          />
          {added.kind === "person" && <PeriodSection id={added.id} />}
          <List>
            <SwitchRow
              checked={hidden.includes(added.id)}
              detail="「カレンダーを編集」から、また表示できます"
              label="ホームに表示しない"
              onChange={(hide) => {
                owners?.setHidden(added.id, hide);
              }}
            />
          </List>
          <List>
            <RemoveCalendarRow name={added.name} onRemove={onRemove} />
          </List>
        </div>
      ) : (
        <OwnedCalendarSettings
          id={id === OWN_CALENDAR ? MINE : id}
          onDeleted={onBack}
        />
      )}
    </>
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
  order,
}: {
  order: readonly string[];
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
  // Laid out by the month, whatever each calendar's シフトの期間: the
  // columns share one list of days, and calendars of different periods
  // would have no page in common.
  const rows = inOrder(
    [OWN_CALENDAR, ...all.map((calendar) => calendar.id)],
    order
  )
    .filter((id) => picked.includes(id))
    .map((id) => {
      const calendar = all.find((one) => one.id === id);
      return calendar ? memberOf(calendar, blanksOf(id)) : mine;
    });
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
  onAdd: (
    name: string,
    kind: CalendarKind,
    set?: PlanSet,
    periodStart?: number
  ) => void;
}) {
  const [name, setName] = useState("");
  // A calendar of shifts asks its シフトの期間 first, as はじめの設定 does.
  const [asking, setAsking] = useState<"period" | "periodDay">();
  const add = (
    kind: CalendarKind,
    fallback: string,
    set?: PlanSet,
    periodStart?: number
  ) => {
    onAdd(name.trim() || fallback, kind, set, periodStart);
    setName("");
    setAsking(undefined);
  };
  if (asking) {
    return (
      <Sheet label="カレンダーを追加" onOpenChange={onOpenChange} open={open}>
        <div className={styles.form}>
          {asking === "period" ? (
            <PeriodStep
              first={false}
              onBack={() => {
                setAsking(undefined);
              }}
              onMidMonth={() => {
                setAsking("periodDay");
              }}
              onMonth={() => {
                add("person", "けんた", undefined, 1);
              }}
            />
          ) : (
            <PeriodDayStep
              first={false}
              onBack={() => {
                setAsking("period");
              }}
              onFinish={(start) => {
                add("person", "けんた", undefined, start);
              }}
            />
          )}
        </div>
      </Sheet>
    );
  }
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
              setAsking("period");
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
          予定の種類は、あとから足したり名前を変えたりできます。グループやウィジェット、端末カレンダーに出るのは「シフト」だけです。
        </p>
      </div>
    </Sheet>
  );
}
