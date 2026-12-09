import { css } from "@pochical/styled-system/css";
import { CalendarSync } from "lucide-react";
import { createContext, useCallback, useContext, useState } from "react";
import type { ReactNode } from "react";

import {
  canEnter,
  COUPLE,
  editorsIn,
  EnterDayContext,
  givenTo,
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
import { dateKey, formatDay } from "../lib/design-days";
import {
  chatKey,
  groupChat,
  memberPatternOf,
  withNotice,
} from "../lib/design-group-data";
import type { Member, Message } from "../lib/design-group-data";
import { useUser } from "../lib/design-user-store";
import type { RowLabel } from "../lib/design-variants";
import { ChoiceList, ChoiceRow, Tag } from "./design-choices";
import { PhotoAvatar } from "./design-group-parts";
import { profileIn } from "./design-group-settings";
import { List, ListRow, SwitchRow } from "./design-list";
import { Sheet, sheetBody, SheetHeading, sheetLead } from "./design-sheet";
import { ToastContext } from "./design-toast";
import { Button, Note, Section } from "./design-ui";

// Who a calendar is whose and who enters it (#1314), on the screens that
// show it: a calendar's settings (持ち主 and 入力できる人 at the top, then
// each group it is shown to), 渡す, the cards in a group's chat that hand
// it over, 受け取る, a group's rows of calendars, and leaving a group as
// the owner of a calendar others enter. The sample is a shop of three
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
  openShare: (id: string, groupId: string) => void;
  // Asks first when leaving would leave others entering a calendar of
  // yours: false when there is nothing to ask.
  askBeforeLeaving: (groupId: string, leave: () => void) => boolean;
  // A card's answers: 受け取る, 渡す to the one who asked, and calling it
  // off.
  receive: (handover: Handover) => void;
  give: (handover: Handover) => void;
  cancel: (handover: Handover) => void;
};

const OwnersContext = createContext<Api | undefined>(undefined);

export function useCalendarOwners() {
  return useContext(OwnersContext);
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
  | { kind: "leave"; groupId: string; leave: () => void };

// The calendar's settings, who enters it in a group, one group's rows
// alone (from that group's settings), and 渡す, to someone picked or to
// the one who asked.
type Step =
  | { name: "main" }
  | { name: "editors"; groupId: string; back: Step }
  | { name: "share"; groupId: string }
  | { name: "give"; asked?: string };

export function CalendarOwners({
  viewer,
  rowLabel,
  sample,
  children,
}: {
  viewer: ShopViewer;
  rowLabel: RowLabel;
  // The handover the shop's chat starts with.
  sample: HandoverSample;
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
      return groupId === COUPLE ? "ふたりで入力" : "みんなで入力";
    }
    const names = editorsIn(calendar, groupId, me).map((person) =>
      nameIn(person, groupId)
    );
    return `${names.join("・")}が入力`;
  };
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
  const finish = (handover: Handover, keep: boolean) => {
    setOwners((now) =>
      withHandover(
        withCalendar(now, handover.calendar, (calendar) =>
          givenTo(calendar, handover.to, keep)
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
      step: { asked: handover.id, name: "give" },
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
  const api: Api = {
    askBeforeLeaving,
    cancel,
    give,
    nameIn,
    openCalendar,
    openShare,
    othersIn,
    owners,
    receive,
    rowsOf,
  };

  const close = () => {
    setOpened(undefined);
  };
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
              calendar={calendar}
              me={me}
              enteredBy={enteredBy}
              nameIn={nameIn}
              photoOf={photoOf}
              onAsk={() => {
                const groupId = groupFor(calendar, me);
                if (groupId) {
                  startHandover({
                    asked: true,
                    calendar: calendar.id,
                    from: calendar.owner,
                    group: groupId,
                    keep: true,
                    to: me,
                  });
                  toast(`${nameIn(calendar.owner, groupId)}に伝えました`);
                }
                close();
              }}
              onChange={(edit) => {
                change(calendar.id, edit);
              }}
              onClose={close}
              onDelete={() => {
                setOwners((now) => ({
                  ...now,
                  calendars: now.calendars.filter(
                    (one) => one.id !== calendar.id
                  ),
                }));
                toast(`「${calendar.name}」を消しました`);
                close();
              }}
              onGive={(to, keep) => {
                const { step } = opened;
                const asked =
                  step.name === "give" && step.asked
                    ? owners.handovers.find((one) => one.id === step.asked)
                    : undefined;
                if (asked) {
                  finish(asked, keep);
                  toast(
                    `「${calendar.name}」を${nameIn(to, asked.group)}に渡しました`
                  );
                } else {
                  const groupId = groupFor(calendar, to);
                  if (groupId) {
                    startHandover({
                      asked: false,
                      calendar: calendar.id,
                      from: calendar.owner,
                      group: groupId,
                      keep,
                      to,
                    });
                    toast("全体チャットで受け取りを待っています");
                  }
                }
                close();
              }}
              onStep={(step) => {
                setOpened({ id: calendar.id, kind: "calendar", step });
              }}
              owners={owners}
              step={opened.step}
            />
          )}
        </Sheet>
        <ReceiveSheet
          handover={receiving}
          calendar={receiving && calendarOf(receiving.calendar)}
          nameIn={nameIn}
          // Nothing of their own entered yet: the one they take is what
          // the widgets and notifications go by.
          firstOwn={
            !owners.calendars.some(
              (one) =>
                one.owner === me &&
                one.own === true &&
                (Object.keys(one.days).length > 0 ||
                  (one.round?.length ?? 0) > 0)
            )
          }
          onClose={close}
          onReceive={(useForWidgets) => {
            if (receiving) {
              finish(receiving, receiving.keep);
              const name = calendarOf(receiving.calendar)?.name ?? "";
              toast(
                useForWidgets
                  ? `「${name}」をウィジェットや通知に使います`
                  : `「${name}」を受け取りました`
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
                    `${nameIn(me, groupId)}が「${one.name}」を${nameIn(to, groupId)}に渡して抜けました`
                  )
                );
              }
            }
            // Given, or kept and no longer shown to the group left.
            setOwners((now) => ({
              ...now,
              calendars: now.calendars.map((one) => {
                if (one.owner !== me) {
                  return one;
                }
                const given =
                  to && mine.some((asked) => asked.id === one.id)
                    ? givenTo(one, to, false)
                    : one;
                return given.owner === me
                  ? withShown(given, groupId, false)
                  : given;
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

// A calendar's settings, at the step it is on.
function CalendarSheet({
  calendar,
  owners,
  me,
  step,
  nameIn,
  photoOf,
  enteredBy,
  onStep,
  onChange,
  onGive,
  onAsk,
  onDelete,
  onClose,
}: {
  calendar: OwnedCalendar;
  owners: Owners;
  me: string;
  step: Step;
  nameIn: (person: string, groupId: string) => string;
  photoOf: (person: string, groupId: string) => string | undefined;
  enteredBy: (calendar: OwnedCalendar, groupId: string) => string;
  onStep: (step: Step) => void;
  onChange: (edit: (calendar: OwnedCalendar) => OwnedCalendar) => void;
  onGive: (to: string, keep: boolean) => void;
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
  const anyGroup = Object.keys(calendar.shares)[0] ?? groups[0] ?? COUPLE;
  const ownerName = nameIn(calendar.owner, anyGroup);
  const onlyOwner = `持ち主の${ownerName}が変えられます`;
  if (step.name === "editors") {
    return (
      <EditorsStep
        calendar={calendar}
        groupId={step.groupId}
        me={me}
        nameIn={nameIn}
        onBack={() => {
          onStep(step.back);
        }}
        onChange={(editors) => {
          onChange((now) => withShare(now, step.groupId, { editors }));
        }}
        onClose={onClose}
      />
    );
  }
  if (step.name === "give") {
    return (
      <GiveStep
        asked={
          step.asked
            ? owners.handovers.find((one) => one.id === step.asked)?.to
            : undefined
        }
        calendar={calendar}
        me={me}
        nameIn={nameIn}
        onBack={
          step.asked
            ? undefined
            : () => {
                onStep({ name: "main" });
              }
        }
        onClose={onClose}
        onGive={onGive}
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
        onStep({ back: step, groupId, name: "editors" });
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
              detail="持ち主・ほかのグループ・渡す"
              onClick={() => {
                onStep({ name: "main" });
              }}
            />
          </List>
        </div>
      </>
    );
  }
  const editors = Object.keys(calendar.shares).map((groupId) =>
    enteredBy(calendar, groupId)
  );
  // Those who enter it, or whom it is named for, may ask for it.
  const mayAsk =
    !mine &&
    (calendar.name === nameIn(me, anyGroup) ||
      Object.keys(calendar.shares).some((groupId) =>
        canEnter(calendar, groupId, me)
      ));
  return (
    <>
      <SheetHeading onClose={onClose} title={calendar.name} />
      <div className={styles.body}>
        <List>
          <ListRow
            label="持ち主"
            value={
              <span className={styles.owner}>
                <PhotoAvatar
                  me={calendar.owner === me}
                  name={ownerName}
                  photo={photoOf(calendar.owner, anyGroup)}
                  size={24}
                />
                {calendar.owner === me ? `${ownerName}（自分）` : ownerName}
              </span>
            }
          />
          <ListRow
            label="入力できる人"
            value={editors.length > 0 ? editors.join("、") : `${ownerName}だけ`}
          />
        </List>
        {groups.map((groupId) => (
          <Section key={groupId} title={groupName(groupId)}>
            {shareRows(groupId)}
          </Section>
        ))}
        <Section title="カレンダー">
          <List>
            <ListRow
              disabled={!mine || calendar.id === MINE}
              label="渡す"
              detail={mine ? "持ち主を、同じグループの人に変えます" : onlyOwner}
              onClick={
                mine
                  ? () => {
                      onStep({ name: "give" });
                    }
                  : undefined
              }
            />
            {mayAsk && (
              <ListRow
                label="自分のカレンダーにしたい"
                detail={`${ownerName}に、渡してほしいと伝えます`}
                onClick={onAsk}
              />
            )}
            <ListRow
              danger
              disabled={!mine || calendar.id === MINE}
              label="カレンダーを消す"
              detail={mine ? undefined : onlyOwner}
              onClick={mine && calendar.id !== MINE ? onDelete : undefined}
            />
          </List>
          {!mine && <Note>入力できる人や見せるグループは、{onlyOwner}。</Note>}
        </Section>
      </div>
    </>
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
            label="入力できる人"
            onClick={disabled ? undefined : onEditors}
            value={enteredBy(calendar, groupId).replace(/が入力$/u, "")}
          />
        </>
      )}
    </List>
  );
}

// 入力できる人 in one group: everyone in it, which follows who is in the
// group, or the people picked.
function EditorsStep({
  calendar,
  groupId,
  me,
  nameIn,
  onChange,
  onBack,
  onClose,
}: {
  calendar: OwnedCalendar;
  groupId: string;
  me: string;
  nameIn: (person: string, groupId: string) => string;
  onChange: (editors: Editors) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const editors = calendar.shares[groupId]?.editors ?? [];
  const others = peopleIn(groupId, me).filter(
    (person) => person !== calendar.owner
  );
  return (
    <>
      <SheetHeading
        eyebrow={`${calendar.name} ・ ${groupName(groupId)}`}
        onBack={onBack}
        onClose={onClose}
        title="入力できる人"
      />
      <div className={styles.body}>
        <ChoiceList
          label="入力できる人"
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
            あとからグループに入った人も入力できます。抜けた人は入力できなくなります。
          </Note>
        ) : (
          <Section
            title={`${nameIn(calendar.owner, groupId)}（持ち主）のほかに`}
          >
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
      </div>
    </>
  );
}

// 渡す: the one it goes to, from the groups the owner is in, and whether
// the giver goes on entering it, on at first for the one who made it.
function GiveStep({
  calendar,
  me,
  asked,
  nameIn,
  onGive,
  onBack,
  onClose,
}: {
  calendar: OwnedCalendar;
  me: string;
  // The one who asked for it, whom it goes to.
  asked?: string;
  nameIn: (person: string, groupId: string) => string;
  onGive: (to: string, keep: boolean) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  // Everyone in a group with the owner, once each, with a group they
  // share.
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
  const [to, setTo] = useState(asked);
  const [keep, setKeep] = useState(calendar.madeBy === me);
  const groupOf = (person: string) => people.get(person) ?? COUPLE;
  return (
    <>
      <SheetHeading
        eyebrow={calendar.name}
        onBack={onBack}
        onClose={onClose}
        title={asked ? `${nameIn(asked, groupOf(asked))}に渡す` : "渡す"}
      />
      <div className={styles.body}>
        {!asked && (
          <Section title="渡す相手">
            <ChoiceList
              label="渡す相手"
              onValueChange={setTo}
              value={to ?? null}
            >
              {[...people].map(([person, groupId]) => (
                <ChoiceRow
                  key={person}
                  label={nameIn(person, groupId)}
                  leading={
                    <PhotoAvatar
                      name={nameIn(person, groupId)}
                      photo={ownerPeople[person]?.photo}
                      size={28}
                    />
                  }
                  value={person}
                />
              ))}
            </ChoiceList>
          </Section>
        )}
        <List>
          <SwitchRow
            checked={keep}
            label="渡したあとも自分も入力できる"
            onChange={setKeep}
          />
        </List>
        <Note>
          {asked
            ? "すぐに相手のカレンダーになります。"
            : "全体チャットにカードが出て、相手が受け取ると持ち主が変わります。それまではあなたのままです。"}
          入力できる人や見せるグループは、新しい持ち主が決めます。
        </Note>
        <Button
          disabled={to === undefined}
          onClick={() => {
            if (to) {
              onGive(to, keep);
            }
          }}
        >
          {to ? `${nameIn(to, groupOf(to))}に渡す` : "渡す"}
        </Button>
      </div>
    </>
  );
}

// 受け取る, from the card in the chat: what changes, that the giver goes
// on entering it if they chose to, and whether the widgets and
// notifications go by it, on when nothing of one's own is entered.
function ReceiveSheet({
  handover,
  calendar,
  nameIn,
  firstOwn,
  onReceive,
  onClose,
}: {
  handover?: Handover;
  calendar?: OwnedCalendar;
  nameIn: (person: string, groupId: string) => string;
  firstOwn: boolean;
  onReceive: (useForWidgets: boolean) => void;
  onClose: () => void;
}) {
  const [widgets, setWidgets] = useState(firstOwn);
  const from = handover ? nameIn(handover.from, handover.group) : "";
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
      <div className={styles.body}>
        <p className={sheetLead}>
          「{calendar?.name}」をあなたのカレンダーにします。
          {handover?.keep && `${from}も入力できます（あとで外せます）。`}
        </p>
        <List>
          <SwitchRow
            checked={widgets}
            detail="次の休み・リマインド・端末カレンダーも"
            label="ウィジェットや通知に使う"
            onChange={setWidgets}
          />
        </List>
        <Button
          onClick={() => {
            onReceive(widgets);
          }}
        >
          受け取る
        </Button>
      </div>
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

// Leaving a group as the owner of calendars others there enter: hand them
// to one of those already entering them, at once, or leave them yours.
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
              も入力しています。誰かに渡しますか？
            </p>
            <div className={styles.actions}>
              {editors.map((person) => (
                <Button
                  key={person}
                  onClick={() => {
                    onLeave(person);
                  }}
                >
                  {nameIn(person, groupId)}に渡す
                </Button>
              ))}
              <Button
                onClick={() => {
                  onLeave();
                }}
                variant="quiet"
              >
                渡さずに抜ける
              </Button>
            </div>
            <Note>
              渡すと、すぐに相手のカレンダーになります。渡さずに抜けると、カレンダーはあなたのまま、このグループには見えなくなります。
            </Note>
          </div>
        </>
      )}
    </Sheet>
  );
}

// A handover's card in the group chat: the owner offering it, 〔受け取る〕
// for the one it is for alone, the others seeing it wait and the giver
// able to call it off; or the one it is for asking, 〔渡す〕 for the owner
// alone. Done or called off, a line.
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
          ? `${name(handover.to)}が${what}を受け取りました`
          : `${what}の受け渡しは取り消されました`}
      </p>
    );
  }
  const text = handover.asked
    ? `${name(handover.to)}が${what}を自分のカレンダーにしたいそうです`
    : `${name(handover.from)}が${what}を${name(handover.to)}に渡そうとしています`;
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
          {handover.asked ? "渡す" : "受け取る"}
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
        ? "みんなで入力"
        : `${editorsIn(calendar, groupId, me)
            .map((person) => api.nameIn(person, groupId))
            .join("・")}が入力`;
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
