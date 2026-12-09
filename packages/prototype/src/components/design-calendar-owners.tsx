import { css, cx } from "@pochical/styled-system/css";
import { CalendarSync } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import type { ComponentProps, ReactNode } from "react";

import {
  canEnter,
  COUPLE,
  editableBy,
  editorsIn,
  EnterDayContext,
  isOwner,
  MINE,
  ownerPeople,
  SHOP,
  patternsOf,
  peopleIn,
  sampleOwners,
  shiftOn,
  shownIn,
  withCalendar,
  withHandover,
  withOwner,
  withShare,
  withShown,
} from "../lib/design-calendar-owners";
import type {
  Editors,
  Handover,
  HandoverSample,
  OwnedCalendar,
  Owners,
  ShopViewer,
} from "../lib/design-calendar-owners";
import type { AddedCalendar } from "../lib/design-calendars";
import { dateKey, formatDay, monthAfter } from "../lib/design-days";
import type { OwnDays } from "../lib/design-days";
import {
  chatKey,
  groupChat,
  memberPatternOf,
  withNotice,
} from "../lib/design-group-data";
import type { Member, Message } from "../lib/design-group-data";
import { designToday } from "../lib/design-today";
import { createUserStore, useUser } from "../lib/design-user-store";
import type { RowLabel } from "../lib/design-variants";
import { ChoiceList, ChoiceRow, Tag } from "./design-choices";
import { PhotoAvatar } from "./design-group-parts";
import { profileIn } from "./design-group-settings";
import { List, ListRow, listRow, SwitchRow, useRowClass } from "./design-list";
import { PeriodSection } from "./design-period";
import {
  ConfirmDialog,
  Sheet,
  sheetBody,
  SheetHeading,
  sheetLead,
} from "./design-sheet";
import { ToastContext } from "./design-toast";
import { Button, Note, Section } from "./design-ui";

// Who a calendar is whose and who enters it (#1314), on the screens that
// show it: a calendar's settings (持ち主 and 編集できる人 at the top, each
// with its own way to change it, then each group it is shown to), 持ち主を
// 変える, the cards in a group's chat that change its owner, 受け取る, a
// group's rows of calendars, and leaving a group as the owner of a
// calendar others enter. The sample is a shop of three
// (店長, Aさん, Bさん) and a couple, seen by whom /demo picks.

type Api = {
  owners: Owners;
  nameIn: (person: string, groupId: string) => string;
  // A group's table: a row a calendar shown to it, or nothing for a group
  // the sample does not cover.
  rowsOf: (groupId: string, me: Member) => Member[] | undefined;
  // A group's people besides the one looking.
  othersIn: (groupId: string) => Member[] | undefined;
  openCalendar: (id: string) => void;
  // What a calendar's settings are drawn with, the main of what
  // openCalendar opens (OwnedCalendarSettings).
  settingsOf: (id: string) => SettingsProps | undefined;
  // Hiding a calendar from one's own home, or showing it again, and the
  // list of those hidden, to show again.
  setHidden: (id: string, hidden: boolean) => void;
  openHidden: () => void;
  openShare: (id: string, groupId: string) => void;
  // Asks first when leaving would leave others entering a calendar of
  // yours: false when there is nothing to ask.
  askBeforeLeaving: (groupId: string, leave: () => void) => boolean;
  // A card's answers: 受け取る, 持ち主を変える to the one who asked, and
  // calling it off.
  receive: (handover: Handover) => void;
  give: (handover: Handover) => void;
  cancel: (handover: Handover) => void;
};

const OwnersContext = createContext<Api | undefined>(undefined);

type SettingsProps = Omit<
  ComponentProps<typeof CalendarSheet>,
  "onClose" | "onGive" | "step"
>;

// A calendar's settings, the main of what openCalendar opens, drawn
// under a page's heading (カレンダー's detail, #1314): its steps, as
// 編集できる人 or 持ち主を変える, still open in the sheet over it.
// Deleting it calls onDeleted, for the page to go back.
export function OwnedCalendarSettings({
  id,
  onDeleted,
}: {
  id: string;
  onDeleted: () => void;
}) {
  const props = useCalendarOwners()?.settingsOf(id);
  if (!props) {
    return null;
  }
  return (
    <CalendarSheet
      {...props}
      heading={false}
      onClose={() => undefined}
      onDelete={() => {
        props.onDelete();
        onDeleted();
      }}
      onGive={() => undefined}
      step={{ name: "main" }}
    />
  );
}

export function useCalendarOwners() {
  return useContext(OwnersContext);
}

// The groups' calendars one owns or edits and has not hidden, as home's
// calendars are: each with a store of its own, made once, holding its
// days around today, so the calendar screen draws and enters it as it
// does the person's own.
export function useGroupCalendars(): AddedCalendar[] {
  const api = useCalendarOwners();
  const made = useRef(new Map<string, AddedCalendar>());
  if (!api) {
    return [];
  }
  return editableBy(api.owners)
    .filter((calendar) => !api.owners.hidden.includes(calendar.id))
    .map((calendar) => {
      const kept = made.current.get(calendar.id);
      if (kept) {
        return kept;
      }
      const days: OwnDays = {};
      for (let offset = -3; offset <= 3; offset += 1) {
        const month = monthAfter(designToday, offset);
        const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
        for (let day = 1; day <= last.getDate(); day += 1) {
          const date = new Date(month.getFullYear(), month.getMonth(), day);
          const shift = shiftOn(calendar, date);
          if (shift) {
            days[dateKey(date)] = { shift };
          }
        }
      }
      const added: AddedCalendar = {
        id: calendar.id,
        kind: calendar.kind === "plans" ? "plans" : "person",
        name: calendar.name,
        store: createUserStore({
          patterns: patternsOf(calendar),
          profile: { name: calendar.name },
          rules: [],
          schedule: days,
        }),
      };
      made.current.set(calendar.id, added);
      return added;
    });
}

const styles = {
  card: css({
    alignItems: "center",
    alignSelf: "center",
    bg: "background.card",
    borderRadius: "xl",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    margin: "8px auto",
    maxWidth: "85%",
    outline: "1px solid token(colors.border.default)",
    outlineOffset: "-1px",
    padding: "16px",
    textAlign: "center",
  }),
  cardIcon: css({ color: "accent.default" }),
  cardText: css({ margin: 0, textStyle: "subheadline" }),
  owner: css({ alignItems: "center", display: "inline-flex", gap: "8px" }),
  control: css({ flexShrink: 0, marginRight: "-12px" }),
  actions: css({ display: "flex", flexDirection: "column", gap: "8px" }),
  body: css({ display: "flex", flexDirection: "column", gap: "24px" }),
  line: css({
    alignSelf: "center",
    color: "text.tertiary",
    margin: "8px auto",
    maxWidth: "85%",
    textAlign: "center",
    textStyle: "caption",
  }),
};

// What a sheet over the screens shows: a calendar's settings at one of
// its steps, 受け取る, entering a day, or leaving a group.
type Opened =
  | { kind: "calendar"; id: string; step: Step }
  | { kind: "receive"; handover: string }
  | { kind: "enter"; id: string; date: Date }
  | { kind: "leave"; groupId: string; leave: () => void }
  | { kind: "hidden" };

// The calendar's settings, who enters it in the groups given, one
// group's rows alone (from that group's settings), and 持ち主を変える:
// whom to (unless someone asked), then what it changes.
type Step =
  | { name: "main" }
  | { name: "editors"; groupIds: string[]; back: Step }
  | { name: "share"; groupId: string }
  | { name: "owner"; to?: string; asked?: string };

export function CalendarOwners({
  viewer,
  rowLabel,
  sample,
  added,
  onHidden,
  children,
}: {
  // Home's added calendars, which hide from it and show again as these do.
  added: { id: string; name: string }[];
  viewer: ShopViewer;
  rowLabel: RowLabel;
  // The handover the shop's chat starts with.
  sample: HandoverSample;
  // A calendar hidden from home, which home stops showing.
  onHidden?: (id: string) => void;
  children: ReactNode;
}) {
  const [owners, setOwners] = useState(() => sampleOwners(viewer, sample));
  const [opened, setOpened] = useState<Opened>();
  const groups = useUser((state) => state.groups);
  const profile = useUser((state) => state.profile);
  const setChats = useUser((state) => state.setChats);
  const toast = useContext(ToastContext);
  const { me } = owners;
  const nameIn = (person: string, groupId: string) => {
    if (person !== me) {
      return ownerPeople[person]?.name ?? person;
    }
    const group = groups.find((one) => one.id === groupId);
    return group ? profileIn(group, profile).name : profile.name;
  };
  const photoOf = (person: string, groupId: string) => {
    if (person !== me) {
      return ownerPeople[person]?.photo;
    }
    const group = groups.find((one) => one.id === groupId);
    return group ? profileIn(group, profile).photo : profile.photo;
  };
  const covers = (groupId: string) => peopleIn(groupId, me).length > 0;
  const calendarOf = (id: string) =>
    owners.calendars.find((calendar) => calendar.id === id);
  // Who enters it, as its settings and its row say: everyone in a group,
  // or its editors by name.
  const enteredBy = (calendar: OwnedCalendar, groupId: string) => {
    if (calendar.shares[groupId]?.editors === "everyone") {
      return groupId === COUPLE ? "ふたりで編集" : "みんなで編集";
    }
    const names = editorsIn(calendar, groupId, me).map((person) =>
      nameIn(person, groupId)
    );
    return `${names.join("・")}が編集`;
  };
  // Who enters it in a group by name, its owner among them as （持ち主）.
  const enterers = (calendar: OwnedCalendar, groupId: string) =>
    editorsIn(calendar, groupId, me)
      .map((person) =>
        person === calendar.owner
          ? `${nameIn(person, groupId)}（持ち主）`
          : nameIn(person, groupId)
      )
      .join("・");
  // Who enters it in each group it is shown to once its owner is
  // changed: the same people as now.
  const editorsAfter = (calendar: OwnedCalendar, to: string) =>
    Object.keys(calendar.shares).map((groupId) => ({
      groupId,
      names: enterers(withOwner(calendar, to), groupId),
    }));
  const memberOf = (calendar: OwnedCalendar, groupId: string): Member => {
    const owner = nameIn(calendar.owner, groupId);
    // Someone's own shifts, or one given to the one it is named for, go by
    // its owner's face and name; one kept for someone else is labeled by
    // whichever /demo picks.
    const plain = calendar.own === true || owner === calendar.name;
    const base = {
      enters: canEnter(calendar, groupId, me),
      id: calendar.id,
      patterns: patternsOf(calendar).map(memberPatternOf),
      shiftOn: (date: Date) => shiftOn(calendar, date),
    };
    if (plain) {
      return {
        ...base,
        me: calendar.owner === me,
        name: owner,
        photo: photoOf(calendar.owner, groupId),
      };
    }
    if (rowLabel === "of") {
      return {
        ...base,
        name: `${calendar.name}（${owner}のカレンダー）`,
        photo: photoOf(calendar.owner, groupId),
      };
    }
    return {
      ...base,
      name: calendar.name,
      note: enteredBy(calendar, groupId),
    };
  };
  const rowsOf = (groupId: string, mine: Member) => {
    if (!covers(groupId)) {
      return;
    }
    return shownIn(owners, groupId).map((calendar) =>
      calendar.id === MINE ? mine : memberOf(calendar, groupId)
    );
  };
  const othersIn = (groupId: string) => {
    if (!covers(groupId)) {
      return;
    }
    return peopleIn(groupId, me)
      .filter((person) => person !== me)
      .map((person): Member => {
        const own = owners.calendars.find(
          (calendar) =>
            calendar.own === true &&
            calendar.owner === person &&
            groupId in calendar.shares
        );
        return {
          id: person,
          name: nameIn(person, groupId),
          patterns: patternsOf(own ?? owners.calendars[0]).map(memberPatternOf),
          photo: photoOf(person, groupId),
          shiftOn: (date) => (own ? shiftOn(own, date) : undefined),
        };
      });
  };
  const change = (
    id: string,
    edit: (calendar: OwnedCalendar) => OwnedCalendar
  ) => {
    setOwners((now) => withCalendar(now, id, edit));
  };
  // A line in a group's chat: a card, or the app's words.
  const post = (groupId: string, handover: string) => {
    setChats((all) => {
      const key = chatKey(groupId, groupChat);
      const chat = all[key] ?? { messages: [], unread: 0 };
      const line: Message = {
        content: { id: handover, kind: "handover" },
        from: "me",
        id: `handover-${handover}`,
        time: "12:00",
        when: "今日",
      };
      return { ...all, [key]: { ...chat, messages: [...chat.messages, line] } };
    });
  };
  // A group both are in, where the card goes: one the calendar is shown
  // to first.
  const groupFor = (calendar: OwnedCalendar, person: string) =>
    [...Object.keys(calendar.shares), SHOP, COUPLE].find(
      (groupId) =>
        peopleIn(groupId, me).includes(person) &&
        peopleIn(groupId, me).includes(calendar.owner)
    );
  const startHandover = (handover: Omit<Handover, "id" | "state">) => {
    const id = `h${owners.handovers.length}`;
    setOwners((now) => ({
      ...now,
      handovers: [...now.handovers, { ...handover, id, state: "waiting" }],
    }));
    post(handover.group, id);
  };
  const finish = (handover: Handover) => {
    setOwners((now) =>
      withHandover(
        withCalendar(now, handover.calendar, (calendar) =>
          withOwner(calendar, handover.to)
        ),
        handover.id,
        "done"
      )
    );
  };
  const askBeforeLeaving = (groupId: string, leave: () => void) => {
    if (!covers(groupId) || leavingAsks(owners, groupId).length === 0) {
      return false;
    }
    setOpened({ groupId, kind: "leave", leave });
    return true;
  };
  const cancel = (handover: Handover) => {
    setOwners((now) => withHandover(now, handover.id, "cancelled"));
  };
  const give = (handover: Handover) => {
    setOpened({
      id: handover.calendar,
      kind: "calendar",
      step: { asked: handover.id, name: "owner", to: handover.to },
    });
  };
  const receive = (handover: Handover) => {
    setOpened({ handover: handover.id, kind: "receive" });
  };
  const openCalendar = (id: string) => {
    setOpened({ id, kind: "calendar", step: { name: "main" } });
  };
  const openShare = (id: string, groupId: string) => {
    setOpened({ id, kind: "calendar", step: { groupId, name: "share" } });
  };
  const setHidden = (id: string, hidden: boolean) => {
    setOwners((now) => ({
      ...now,
      hidden: hidden
        ? [...now.hidden, id]
        : now.hidden.filter((one) => one !== id),
    }));
    if (hidden) {
      onHidden?.(id);
    }
    const own = calendarOf(id);
    const name = own?.name ?? added.find((one) => one.id === id)?.name ?? "";
    let said = `「${name}」を表示しました`;
    if (hidden) {
      said = own
        ? `「${name}」を非表示にしました。ホームに出ず、変更のお知らせも届きません。グループの表には出ます`
        : `「${name}」を非表示にしました`;
    }
    toast(said);
  };
  const api: Api = {
    askBeforeLeaving,
    cancel,
    give,
    nameIn,
    openCalendar,
    openHidden: () => {
      setOpened({ kind: "hidden" });
    },
    openShare,
    othersIn,
    owners,
    receive,
    settingsOf: (id) => {
      const calendar = calendarOf(id);
      return calendar && settingsProps(calendar);
    },
    rowsOf,
    setHidden,
  };

  const close = () => {
    setOpened(undefined);
  };
  const settingsProps = (calendar: OwnedCalendar) => ({
    calendar,
    editorsAfter,
    enteredBy,
    enterers,
    hidden: owners.hidden.includes(calendar.id),
    me,
    nameIn,
    onAsk: () => {
      const groupId = groupFor(calendar, me);
      if (groupId) {
        startHandover({
          asked: true,
          calendar: calendar.id,
          from: calendar.owner,
          group: groupId,
          to: me,
        });
        toast(`${nameIn(calendar.owner, groupId)}に伝えました`);
      }
      close();
    },
    onChange: (edit: (now: OwnedCalendar) => OwnedCalendar) => {
      change(calendar.id, edit);
    },
    onDelete: () => {
      setOwners((now) => ({
        ...now,
        calendars: now.calendars.filter((one) => one.id !== calendar.id),
      }));
      toast(`「${calendar.name}」を消しました`);
      close();
    },
    onHidden: (hidden: boolean) => {
      setHidden(calendar.id, hidden);
    },
    onStep: (step: Step) => {
      setOpened({ id: calendar.id, kind: "calendar", step });
    },
    photoOf,
  });
  const enterDay = useCallback((id: string, date: Date) => {
    setOpened({ date, id, kind: "enter" });
  }, []);
  const calendar =
    opened?.kind === "calendar" || opened?.kind === "enter"
      ? calendarOf(opened.id)
      : undefined;
  const receiving =
    opened?.kind === "receive"
      ? owners.handovers.find((handover) => handover.id === opened.handover)
      : undefined;
  return (
    // oxlint-disable-next-line react/jsx-no-constructed-context-values -- it is new whenever the owners or the person are, which is when it renders.
    <OwnersContext value={api}>
      <EnterDayContext value={enterDay}>
        {children}
        <Sheet
          label={calendar?.name ?? "カレンダー"}
          onOpenChange={(open) => {
            if (!open) {
              close();
            }
          }}
          open={opened?.kind === "calendar" && calendar !== undefined}
        >
          {opened?.kind === "calendar" && calendar && (
            <CalendarSheet
              {...settingsProps(calendar)}
              onClose={close}
              onGive={(to) => {
                const { step } = opened;
                const asked =
                  step.name === "owner" && step.asked
                    ? owners.handovers.find((one) => one.id === step.asked)
                    : undefined;
                if (asked) {
                  finish(asked);
                  toast(
                    `「${calendar.name}」の持ち主を${nameIn(to, asked.group)}に変えました`
                  );
                } else {
                  const groupId = groupFor(calendar, to);
                  if (groupId) {
                    startHandover({
                      asked: false,
                      calendar: calendar.id,
                      from: calendar.owner,
                      group: groupId,
                      to,
                    });
                    toast("全体チャットで受け取りを待っています");
                  }
                }
                close();
              }}
              step={opened.step}
            />
          )}
        </Sheet>
        <ReceiveSheet
          handover={receiving}
          calendar={receiving && calendarOf(receiving.calendar)}
          editorsAfter={editorsAfter}
          onClose={close}
          onReceive={() => {
            if (receiving) {
              finish(receiving);
              const name = calendarOf(receiving.calendar)?.name ?? "";
              // Each widget reads the calendar picked in its own editing,
              // so someone with nothing of their own entered yet is told
              // once how to show the one they took.
              const nothingEntered = !owners.calendars.some(
                (one) =>
                  one.owner === me &&
                  (Object.keys(one.days).length > 0 ||
                    (one.round?.length ?? 0) > 0)
              );
              toast(
                nothingEntered
                  ? `ウィジェットに出すときは、ウィジェットの編集で「${name}」を選んでください`
                  : `「${name}」の持ち主になりました`
              );
            }
            close();
          }}
        />
        <EnterSheet
          calendar={opened?.kind === "enter" ? calendar : undefined}
          date={opened?.kind === "enter" ? opened.date : undefined}
          onClose={close}
          onEnter={(date, pattern) => {
            if (calendar) {
              change(calendar.id, (now) => ({
                ...now,
                days: { ...now.days, [dateKey(date)]: pattern },
              }));
            }
            close();
          }}
        />
        <HiddenSheet
          hidden={[
            ...owners.calendars
              .filter((one) => owners.hidden.includes(one.id))
              .map((one) => ({
                detail: `持ち主 ${ownerPeople[one.owner]?.name ?? ""}`,
                id: one.id,
                name: one.name,
              })),
            ...added.filter((one) => owners.hidden.includes(one.id)),
          ]}
          onClose={close}
          onShow={(id) => {
            setHidden(id, false);
            if (owners.hidden.length <= 1) {
              close();
            }
          }}
          open={opened?.kind === "hidden"}
        />
        <LeaveSheet
          groupId={opened?.kind === "leave" ? opened.groupId : undefined}
          nameIn={nameIn}
          owners={owners}
          onClose={close}
          onLeave={(to) => {
            if (opened?.kind !== "leave") {
              return;
            }
            const { groupId, leave } = opened;
            const mine = leavingAsks(owners, groupId);
            if (to) {
              for (const one of mine) {
                setChats((all) =>
                  withNotice(
                    all,
                    groupId,
                    `${nameIn(me, groupId)}が「${one.name}」の持ち主を${nameIn(to, groupId)}に変えて抜けました`
                  )
                );
              }
            }
            // Another's now, or still yours and no longer shown to the
            // group left.
            setOwners((now) => ({
              ...now,
              calendars: now.calendars.map((one) => {
                if (one.owner !== me) {
                  return one;
                }
                const changed =
                  to && mine.some((asked) => asked.id === one.id)
                    ? withOwner(one, to)
                    : one;
                return changed.owner === me
                  ? withShown(changed, groupId, false)
                  : changed;
              }),
            }));
            close();
            leave();
          }}
        />
      </EnterDayContext>
    </OwnersContext>
  );
}

// Your calendars in a group that others there enter, which leaving asks
// about.
function leavingAsks(owners: Owners, groupId: string) {
  return owners.calendars.filter(
    (calendar) =>
      calendar.owner === owners.me &&
      editorsIn(calendar, groupId, owners.me).length > 1
  );
}

type EditorsAfter = (
  calendar: OwnedCalendar,
  to: string
) => { groupId: string; names: string }[];

// A calendar's settings, at the step it is on.
function CalendarSheet({
  calendar,
  hidden,
  onHidden,
  me,
  step,
  nameIn,
  photoOf,
  enteredBy,
  enterers,
  editorsAfter,
  onStep,
  onChange,
  onGive,
  onAsk,
  onDelete,
  onClose,
  heading = true,
}: {
  // Its own heading, as a sheet; a page draws its own (settingsOf).
  heading?: boolean;
  calendar: OwnedCalendar;
  // Hidden from the one looking's home, which they may change for any
  // calendar but their own shifts.
  hidden: boolean;
  onHidden: (hidden: boolean) => void;
  me: string;
  step: Step;
  nameIn: (person: string, groupId: string) => string;
  photoOf: (person: string, groupId: string) => string | undefined;
  enteredBy: (calendar: OwnedCalendar, groupId: string) => string;
  enterers: (calendar: OwnedCalendar, groupId: string) => string;
  editorsAfter: EditorsAfter;
  onStep: (step: Step) => void;
  onChange: (edit: (calendar: OwnedCalendar) => OwnedCalendar) => void;
  onGive: (to: string) => void;
  onAsk: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const mine = isOwner(calendar, me);
  // The groups it can be shown to: the owner's; to anyone else, those it
  // is shown to that they are in.
  const groups = [SHOP, COUPLE].filter(
    (groupId) =>
      peopleIn(groupId, me).includes(calendar.owner) &&
      (mine || groupId in calendar.shares)
  );
  const shown = Object.keys(calendar.shares);
  const anyGroup = shown[0] ?? groups[0] ?? COUPLE;
  const ownerName = nameIn(calendar.owner, anyGroup);
  const onlyOwner = `持ち主の${ownerName}が変えられます`;
  if (step.name === "editors") {
    return (
      <EditorsStep
        calendar={calendar}
        groupIds={step.groupIds}
        me={me}
        nameIn={nameIn}
        onBack={() => {
          onStep(step.back);
        }}
        onChange={(groupId, editors) => {
          onChange((now) => withShare(now, groupId, { editors }));
        }}
        onClose={onClose}
      />
    );
  }
  if (step.name === "owner") {
    if (step.to === undefined) {
      return (
        <PickOwnerStep
          calendar={calendar}
          me={me}
          nameIn={nameIn}
          onBack={() => {
            onStep({ name: "main" });
          }}
          onClose={onClose}
          onPick={(to) => {
            onStep({ name: "owner", to });
          }}
        />
      );
    }
    const asked = step.asked !== undefined;
    return (
      <ChangeOwnerStep
        asked={asked}
        calendar={calendar}
        editors={editorsAfter(calendar, step.to)}
        nameIn={nameIn}
        onBack={
          asked
            ? undefined
            : () => {
                onStep({ name: "owner" });
              }
        }
        onChange={onGive}
        onClose={onClose}
        to={step.to}
      />
    );
  }
  const shareRows = (groupId: string) => (
    <ShareRows
      calendar={calendar}
      disabled={!mine}
      enteredBy={enteredBy}
      groupId={groupId}
      key={groupId}
      onChange={onChange}
      onEditors={() => {
        onStep({ back: step, groupIds: [groupId], name: "editors" });
      }}
    />
  );
  if (step.name === "share") {
    return (
      <>
        <SheetHeading
          eyebrow={groupName(step.groupId)}
          onClose={onClose}
          title={calendar.name}
        />
        <div className={styles.body}>
          {shareRows(step.groupId)}
          {!mine && <Note>{onlyOwner}</Note>}
          <List>
            <ListRow
              label="カレンダーの設定"
              detail="持ち主・ほかのグループ"
              onClick={() => {
                onStep({ name: "main" });
              }}
            />
          </List>
        </div>
      </>
    );
  }
  // Everyone who enters it in any group it is shown to, once each.
  const enteringNames = [
    ...new Set(
      shown.length > 0
        ? shown.flatMap((groupId) => enterers(calendar, groupId).split("・"))
        : [`${ownerName}（持ち主）`]
    ),
  ].join("・");
  // Those who enter it, or whom it is named for, may ask for it.
  const mayAsk =
    !mine &&
    (calendar.name === nameIn(me, anyGroup) ||
      shown.some((groupId) => canEnter(calendar, groupId, me)));
  const ownable = mine && calendar.id !== MINE;
  return (
    <>
      {heading && <SheetHeading onClose={onClose} title={calendar.name} />}
      <div className={styles.body}>
        <List>
          <ActionRow
            action="持ち主を変える"
            detail={
              <span className={styles.owner}>
                <PhotoAvatar
                  me={calendar.owner === me}
                  name={ownerName}
                  photo={photoOf(calendar.owner, anyGroup)}
                  size={20}
                />
                {calendar.owner === me ? `${ownerName}（自分）` : ownerName}
              </span>
            }
            disabled={!ownable}
            label="持ち主"
            onAction={() => {
              onStep({ name: "owner" });
            }}
          />
          <ActionRow
            action="変える"
            actionLabel="編集できる人を変える"
            detail={enteringNames}
            disabled={!mine || shown.length === 0}
            label="編集できる人"
            onAction={() => {
              onStep({ back: step, groupIds: shown, name: "editors" });
            }}
          />
        </List>
        {!mine && <Note>{onlyOwner}</Note>}
        {mine && calendar.kind === "shift" && (
          <PeriodSection id={calendar.id} />
        )}
        {groups.map((groupId) => (
          <Section key={groupId} title={groupName(groupId)}>
            {shareRows(groupId)}
          </Section>
        ))}
        {mine && (
          <List>
            <SwitchRow
              checked={calendar.remind}
              label="リマインド"
              onChange={(remind) => {
                onChange((now) => ({ ...now, remind }));
              }}
            />
            <SwitchRow
              checked={calendar.addToDevice}
              label="端末カレンダーに追加"
              onChange={(addToDevice) => {
                onChange((now) => ({ ...now, addToDevice }));
              }}
            />
          </List>
        )}
        {calendar.id !== MINE && (
          <List>
            <SwitchRow
              checked={hidden}
              detail="自分のホームだけ。グループの表には出ます"
              label="ホームに表示しない"
              onChange={onHidden}
            />
          </List>
        )}
        <Section title="カレンダー">
          <List>
            {mayAsk && (
              <ListRow
                label="持ち主になりたい"
                detail={`${ownerName}に、持ち主を変えてほしいと伝えます`}
                onClick={onAsk}
              />
            )}
            <RemoveCalendarRow
              detail={mine ? undefined : onlyOwner}
              disabled={!ownable}
              name={calendar.name}
              onRemove={onDelete}
              shown={groups.length > 0}
            />
          </List>
        </Section>
      </div>
    </>
  );
}

// カレンダーを消す, any calendar's: asked first, as everything hard to
// undo is, naming what goes with it.
export function RemoveCalendarRow({
  name,
  shown = false,
  disabled = false,
  detail,
  onRemove,
}: {
  name: string;
  // Shown to groups, whose tables lose it too.
  shown?: boolean;
  disabled?: boolean;
  detail?: string;
  onRemove: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <ListRow
        danger
        detail={detail}
        disabled={disabled}
        label="カレンダーを消す"
        onClick={
          disabled
            ? undefined
            : () => {
                setAsking(true);
              }
        }
      />
      {asking && (
        <ConfirmDialog
          action="消す"
          message={`入っている日とシフトがすべて消えます。${shown ? "グループの表からも消えます。" : ""}元に戻せません。`}
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={() => {
            setAsking(false);
            onRemove();
          }}
          title={`「${name}」を消しますか？`}
        />
      )}
    </>
  );
}

// A row that says something with a button to change it beside it, as
// the calendar's 持ち主 and 編集できる人 are: drawn by hand, as a row that
// holds a button is not one to press or a label.
function ActionRow({
  label,
  detail,
  action,
  actionLabel,
  disabled,
  onAction,
}: {
  label: string;
  detail: ReactNode;
  action: string;
  actionLabel?: string;
  disabled: boolean;
  onAction: () => void;
}) {
  return (
    <div className={useRowClass(true)} data-list-row="">
      <span className={cx(listRow.label, listRow.labelGrow)}>
        {label}
        <small>{detail}</small>
      </span>
      <Button
        aria-label={actionLabel}
        className={styles.control}
        disabled={disabled}
        onClick={onAction}
        size="small"
        variant="text"
      >
        {action}
      </Button>
    </div>
  );
}

function groupName(groupId: string) {
  return groupId === COUPLE ? "ふたり" : "カフェ ポチ";
}

// One group's say over a calendar: shown to it, its changes told there,
// and who enters it there. The calendar's settings list one of these a
// group; a group's settings open its own.
function ShareRows({
  calendar,
  groupId,
  disabled,
  enteredBy,
  onChange,
  onEditors,
}: {
  calendar: OwnedCalendar;
  groupId: string;
  disabled: boolean;
  enteredBy: (calendar: OwnedCalendar, groupId: string) => string;
  onChange: (edit: (calendar: OwnedCalendar) => OwnedCalendar) => void;
  onEditors: () => void;
}) {
  const share = calendar.shares[groupId];
  return (
    <List>
      <SwitchRow
        checked={share !== undefined}
        disabled={disabled}
        label="見せる"
        onChange={(on) => {
          onChange((now) => withShown(now, groupId, on));
        }}
      />
      {share && (
        <>
          <SwitchRow
            checked={share.notify}
            detail="オフでも、表には出ます"
            disabled={disabled}
            label="変更を知らせる"
            onChange={(notify) => {
              onChange((now) => withShare(now, groupId, { notify }));
            }}
          />
          <ListRow
            disabled={disabled}
            label="編集できる人"
            onClick={disabled ? undefined : onEditors}
            value={enteredBy(calendar, groupId).replace(/が編集$/u, "")}
          />
        </>
      )}
    </List>
  );
}

// 編集できる人 in one group: everyone in it, which follows who is in the
// group, or the people picked, besides its owner, who always enters it.
function GroupEditors({
  calendar,
  groupId,
  me,
  nameIn,
  onChange,
}: {
  calendar: OwnedCalendar;
  groupId: string;
  me: string;
  nameIn: (person: string, groupId: string) => string;
  onChange: (editors: Editors) => void;
}) {
  const editors = calendar.shares[groupId]?.editors ?? [];
  const others = peopleIn(groupId, me).filter(
    (person) => person !== calendar.owner
  );
  return (
    <>
      <ChoiceList
        label="編集できる人"
        onValueChange={(value) => {
          onChange(value === "everyone" ? "everyone" : []);
        }}
        value={editors === "everyone" ? "everyone" : "people"}
      >
        <ChoiceRow label="このグループのみんな" value="everyone" />
        <ChoiceRow label="人を選ぶ" value="people" />
      </ChoiceList>
      {editors === "everyone" ? (
        <Note>
          あとからグループに入った人も編集できます。抜けた人は編集できなくなります。
        </Note>
      ) : (
        <Section title={`${nameIn(calendar.owner, groupId)}（持ち主）のほかに`}>
          <List>
            {others.map((person) => (
              <SwitchRow
                checked={editors.includes(person)}
                key={person}
                label={nameIn(person, groupId)}
                onChange={(on) => {
                  onChange(
                    on
                      ? [...editors, person]
                      : editors.filter((one) => one !== person)
                  );
                }}
              />
            ))}
          </List>
        </Section>
      )}
    </>
  );
}

// 編集できる人, in each of the groups given: one group's from its rows,
// every group's from the calendar's 〔変える〕.
function EditorsStep({
  calendar,
  groupIds,
  me,
  nameIn,
  onChange,
  onBack,
  onClose,
}: {
  calendar: OwnedCalendar;
  groupIds: string[];
  me: string;
  nameIn: (person: string, groupId: string) => string;
  onChange: (groupId: string, editors: Editors) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const [only] = groupIds.length === 1 ? groupIds : [];
  const editorsOf = (groupId: string) => (
    <GroupEditors
      calendar={calendar}
      groupId={groupId}
      me={me}
      nameIn={nameIn}
      onChange={(editors) => {
        onChange(groupId, editors);
      }}
    />
  );
  return (
    <>
      <SheetHeading
        eyebrow={
          only ? `${calendar.name} ・ ${groupName(only)}` : calendar.name
        }
        onBack={onBack}
        onClose={onClose}
        title="編集できる人"
      />
      <div className={styles.body}>
        {only
          ? editorsOf(only)
          : groupIds.map((groupId) => (
              <Section key={groupId} title={groupName(groupId)}>
                <div className={styles.body}>{editorsOf(groupId)}</div>
              </Section>
            ))}
      </div>
    </>
  );
}

// 持ち主を変える, first whom to: everyone in a group with the owner, once
// each.
function PickOwnerStep({
  calendar,
  me,
  nameIn,
  onPick,
  onBack,
  onClose,
}: {
  calendar: OwnedCalendar;
  me: string;
  nameIn: (person: string, groupId: string) => string;
  onPick: (to: string) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const people = new Map<string, string>();
  for (const groupId of [SHOP, COUPLE]) {
    const members = peopleIn(groupId, me);
    if (members.includes(calendar.owner)) {
      for (const person of members) {
        if (person !== calendar.owner && !people.has(person)) {
          people.set(person, groupId);
        }
      }
    }
  }
  return (
    <>
      <SheetHeading
        eyebrow={calendar.name}
        onBack={onBack}
        onClose={onClose}
        title="持ち主を変える"
      />
      <div className={styles.body}>
        <Section title="新しい持ち主">
          <List>
            {[...people].map(([person, groupId]) => (
              <ListRow
                key={person}
                label={nameIn(person, groupId)}
                leading={
                  <PhotoAvatar
                    name={nameIn(person, groupId)}
                    photo={ownerPeople[person]?.photo}
                    size={28}
                  />
                }
                onClick={() => {
                  onPick(person);
                }}
              />
            ))}
          </List>
        </Section>
      </div>
    </>
  );
}

// Who enters it in each group it is shown to, as a change of owner
// leaves it: the list the one changing it and the one taking it both see.
function EditorsAfterList({
  editors,
}: {
  editors: { groupId: string; names: string }[];
}) {
  return (
    <Section title="編集できる人">
      <List>
        {editors.map(({ groupId, names }) => (
          <ListRow
            detail={editors.length > 1 ? groupName(groupId) : undefined}
            key={groupId}
            label={names}
          />
        ))}
      </List>
    </Section>
  );
}

// 持ち主を変える, before it is changed: whom to, and who enters it
// afterwards, which is who enters it now.
function ChangeOwnerStep({
  calendar,
  to,
  asked,
  editors,
  nameIn,
  onChange,
  onBack,
  onClose,
}: {
  calendar: OwnedCalendar;
  to: string;
  // Whether the one it goes to asked for it, which changes it at once.
  asked: boolean;
  editors: { groupId: string; names: string }[];
  nameIn: (person: string, groupId: string) => string;
  onChange: (to: string) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const groupId = editors[0]?.groupId ?? COUPLE;
  return (
    <>
      <SheetHeading
        eyebrow={calendar.name}
        onBack={onBack}
        onClose={onClose}
        title="持ち主を変える"
      />
      <div className={styles.body}>
        <p className={sheetLead}>持ち主を{nameIn(to, groupId)}に変えます。</p>
        <EditorsAfterList editors={editors} />
        <Note>
          {nameIn(calendar.owner, groupId)}
          は編集できる人として残ります（新しい持ち主が外せます）。
          {!asked &&
            "全体チャットにカードが出て、相手が受け取ると持ち主が変わります。"}
        </Note>
        <Button
          onClick={() => {
            onChange(to);
          }}
        >
          持ち主を変える
        </Button>
      </div>
    </>
  );
}

// 受け取る, from the card in the chat: becoming its owner, and who
// edits it then (the same people, whom the new owner may take off later).
function ReceiveSheet({
  handover,
  calendar,
  editorsAfter,
  onReceive,
  onClose,
}: {
  handover?: Handover;
  calendar?: OwnedCalendar;
  editorsAfter: EditorsAfter;
  onReceive: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      label="受け取る"
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={handover !== undefined && calendar !== undefined}
    >
      <SheetHeading onClose={onClose} title="受け取る" />
      {handover && calendar && (
        <div className={styles.body}>
          <p className={sheetLead}>「{calendar.name}」の持ち主になります。</p>
          <EditorsAfterList editors={editorsAfter(calendar, handover.to)} />
          <Note>編集できる人は、持ち主になってから変えられます。</Note>
          <Button onClick={onReceive}>受け取る</Button>
        </div>
      )}
    </Sheet>
  );
}

// A day of a calendar one enters, from its row in a group's table.
function EnterSheet({
  calendar,
  date,
  onEnter,
  onClose,
}: {
  calendar?: OwnedCalendar;
  date?: Date;
  onEnter: (date: Date, pattern: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      label="入力"
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={calendar !== undefined && date !== undefined}
    >
      {calendar && date && (
        <>
          <SheetHeading
            eyebrow={calendar.name}
            onClose={onClose}
            title={formatDay(date)}
          />
          <div className={sheetBody}>
            <ChoiceList
              label="入れるもの"
              onValueChange={(value) => {
                onEnter(date, value === "none" ? "" : value);
              }}
              value={shiftOn(calendar, date) ?? "none"}
            >
              {patternsOf(calendar).map((pattern) => (
                <ChoiceRow
                  key={pattern.id}
                  label={`${pattern.emoji} ${pattern.name}`}
                  value={pattern.id}
                />
              ))}
              <ChoiceRow label="なし" value="none" />
            </ChoiceList>
          </div>
        </>
      )}
    </Sheet>
  );
}

// The calendars hidden from one's home, each to show there again.
function HiddenSheet({
  hidden,
  open,
  onShow,
  onClose,
}: {
  hidden: { id: string; name: string; detail?: string }[];
  open: boolean;
  onShow: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      label="非表示のカレンダー"
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
      open={open}
    >
      <SheetHeading onClose={onClose} title="非表示のカレンダー" />
      <div className={styles.body}>
        <List>
          {hidden.map((calendar) => (
            <ActionRow
              action="表示する"
              actionLabel={`「${calendar.name}」を表示する`}
              detail={calendar.detail}
              disabled={false}
              key={calendar.id}
              label={calendar.name}
              onAction={() => {
                onShow(calendar.id);
              }}
            />
          ))}
        </List>
        <Note>グループの表には、非表示でも出ています。</Note>
      </div>
    </Sheet>
  );
}

// Leaving a group as the owner of calendars others there enter: make one
// of those already entering them their owner, at once, or keep them.
function LeaveSheet({
  groupId,
  owners,
  nameIn,
  onLeave,
  onClose,
}: {
  groupId?: string;
  owners: Owners;
  nameIn: (person: string, groupId: string) => string;
  onLeave: (to?: string) => void;
  onClose: () => void;
}) {
  const asks = groupId ? leavingAsks(owners, groupId) : [];
  const [first] = asks;
  const editors =
    first && groupId
      ? editorsIn(first, groupId, owners.me).filter(
          (person) => person !== owners.me
        )
      : [];
  return (
    <Sheet
      label="グループから抜ける"
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={groupId !== undefined && first !== undefined}
    >
      {groupId && first && (
        <>
          <SheetHeading
            onClose={onClose}
            title="あなたが持ち主のカレンダーがあります"
          />
          <div className={styles.body}>
            <p className={sheetLead}>
              {asks.map((one) => `「${one.name}」`).join("")}は
              {editors.map((person) => nameIn(person, groupId)).join("・")}
              も編集しています。持ち主を変えますか？
            </p>
            <div className={styles.actions}>
              {editors.map((person) => (
                <Button
                  key={person}
                  onClick={() => {
                    onLeave(person);
                  }}
                >
                  {nameIn(person, groupId)}にする
                </Button>
              ))}
              <Button
                onClick={() => {
                  onLeave();
                }}
                variant="quiet"
              >
                変えずに抜ける
              </Button>
            </div>
            <Note>
              変えると、すぐに相手が持ち主になります。変えずに抜けると、持ち主はあなたのまま、このグループには見えなくなります。
            </Note>
          </div>
        </>
      )}
    </Sheet>
  );
}

// A change of owner's card in the group chat: the owner offering it,
// 〔受け取る〕 for the one it is for alone, the others seeing it wait and
// the owner able to call it off; or the one it is for asking, 〔持ち主を
// 変える〕 for the owner alone. Done or called off, a line.
export function HandoverLine({ id }: { id: string }) {
  const api = useCalendarOwners();
  const handover = api?.owners.handovers.find((one) => one.id === id);
  const calendar = api?.owners.calendars.find(
    (one) => one.id === handover?.calendar
  );
  if (!api || !handover) {
    return null;
  }
  const { me } = api.owners;
  const name = (person: string) => api.nameIn(person, handover.group);
  const what = `「${calendar?.name ?? ""}」`;
  if (handover.state !== "waiting") {
    return (
      <p className={styles.line}>
        {handover.state === "done"
          ? `${name(handover.to)}が${what}の持ち主になりました`
          : `${what}の持ち主の変更は取り消されました`}
      </p>
    );
  }
  const text = handover.asked
    ? `${name(handover.to)}が${what}の持ち主になりたいそうです`
    : `${name(handover.from)}が${what}の持ち主を${name(handover.to)}に変えようとしています`;
  // Who answers it, and who called it.
  const answers = handover.asked ? handover.from : handover.to;
  const asker = handover.asked ? handover.to : handover.from;
  const answer = () => {
    if (handover.asked) {
      api.give(handover);
    } else {
      api.receive(handover);
    }
  };
  return (
    <div className={styles.card}>
      <CalendarSync aria-hidden="true" className={styles.cardIcon} size={24} />
      <p className={styles.cardText}>{text}</p>
      {me === answers && (
        <Button onClick={answer} size="small">
          {handover.asked ? "持ち主を変える" : "受け取る"}
        </Button>
      )}
      {me === asker && (
        <Button
          onClick={() => {
            api.cancel(handover);
          }}
          size="small"
          variant="text"
        >
          取り消す
        </Button>
      )}
      {me !== answers && me !== asker && (
        <Tag size="sm">{handover.asked ? "返事待ち" : "受け取り待ち"}</Tag>
      )}
    </div>
  );
}

// A group's settings' calendars: yours, each shown to it or not, its
// changes told and who enters it there; and those others show it, whose
// settings say who owns them.
export function GroupCalendars({ groupId }: { groupId: string }) {
  const api = useCalendarOwners();
  if (!api || peopleIn(groupId, api.owners.me).length === 0) {
    return null;
  }
  const { me, calendars } = api.owners;
  const mine = calendars.filter((calendar) => calendar.owner === me);
  const others = calendars.filter(
    (calendar) => calendar.owner !== me && groupId in calendar.shares
  );
  const summary = (calendar: OwnedCalendar) => {
    const share = calendar.shares[groupId];
    if (!share) {
      return "見せない";
    }
    const who =
      share.editors === "everyone"
        ? "みんなで編集"
        : `${editorsIn(calendar, groupId, me)
            .map((person) => api.nameIn(person, groupId))
            .join("・")}が編集`;
    return `${share.notify ? "変更を知らせる" : "知らせない"}・${who}`;
  };
  return (
    <>
      <Section title="このグループに見せるカレンダー">
        <List>
          {mine.map((calendar) => (
            <ListRow
              detail={summary(calendar)}
              key={calendar.id}
              label={calendar.name}
              onClick={() => {
                api.openShare(calendar.id, groupId);
              }}
            />
          ))}
        </List>
      </Section>
      {others.length > 0 && (
        <Section title="ほかの人のカレンダー">
          <List>
            {others.map((calendar) => (
              <ListRow
                detail={`持ち主 ${api.nameIn(calendar.owner, groupId)}・${summary(calendar)}`}
                key={calendar.id}
                label={calendar.name}
                onClick={() => {
                  api.openCalendar(calendar.id);
                }}
              />
            ))}
          </List>
        </Section>
      )}
    </>
  );
}
