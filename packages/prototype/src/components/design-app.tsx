import { useRef, useState } from "react";

import {
  BlanksContext,
  blanksOfKind,
  newCalendar,
  OWN_CALENDAR,
  sampleCalendars,
} from "../lib/design-calendars";
import type { AddedCalendar, Blanks } from "../lib/design-calendars";
import { AppFeaturesContext, everyFeature } from "../lib/design-features";
import type { AppFeatures } from "../lib/design-features";
import {
  bookOf,
  patternsInUse,
  OwnPatternsContext,
  PatternsContext,
  presetPatterns,
} from "../lib/design-patterns";
import type { PatternBook } from "../lib/design-patterns";
import {
  UserStoreContext,
  useShownDays,
  useUser,
} from "../lib/design-user-store";
import type { DesignVariants } from "../lib/design-variants";
import { useWorkChanges } from "../lib/design-work-changes";
import { DesignCalendar } from "./design-calendar";
import type { Entering } from "./design-calendar";
import { CalendarOwners, useGroupCalendars } from "./design-calendar-owners";
import {
  AddCalendarSheet,
  AddedCalendarSheet,
  CalendarLabel,
  CalendarMenu,
  CalendarMenuButton,
  CalendarsPage,
  SideBySide,
  useFollow,
} from "./design-calendars";
import { DesignGroup } from "./design-group";
import type { GroupStart } from "./design-group";
import { JoinScreen } from "./design-group-join";
import { CalendarPeriodsContext, ShownPeriodContext } from "./design-pages";
import { Phone } from "./design-phone";
import { DesignSettings } from "./design-settings";
import type { SettingsPage } from "./design-settings";
import { PhoneContext } from "./design-sheet";
import type { Tab } from "./design-tab-bar";
import { useThemeStyle } from "./design-theme";
import { PhoneToasts, ToastContext, usePhoneToaster } from "./design-toast";
import { Screen, ScreenScroll, SettingsLists } from "./design-ui";

// An added calendar on the calendar tab: its own days and patterns, read
// from the store around it, entered as the person's own are.
function AddedCalendarScreen(
  props: Omit<Parameters<typeof DesignCalendar>[0], "schedule">
) {
  const schedule = useShownDays(props.month);
  const patterns = useUser((state) => state.patterns);
  return (
    <PatternsContext value={{ ...presetPatterns, ...bookOf(patterns) }}>
      <OwnPatternsContext value={patternsInUse(patterns)}>
        <DesignCalendar {...props} ownShifts={false} schedule={schedule} />
      </OwnPatternsContext>
    </PatternsContext>
  );
}

// A group's calendar one owns or edits, picked on the calendar tab: drawn
// and entered as an added calendar is, from a store of its own.
function GroupCalendarScreen({
  id,
  ...props
}: { id: string } & Omit<Parameters<typeof DesignCalendar>[0], "schedule">) {
  const calendar = useGroupCalendars().find((one) => one.id === id);
  if (!calendar) {
    return null;
  }
  return (
    <UserStoreContext key={calendar.id} value={calendar.store}>
      <AddedCalendarScreen {...props} />
    </UserStoreContext>
  );
}

// One person's phone. Their data comes from the nearest UserStoreContext,
// so two phones under one store show the same person.
export function DesignApp({
  entering,
  groupOthers,
  initialEditing,
  initialDay = 1,
  initialMonth = 8,
  variants,
  pendingInvite = false,
  initialTab = "calendar",
  initialSettingsPage,
  initialGroupId,
  initialGroupPage,
  initialDetail,
  initialCalendarAdd,
  fullScreen = false,
  features = everyFeature,
}: {
  // What the site's top page sets by how far it is scrolled: entering as the
  // page tells it, and how many of a group's other members have joined so
  // far, everyone without.
  entering?: Entering;
  groupOthers?: number;
  initialEditing: boolean;
  // The day entering starts on, as the top page opens on its first blank.
  initialDay?: number;
  // On /try: filling a real phone's screen rather than a pictured one.
  fullScreen?: boolean;
  initialMonth?: number;
  variants: DesignVariants;
  // For the flow diagrams: a tab, and a settings page, to open on.
  initialTab?: Tab;
  initialSettingsPage?: SettingsPage;
  // And the group tab's page: its hub, the shift table or the group chat,
  // of the group named, the first of the samples' without.
  initialGroupId?: string;
  initialGroupPage?: GroupStart;
  // A day of initialMonth to open on picked, its week folded out of the
  // month with the day's details under it, as a reminder opens it.
  initialDetail?: Date;
  // The calendar with 端末カレンダーに追加 open over it, as the top page
  // shows it: 自動で反映 on when `reflecting`.
  initialCalendarAdd?: boolean | "reflecting";
  // A group's invitation link was opened: ask about joining, in a screen
  // over the calendar.
  pendingInvite?: boolean;
  // What it offers besides the calendar. The top page's offers nothing
  // else: a visitor picks and enters shifts, and nothing leads away.
  features?: AppFeatures;
}) {
  const phoneRef = useRef<HTMLDivElement>(null);
  const { say: toast, toaster } = usePhoneToaster();
  const themeStyle = useThemeStyle();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [joining, setJoining] = useState(pendingInvite);
  const groups = useUser((state) => state.groups);
  const setGroups = useUser((state) => state.setGroups);
  // The group the group tab opens on, like one just joined from a link.
  const [openGroup, setOpenGroup] = useState(initialGroupId);
  const profile = useUser((state) => state.profile);
  const setProfile = useUser((state) => state.setProfile);
  const rules = useUser((state) => state.rules);
  // The month in view on the calendar. The days as every tab shows them
  // are worked out through it, however far ahead it is.
  const [month, setMonth] = useState(() => new Date(2026, initialMonth, 1));
  const schedule = useShownDays(month);
  const { changeJob, putOrder, removeOrder } = useWorkChanges(schedule);
  const ownPatterns = useUser((state) => state.patterns);
  // The person's own patterns, over the ready-made ones that templates
  // and samples name.
  const book: PatternBook = { ...presetPatterns, ...bookOf(ownPatterns) };
  // Trying several calendars (#1314), where the app offers more than the
  // calendar: the one shown, the person's own unless they picked another.
  const [calendars, setCalendars] = useState(() =>
    sampleCalendars(new Date(2026, initialMonth, 1))
  );
  // The calendars picked among the chips: one shows its month, more lay
  // them out side by side. Never none: the last one stays on.
  const [picked, setPicked] = useState<string[]>([OWN_CALENDAR]);
  const [adding, setAdding] = useState(false);
  useFollow(calendars);
  const sideBySide = picked.length > 1;
  const added = calendars.find((calendar) => calendar.id === picked[0]);
  // What each calendar's blank days mean, set apart from what its kind
  // starts with by 空いた日はいつも休み.
  const [blanksSet, setBlanksSet] = useState<Record<string, Blanks>>({});
  // Each calendar of shifts' シフトの期間 but the person's own, which is in
  // the settings (#1314).
  const [periods, setPeriods] = useState<Record<string, number>>({});
  const calendarPeriods = {
    of: (id: string) => periods[id] ?? 1,
    set: (id: string, start: number) => {
      setPeriods((now) => ({ ...now, [id]: start }));
    },
  };
  const blanksOf = (id: string): Blanks => {
    const kind = calendars.find((calendar) => calendar.id === id)?.kind;
    return blanksSet[id] ?? (kind ? blanksOfKind(kind) : "unentered");
  };
  const blanksFor = (id: string) => ({
    blanks: blanksOf(id),
    onAlwaysOff: () => {
      setBlanksSet((now) => ({ ...now, [id]: "off" }));
      toast("空いた日を休みとして数えます");
    },
  });
  // An added calendar whose settings are open.
  const [settingsOf, setSettingsOf] = useState<string>();
  // The calendars in the person's order (並べ替え), and カレンダーの設定
  // open over the tab it was opened from.
  const [order, setOrder] = useState<string[]>([]);
  const [managing, setManaging] = useState(false);
  const calendarsPage = (back: string, onBack: () => void) => (
    <CalendarsPage
      back={back}
      calendars={calendars}
      onAdd={() => {
        setAdding(true);
      }}
      onBack={onBack}
      onOrder={setOrder}
      onSettings={setSettingsOf}
      order={order}
    />
  );
  const calendarMenu = features.has("group") ? (
    <CalendarMenuButton />
  ) : undefined;
  const calendarLabel = features.has("group") ? (
    <CalendarLabel calendars={calendars} picked={picked} />
  ) : undefined;
  const unpick = (id: string) => {
    setPicked((now) => {
      const rest = now.filter((one) => one !== id);
      return rest.length > 0 ? rest : [OWN_CALENDAR];
    });
  };
  const calendarProps = {
    calendarAccess: variants.calendarAccess,
    covered: joining || sideBySide || managing,
    initialDay,
    initialEditing,
    month,
    onMonth: setMonth,
    onTab: setTab,
    shown: tab === "calendar",
    // One 📅 at a time, the view's on top.
    calendarMenu: sideBySide ? undefined : calendarMenu,
    calendarLabel,
  };
  return (
    <AppFeaturesContext value={features}>
      <PatternsContext value={book}>
        <OwnPatternsContext value={patternsInUse(ownPatterns)}>
          <PhoneContext value={phoneRef}>
            <ToastContext value={toast}>
              <Phone fullScreen={fullScreen} ref={phoneRef} style={themeStyle}>
                <CalendarPeriodsContext value={calendarPeriods}>
                  <CalendarOwners
                    key={`${variants.shopViewer}-${variants.handoverSample}`}
                    rowLabel={variants.rowLabel}
                    sample={variants.handoverSample}
                    added={calendars}
                    onHidden={unpick}
                    viewer={variants.shopViewer}
                  >
                    {tab === "settings" && (
                      <DesignSettings
                        initialPage={initialSettingsPage}
                        onChangeJob={changeJob}
                        onPutRule={putOrder}
                        onRemoveRule={removeOrder}
                        onProfile={setProfile}
                        calendarsPage={(onBack) =>
                          calendarsPage("設定", onBack)
                        }
                        onTab={setTab}
                        patterns={ownPatterns}
                        profile={profile}
                        rules={rules}
                        schedule={schedule}
                      />
                    )}
                    {tab === "group" && (
                      <DesignGroup
                        initialGroupId={openGroup}
                        initialPage={initialGroupPage}
                        others={groupOthers}
                        photoFetch={variants.photoFetch}
                        photoSend={variants.photoSend}
                        scanResult={variants.scanResult}
                        onTab={setTab}
                        patterns={ownPatterns}
                        profile={profile}
                        schedule={schedule}
                      />
                    )}
                    {joining && (
                      <SettingsLists>
                        <JoinScreen
                          onClose={() => {
                            setJoining(false);
                          }}
                          onJoin={(joined) => {
                            setGroups([...groups, joined]);
                            setJoining(false);
                            setOpenGroup(joined.id);
                            setTab("group");
                            toast(`「${joined.name}」に参加しました`);
                          }}
                          profile={profile}
                        />
                      </SettingsLists>
                    )}
                    <CalendarMenu
                      calendars={calendars}
                      onAdd={() => {
                        setAdding(true);
                      }}
                      onManage={() => {
                        setManaging(true);
                      }}
                      onToggle={(id) => {
                        setPicked((now) => {
                          if (!now.includes(id)) {
                            return [...now, id];
                          }
                          return now.length === 1
                            ? now
                            : now.filter((one) => one !== id);
                        });
                      }}
                      order={order}
                      picked={picked}
                    >
                      <ShownPeriodContext
                        value={
                          picked[0] === OWN_CALENDAR
                            ? undefined
                            : calendarPeriods.of(picked[0])
                        }
                      >
                        <BlanksContext value={blanksFor(picked[0])}>
                          {added && (
                            <UserStoreContext
                              key={added.id}
                              value={added.store}
                            >
                              <AddedCalendarScreen {...calendarProps} />
                            </UserStoreContext>
                          )}
                          {!added && picked[0] !== OWN_CALENDAR && (
                            <GroupCalendarScreen
                              id={picked[0]}
                              {...calendarProps}
                            />
                          )}
                          {!added && picked[0] === OWN_CALENDAR && (
                            <DesignCalendar
                              {...calendarProps}
                              entering={entering}
                              initialCalendarAdd={initialCalendarAdd}
                              initialDetail={initialDetail}
                              key={OWN_CALENDAR}
                              schedule={schedule}
                            />
                          )}
                        </BlanksContext>
                      </ShownPeriodContext>
                      {sideBySide && tab === "calendar" && !managing && (
                        <SideBySide
                          blanksOf={blanksOf}
                          calendars={calendars}
                          onMonth={setMonth}
                          calendarLabel={calendarLabel}
                          calendarMenu={calendarMenu}
                          month={month}
                          order={order}
                          patterns={ownPatterns}
                          picked={picked}
                          profile={profile}
                          schedule={schedule}
                        />
                      )}
                    </CalendarMenu>
                    {managing && (
                      <SettingsLists>
                        <Screen>
                          <ScreenScroll>
                            {calendarsPage("カレンダー", () => {
                              setManaging(false);
                            })}
                          </ScreenScroll>
                        </Screen>
                      </SettingsLists>
                    )}
                    <AddCalendarSheet
                      onAdd={(name, kind, set, periodStart) => {
                        const calendar: AddedCalendar = newCalendar(
                          `added-${calendars.length}`,
                          name,
                          kind,
                          {},
                          set
                        );
                        if (periodStart !== undefined) {
                          calendarPeriods.set(calendar.id, periodStart);
                        }
                        setCalendars([...calendars, calendar]);
                        setPicked([calendar.id]);
                        setAdding(false);
                        toast(`「${name}」を追加しました`);
                      }}
                      onOpenChange={setAdding}
                      open={adding}
                    />
                    <AddedCalendarSheet
                      calendar={calendars.find((one) => one.id === settingsOf)}
                      onClose={() => {
                        setSettingsOf(undefined);
                      }}
                      onRemove={() => {
                        const gone = calendars.find(
                          (one) => one.id === settingsOf
                        );
                        if (!gone) {
                          return;
                        }
                        setCalendars((now) =>
                          now.filter((one) => one.id !== gone.id)
                        );
                        unpick(gone.id);
                        setSettingsOf(undefined);
                        toast(`「${gone.name}」を消しました`);
                      }}
                      onRename={(name) => {
                        setCalendars((now) =>
                          now.map((one) =>
                            one.id === settingsOf ? { ...one, name } : one
                          )
                        );
                      }}
                    />
                  </CalendarOwners>
                </CalendarPeriodsContext>
                <PhoneToasts toaster={toaster} />
              </Phone>
            </ToastContext>
          </PhoneContext>
        </OwnPatternsContext>
      </PatternsContext>
    </AppFeaturesContext>
  );
}
