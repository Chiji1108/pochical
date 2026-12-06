import alarmSymbol from "@iconify-icons/material-symbols/alarm-outline-rounded";
import editCalendarSymbol from "@iconify-icons/material-symbols/edit-calendar-outline-rounded";
import notificationsSymbol from "@iconify-icons/material-symbols/notifications-outline-rounded";
import { css, cx } from "@pochical/styled-system/css";
import { Bell, BellOff, Check } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import type { Schedule } from "../lib/design-days";
import { useDevice } from "../lib/design-device";
import { useAppFeatures } from "../lib/design-features";
import {
  chatNotificationsSummary,
  groupChat,
  isMuted,
  shiftNotificationsSummary,
  withMuted,
} from "../lib/design-group-data";
import type { Member } from "../lib/design-group-data";
import { sampleOthers } from "../lib/design-group-samples";
import { OwnPatternsContext, usePatterns } from "../lib/design-patterns";
import type { PatternBook, Shift } from "../lib/design-patterns";
import {
  beforeStartOptions,
  beforeText,
  defaultBeforeMinutes,
  defaultDayBeforeTime,
  firingText,
  nextFiring,
  notificationText,
  reminderName,
  remindable,
  shiftText,
  timeOfDayText,
} from "../lib/design-reminders";
import type { Firing, Reminder, ReminderKind } from "../lib/design-reminders";
import { useSettings } from "../lib/design-settings-store";
import { sampleShiftNotice, shiftNoticeText } from "../lib/design-shift-notice";
import { useUser } from "../lib/design-user-store";
import { AppIcon, useAppIconInUse, useAppIcons } from "./design-app-icon";
import { Segment, SegmentedControl } from "./design-choices";
import { TimeField } from "./design-fields";
import { Avatar, GroupIcon } from "./design-group-parts";
import { PageHeader } from "./design-header";
import {
  AddRow,
  List,
  ListRow,
  listRow,
  SwitchRow,
  Toggle,
  useRowClass,
} from "./design-list";
import { MenuPicker, PullDownMenu } from "./design-menu";
import {
  ConfirmDialog,
  DecideHeading,
  Sheet,
  sheetBody,
  SystemAlert,
} from "./design-sheet";
import { Button, DestructiveButton, Note, Section, srOnly } from "./design-ui";
import { ShiftMark } from "./shift-mark";

// 通知: reminders of the person's own shifts, which the device sends by
// itself like alarms, and the chats' messages, which the server pushes
// unless a group is turned off. Neither arrives until the system allows
// the app to notify, so both pages lead with asking for that.

// 届くシフト's check, in the arrow's place.
const sendsCheck = css({ color: "accent.default", flexShrink: 0 });

const card = {
  icon: css({
    bg: "accent.container",
    borderRadius: "circle",
    color: "accent.default",
    display: "grid",
    flexShrink: 0,
    height: "40px",
    placeItems: "center",
    width: "40px",
  }),
  lead: css({
    color: "text.tertiary",
    lineHeight: 1.5,
    margin: "0 0 8px",
    textStyle: "footnote",
  }),
  root: css({
    alignItems: "flex-start",
    bg: "fill.quaternary",
    borderRadius: "2xl",
    display: "flex",
    gap: "12px",
    padding: "16px",
  }),
  text: css({
    display: "flex",
    flex: 1,
    flexDirection: "column",
    gap: "4px",
    minWidth: 0,
  }),
  title: css({ fontWeight: 600, margin: 0, textStyle: "subheadline" }),
};

// Asking the system, as the app does the first time a notification is
// wanted: iOS's alert, or Android 13's, in their own words.
function PermissionPrompt({ onClose }: { onClose: () => void }) {
  const platform = useDevice((state) => state.platform);
  const answer = (allowed: boolean) => () => {
    useDevice.setState({ notifications: allowed ? "allowed" : "denied" });
  };
  return (
    <SystemAlert
      buttons={[
        { label: "許可しない", onPress: answer(false) },
        { label: "許可", onPress: answer(true) },
      ]}
      message={
        platform === "ios"
          ? "通知方法は、テキスト、サウンド、アイコンバッジが利用できる可能性があります。通知方法は“設定”で設定できます。"
          : undefined
      }
      onClose={onClose}
      title={
        platform === "ios"
          ? "“ポチカル”は通知を送信します。よろしいですか？"
          : "ポチカル に通知の送信を許可しますか？"
      }
    />
  );
}

// Opens the system's question while it has not been asked: on the card's
// button, and on turning on or adding a reminder, the moment a
// notification is first wanted. `after` goes on once it is answered, so a
// sheet asking stays under the question until then: closed first, its
// returning focus would dismiss the question.
function usePermissionPrompt() {
  const notifications = useDevice((state) => state.notifications);
  const [asking, setAsking] = useState<{ after?: () => void }>();
  const ask = (after?: () => void) => {
    if (notifications === "notAsked") {
      setAsking({ after });
    } else {
      after?.();
    }
  };
  const prompt = asking && (
    <PermissionPrompt
      onClose={() => {
        setAsking(undefined);
        asking.after?.();
      }}
    />
  );
  return { ask, prompt };
}

// Once, the first time shifts are entered, while the system has not been
// asked and a reminder is on: the reminders offered in words, as the
// moment shows what they are for, and the system's question only after
// お知らせする. あとで lets it be; 設定 › 通知 › リマインド still asks.
export function useReminderOffer() {
  const notifications = useDevice((state) => state.notifications);
  const offered = useDevice((state) => state.reminderOffered);
  const reminders = useSettings((state) => state.device.reminders);
  const [step, setStep] = useState<"offer" | "system">();
  // The evening's reminder the offer speaks of, the first 前日 one on.
  const evening = reminders.find(
    (reminder) => reminder.on && reminder.kind === "dayBefore"
  );
  const eveningTime = evening?.kind === "dayBefore" ? evening.time : undefined;
  // A phone without notifications, as the top page's, never asks.
  const offerable =
    useAppFeatures().has("notifications") &&
    !offered &&
    notifications === "notAsked" &&
    eveningTime !== undefined;
  const offer = () => {
    if (!offerable) {
      return;
    }
    useDevice.setState({ reminderOffered: true });
    setStep("offer");
  };
  // A repeating order just set up: offered as the calendar shows.
  const pending = useDevice((state) => state.reminderOfferPending);
  useEffect(() => {
    if (!pending) {
      return;
    }
    useDevice.setState({ reminderOfferPending: false });
    if (offerable) {
      useDevice.setState({ reminderOffered: true });
      setStep("offer");
    }
  }, [pending, offerable]);
  let node: ReactNode = null;
  if (step === "offer") {
    node = (
      <ConfirmDialog
        action="お知らせする"
        cancel="あとで"
        destructive={false}
        message={`${timeOfDayText(eveningTime ?? "")}に通知が届きます。`}
        onCancel={() => {
          setStep(undefined);
        }}
        onConfirm={() => {
          setStep("system");
        }}
        title="前の晩に、明日のシフトをお知らせしますか？"
      />
    );
  } else if (step === "system") {
    node = (
      <PermissionPrompt
        onClose={() => {
          setStep(undefined);
        }}
      />
    );
  }
  return { node, offer };
}

// Over a page's settings while nothing can arrive: before asking, a way to
// allow; once refused, only the system's settings can, so the way there.
function PermissionCard({ onAsk }: { onAsk: () => void }) {
  const notifications = useDevice((state) => state.notifications);
  if (notifications === "allowed") {
    return null;
  }
  const refused = notifications === "denied";
  // 設定を開く stands in for the system's settings, coming back from them
  // with notifications on.
  const openSettings = () => {
    useDevice.setState({ notifications: "allowed" });
  };
  return (
    <div className={card.root}>
      <span aria-hidden="true" className={card.icon}>
        {refused ? <BellOff size={20} /> : <Bell size={20} />}
      </span>
      <div className={card.text}>
        <p className={card.title}>
          {refused ? "通知がオフになっています" : "通知はまだオフです"}
        </p>
        <p className={card.lead}>
          {refused
            ? "スマホの設定で、ポチカルの通知をオンにしてください。"
            : "オンにすると、リマインドやチャット、シフトの変更が届きます。"}
        </p>
        <Button onClick={refused ? openSettings : onAsk} size="small">
          {refused ? "設定を開く" : "通知をオンにする"}
        </Button>
      </div>
    </div>
  );
}

// The rows of 設定's 通知, each saying what arrives: nothing at all
// until the system allows it.
export function NotificationSection({
  onReminders,
  onChats,
  onShifts,
}: {
  onReminders: () => void;
  onChats: () => void;
  onShifts: () => void;
}) {
  const allowed = useDevice((state) => state.notifications) === "allowed";
  const reminders = useSettings((state) => state.device.reminders);
  const groups = useUser((state) => state.groups);
  const on = reminders.filter((reminder) => reminder.on);
  let remindersValue = `${on.length}件`;
  if (!allowed || on.length === 0) {
    remindersValue = "オフ";
  } else if (on.length === 1) {
    remindersValue = reminderName(on[0]);
  }
  const chatsValue = chatNotificationsSummary(groups, allowed);
  const shiftsValue = shiftNotificationsSummary(groups, allowed);
  return (
    <Section title="通知">
      <List>
        <ListRow
          label="リマインド"
          onClick={onReminders}
          symbol={alarmSymbol}
          value={remindersValue}
        />
        <ListRow
          label="チャット"
          onClick={onChats}
          symbol={notificationsSymbol}
          value={chatsValue}
        />
        <ListRow
          label="シフトの変更"
          onClick={onShifts}
          symbol={editCalendarSymbol}
          value={shiftsValue}
        />
      </List>
    </Section>
  );
}

const page = css({ display: "flex", flexDirection: "column", gap: "24px" });

// A reminder as a row of the alarms' list: what it is and when it next
// goes off, opening it to edit, and its switch.
const reminderRow = {
  marks: css({ alignItems: "center", display: "inline-flex", gap: "4px" }),
  name: css({ alignItems: "center", display: "flex", gap: "8px" }),
  off: css({ color: "text.tertiary" }),
  open: css({
    alignItems: "center",
    alignSelf: "stretch",
    bg: "transparent",
    border: 0,
    color: "inherit",
    display: "flex",
    flex: 1,
    font: "inherit",
    minWidth: 0,
    padding: 0,
    textAlign: "left",
  }),
};

function ReminderRow({
  reminder,
  firing,
  onOpen,
  onSwitch,
}: {
  reminder: Reminder;
  firing: Firing | undefined;
  onOpen: () => void;
  onSwitch: (on: boolean) => void;
}) {
  const name = reminderName(reminder);
  const shown = remindable(reminder.kind, useContext(OwnPatternsContext));
  const picked = shown.filter((pattern) => !reminder.skip.includes(pattern.id));
  let detail: string | undefined;
  if (reminder.on) {
    detail = firing
      ? `次は ${firingText(firing.when)}・${shiftText(firing)}`
      : "この先、届くシフトがありません";
  }
  const frame = useRowClass(detail !== undefined);
  return (
    <div className={cx(frame, listRow.pressable)} data-list-row="">
      <button className={reminderRow.open} onClick={onOpen} type="button">
        <span
          className={cx(
            listRow.label,
            listRow.labelGrow,
            !reminder.on && reminderRow.off
          )}
        >
          <span className={reminderRow.name}>
            {name}
            {/* The shifts it goes off for, when not all of them. */}
            {picked.length < shown.length && (
              <span className={reminderRow.marks}>
                {picked.map((pattern) => (
                  <ShiftMark key={pattern.id} shift={pattern.id} size={16} />
                ))}
                <span className={srOnly}>
                  {picked.map((pattern) => pattern.name).join("・")}だけ
                </span>
              </span>
            )}
          </span>
          {detail && <small>{detail}</small>}
        </span>
      </button>
      <Toggle checked={reminder.on} label={name} onChange={onSwitch} />
    </div>
  );
}

type Editing = { reminder?: Reminder } | undefined;

// Reminders as the clock app lists alarms: each on its own switch, a tap
// to change it, and as many as wanted.
export function RemindersPage({
  schedule,
  onBack,
}: {
  schedule: Schedule;
  onBack: () => void;
}) {
  const reminders = useSettings((state) => state.device.reminders);
  const setReminders = useSettings((state) => state.setReminders);
  const book = usePatterns();
  const { ask, prompt } = usePermissionPrompt();
  const [editing, setEditing] = useState<Editing>();
  const save = (saved: Reminder) => {
    ask(() => {
      setReminders(
        reminders.some((reminder) => reminder.id === saved.id)
          ? reminders.map((reminder) =>
              reminder.id === saved.id ? saved : reminder
            )
          : [...reminders, saved]
      );
      setEditing(undefined);
    });
  };
  return (
    <>
      <PageHeader back="設定" onBack={onBack} title="リマインド" />
      <div className={page}>
        <PermissionCard
          onAsk={() => {
            ask();
          }}
        />
        <section>
          <List>
            {reminders.map((reminder) => (
              <ReminderRow
                firing={nextFiring(reminder, schedule, book)}
                key={reminder.id}
                onOpen={() => {
                  setEditing({ reminder });
                }}
                onSwitch={(on) => {
                  setReminders(
                    reminders.map((item) =>
                      item.id === reminder.id ? { ...item, on } : item
                    )
                  );
                  if (on) {
                    ask();
                  }
                }}
                reminder={reminder}
              />
            ))}
            <AddRow
              label="リマインドを追加"
              onClick={() => {
                setEditing({});
              }}
            />
          </List>
        </section>
      </div>
      <Sheet
        label={editing?.reminder ? "リマインドを編集" : "リマインドを追加"}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(undefined);
          }
        }}
        open={editing !== undefined}
      >
        {editing && (
          <ReminderSheet
            book={book}
            onCancel={() => {
              setEditing(undefined);
            }}
            onDelete={
              editing.reminder &&
              (() => {
                setReminders(
                  reminders.filter((item) => item.id !== editing.reminder?.id)
                );
                setEditing(undefined);
              })
            }
            onSave={save}
            reminder={editing.reminder}
            reminders={reminders}
            schedule={schedule}
          />
        )}
      </Sheet>
      {prompt}
    </>
  );
}

type Draft = {
  kind: ReminderKind;
  time: string;
  minutes: number;
  skip: Shift[];
};

function draftOf(reminder: Reminder | undefined): Draft {
  if (!reminder) {
    return {
      kind: "dayBefore",
      minutes: defaultBeforeMinutes,
      skip: [],
      time: defaultDayBeforeTime,
    };
  }
  return reminder.kind === "dayBefore"
    ? {
        kind: "dayBefore",
        minutes: defaultBeforeMinutes,
        skip: reminder.skip,
        time: reminder.time,
      }
    : {
        kind: "beforeStart",
        minutes: reminder.minutes,
        skip: reminder.skip,
        time: defaultDayBeforeTime,
      };
}

function reminderOf(draft: Draft, id: string, on: boolean): Reminder {
  const { skip } = draft;
  return draft.kind === "dayBefore"
    ? { id, kind: "dayBefore", on, skip, time: draft.time }
    : { id, kind: "beforeStart", minutes: draft.minutes, on, skip };
}

function newId(reminders: Reminder[]) {
  const used = new Set(reminders.map((reminder) => reminder.id));
  let count = reminders.length;
  while (used.has(`reminder-${count}`)) {
    count += 1;
  }
  return `reminder-${count}`;
}

const beforeOptions = beforeStartOptions.map((minutes) => ({
  label: `${beforeText(minutes)}前`,
  value: String(minutes),
}));

const kindOptions: { kind: ReminderKind; name: string }[] = [
  { kind: "dayBefore", name: "前日" },
  { kind: "beforeStart", name: "開始前" },
];

const sheetStack = css({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
});

// When a reminder goes off, with the notification it sends next drawn
// under it, so what arrives is seen before saving.
function ReminderSheet({
  reminder,
  reminders,
  schedule,
  book,
  onSave,
  onCancel,
  onDelete,
}: {
  reminder: Reminder | undefined;
  reminders: Reminder[];
  schedule: Schedule;
  book: PatternBook;
  onSave: (reminder: Reminder) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(reminder));
  const shown = remindable(draft.kind, useContext(OwnPatternsContext));
  const picked = shown.filter((pattern) => !draft.skip.includes(pattern.id));
  const saved = reminderOf(
    draft,
    reminder?.id ?? newId(reminders),
    reminder?.on ?? true
  );
  return (
    <>
      <DecideHeading
        action="保存"
        disabled={picked.length === 0}
        onAction={() => {
          onSave(saved);
        }}
        onCancel={onCancel}
        title={reminder ? "リマインドを編集" : "リマインドを追加"}
      />
      <div className={sheetBody}>
        <div className={sheetStack}>
          <SegmentedControl
            label="いつ"
            onValueChange={(kind) => {
              setDraft({
                ...draft,
                kind: kind === "beforeStart" ? "beforeStart" : "dayBefore",
              });
            }}
            size="compact"
            value={draft.kind}
          >
            {kindOptions.map((option) => (
              <Segment
                key={option.kind}
                label={option.name}
                value={option.kind}
              >
                {option.name}
              </Segment>
            ))}
          </SegmentedControl>
          <section>
            <List>
              {draft.kind === "dayBefore" ? (
                <ListRow
                  control={
                    <TimeField
                      label="時刻"
                      onValueChange={(time) => {
                        setDraft({ ...draft, time });
                      }}
                      value={draft.time}
                    />
                  }
                  label="時刻"
                />
              ) : (
                <ListRow
                  control={
                    <PullDownMenu label={`${beforeText(draft.minutes)}前`}>
                      <MenuPicker
                        onValueChange={(minutes) => {
                          setDraft({ ...draft, minutes: Number(minutes) });
                        }}
                        options={beforeOptions}
                        value={String(draft.minutes)}
                      />
                    </PullDownMenu>
                  }
                  label="シフトの開始"
                />
              )}
            </List>
          </section>
          {/* A row each, checked when it sends, as iOS's lists that pick
              several. */}
          <Section title="届くシフト">
            <List>
              {shown.map((pattern) => {
                const on = !draft.skip.includes(pattern.id);
                return (
                  <ListRow
                    aria-pressed={on}
                    arrow={
                      <Check
                        aria-hidden="true"
                        className={sendsCheck}
                        size={20}
                        visibility={on ? "visible" : "hidden"}
                      />
                    }
                    key={pattern.id}
                    label={pattern.name}
                    leading={<ShiftMark shift={pattern.id} size={20} />}
                    onClick={() => {
                      setDraft({
                        ...draft,
                        skip: on
                          ? [...draft.skip, pattern.id]
                          : draft.skip.filter((id) => id !== pattern.id),
                      });
                    }}
                  />
                );
              })}
            </List>
          </Section>
          <NotificationSample
            book={book}
            reminder={saved}
            schedule={schedule}
          />
          {onDelete && (
            <DestructiveButton onClick={onDelete}>
              このリマインドを削除
            </DestructiveButton>
          )}
        </div>
      </div>
    </>
  );
}

// A notification as the lock screen shows it: the app's icon, its name and
// when, then the title and its line.
const banner = {
  body: css({
    display: "flex",
    flex: 1,
    flexDirection: "column",
    gap: "2px",
    minWidth: 0,
  }),
  head: css({
    color: "text.tertiary",
    display: "flex",
    justifyContent: "space-between",
    textStyle: "caption",
  }),
  // Floating on its own ground, as a notification lies over the lock
  // screen, so it is not taken for one more of the rows above it.
  root: css({
    alignItems: "flex-start",
    bg: "background.card",
    borderRadius: "2xl",
    boxShadow: "md",
    color: "text.primary",
    display: "flex",
    gap: "12px",
    padding: "12px 16px",
  }),
  // A notification's lines as it sends them, one a day changed.
  text: css({ textStyle: "subheadline", whiteSpace: "pre-line" }),
  title: css({ fontWeight: 600, textStyle: "subheadline" }),
};

// The next one the reminder sends; with nothing ahead on the schedule, one
// for tomorrow's first pattern that it would fire for, so the words still
// show.
function NotificationSample({
  reminder,
  schedule,
  book,
}: {
  reminder: Reminder;
  schedule: Schedule;
  book: PatternBook;
}) {
  const next = nextFiring(reminder, schedule, book);
  const pattern =
    next?.pattern ??
    Object.values(book).find(
      (item) =>
        item !== undefined &&
        !reminder.skip.includes(item.id) &&
        (reminder.kind === "dayBefore" || item.time !== undefined)
    );
  if (!pattern) {
    return null;
  }
  const entry = next?.entry ?? { shift: pattern.id };
  return (
    <section>
      <h4 className={sampleTitle}>
        {next ? `次の通知・${firingText(next.when)}` : "通知の例"}
      </h4>
      <div className={sampleGround}>
        <NotificationBanner
          {...notificationText(reminder, { entry, pattern })}
        />
      </div>
    </section>
  );
}

// One notification from the app, as the lock screen shows it.
export function NotificationBanner({
  title,
  body,
}: {
  title: string;
  body?: string;
}) {
  const icons = useAppIcons();
  const icon = useAppIconInUse();
  return (
    <div aria-label={`通知：${title}`} className={banner.root} role="img">
      <AppIcon size={38} src={icons[icon]} />
      <div className={banner.body}>
        <span className={banner.head}>
          ポチカル
          <span>今</span>
        </span>
        <span className={banner.title}>{title}</span>
        {body && <span className={banner.text}>{body}</span>}
      </div>
    </div>
  );
}

// The ground the sample lies on, as a notification lies over the lock
// screen: a white banner on the white page would melt into it.
const sampleGround = css({
  bg: "fill.quaternary",
  borderRadius: "4xl",
  padding: "8px",
});

const sampleTitle = css({
  color: "text.tertiary",
  fontWeight: 600,
  margin: "0 0 8px 16px",
  textStyle: "subheadline",
});

// The chats of each group, on or off. The same switch is in the group's own
// settings; off, its group chat and one-to-one chats alike stay quiet, but
// for a line that mentions you, as in LINE and Slack: it is meant for you.
// メンションはいつも通知, turned off, silences those too.
export function ChatNotificationsPage({ onBack }: { onBack: () => void }) {
  const groups = useUser((state) => state.groups);
  const setGroups = useUser((state) => state.setGroups);
  const mentionsWhenMuted = useUser((state) => state.mentionsWhenMuted);
  const blocked = useUser((state) => state.blocked);
  const setBlocked = useUser((state) => state.setBlocked);
  const [unblocking, setUnblocking] = useState<Member>();
  // Each blocked member with a group you share, to say who they are.
  const blockedMembers = blocked.flatMap((id) => {
    for (const group of groups) {
      const member = sampleOthers(group.id).find((other) => other.id === id);
      if (member) {
        return [{ group, member }];
      }
    }
    return [];
  });
  const setMentionsWhenMuted = useUser((state) => state.setMentionsWhenMuted);
  const { ask, prompt } = usePermissionPrompt();
  const setMuted = (groupId: string, chatId: string, muted: boolean) => {
    setGroups(
      groups.map((item) =>
        item.id === groupId ? withMuted(item, chatId, muted) : item
      )
    );
    if (!muted) {
      ask();
    }
  };
  // The one-to-one chats turned off, as the page opened: one turned back
  // on stays in sight, so it can be turned off again.
  const [quiet] = useState(() =>
    groups.flatMap((group) =>
      sampleOthers(group.id)
        .filter((member) => isMuted(group, member.id))
        .map((member) => ({ group, member }))
    )
  );
  return (
    <>
      <PageHeader back="設定" onBack={onBack} title="チャット" />
      <div className={page}>
        <PermissionCard
          onAsk={() => {
            ask();
          }}
        />
        <Section title="全体チャット">
          <List>
            {groups.map((group) => (
              <SwitchRow
                checked={!isMuted(group, groupChat)}
                key={group.id}
                label={<span className={listRow.labelText}>{group.name}</span>}
                leading={
                  <span aria-hidden="true" className={groupMark}>
                    <GroupIcon mark={group.mark} size={16} />
                  </span>
                }
                onChange={(on) => {
                  setMuted(group.id, groupChat, !on);
                }}
              />
            ))}
          </List>
          {mentionsWhenMuted && (
            <Note>オフにしても、自分へのメンションは通知されます。</Note>
          )}
        </Section>
        {/* Only those turned off: each is turned off in its own chat's
            menu, and found again here. */}
        <Section title="個人チャット">
          {quiet.length > 0 && (
            <List>
              {quiet.map(({ group, member }) => (
                <SwitchRow
                  checked={
                    !isMuted(
                      groups.find((item) => item.id === group.id) ?? group,
                      member.id
                    )
                  }
                  detail={group.name}
                  key={`${group.id}:${member.id}`}
                  label={member.name}
                  leading={<Avatar member={member} size={28} />}
                  onChange={(on) => {
                    setMuted(group.id, member.id, !on);
                  }}
                />
              ))}
            </List>
          )}
          <Note>
            個人チャットの通知は、それぞれのチャットの右上のメニューでオフにできます。
          </Note>
        </Section>
        {/* One switch for every chat: wanting a group quiet even when it
            calls you is rare, and kept simple until someone asks for it
            group by group. */}
        <Section title="メンション">
          <List>
            <SwitchRow
              checked={mentionsWhenMuted}
              detail="通知をオフにしたチャットでも"
              label="メンションはいつも通知"
              onChange={setMentionsWhenMuted}
            />
          </List>
        </Section>
        {/* Where a block is undone besides their profile; shown only
            while there is one. */}
        {blockedMembers.length > 0 && (
          <Section title="ブロック中のメンバー">
            <List>
              {blockedMembers.map(({ group, member }) => (
                <ListRow
                  arrow={false}
                  detail={group.name}
                  key={member.id}
                  label={member.name}
                  leading={<Avatar member={member} size={28} />}
                  onClick={() => {
                    setUnblocking(member);
                  }}
                  value="解除"
                  valueClassName={unblockValue}
                />
              ))}
            </List>
          </Section>
        )}
      </div>
      {unblocking && (
        <ConfirmDialog
          action="解除"
          message="メッセージがまた表示され、個人チャットも届くようになります。"
          onCancel={() => {
            setUnblocking(undefined);
          }}
          onConfirm={() => {
            setBlocked(blocked.filter((id) => id !== unblocking.id));
            setUnblocking(undefined);
          }}
          title={`${unblocking.name}のブロックを解除しますか？`}
        />
      )}
      {prompt}
    </>
  );
}

// The members' shifts entered or changed, each group on or off (#1316),
// the same switch as in the group's own settings. The server gathers what
// someone enters in one go into one notification, sent a few minutes after
// they stop, so the page says so and shows one.
export function ShiftNotificationsPage({ onBack }: { onBack: () => void }) {
  const groups = useUser((state) => state.groups);
  const setGroups = useUser((state) => state.setGroups);
  const { ask, prompt } = usePermissionPrompt();
  const sample = groups.find((group) => group.id === sampleShiftNotice.groupId);
  const member = sampleOthers(sampleShiftNotice.groupId).find(
    (item) => item.id === sampleShiftNotice.memberId
  );
  return (
    <>
      <PageHeader back="設定" onBack={onBack} title="シフトの変更" />
      <div className={page}>
        <PermissionCard
          onAsk={() => {
            ask();
          }}
        />
        <Section title="グループ">
          <List>
            {groups.map((group) => (
              <SwitchRow
                checked={group.mutedShifts !== true}
                key={group.id}
                label={<span className={listRow.labelText}>{group.name}</span>}
                leading={
                  <span aria-hidden="true" className={groupMark}>
                    <GroupIcon mark={group.mark} size={16} />
                  </span>
                }
                onChange={(on) => {
                  setGroups(
                    groups.map((item) =>
                      item.id === group.id
                        ? { ...item, mutedShifts: !on }
                        : item
                    )
                  );
                  if (on) {
                    ask();
                  }
                }}
              />
            ))}
          </List>
          <Note>
            メンバーがシフトを入力・変更すると、数分後にまとめてお知らせします。
          </Note>
        </Section>
        {sample && member && (
          <section>
            <h4 className={sampleTitle}>通知の例</h4>
            <div className={sampleGround}>
              <NotificationBanner
                {...shiftNoticeText(
                  sample.name,
                  member.name,
                  sampleShiftNotice.changes
                )}
              />
            </div>
          </section>
        )}
      </div>
      {prompt}
    </>
  );
}

// 解除 at a blocked member's row, in the accent, as a row's action.
const unblockValue = css({ color: "accent.default" });

// The group's mark, as the group settings' row shows it.
const groupMark = css({
  bg: "background.card",
  borderRadius: "sm",
  display: "grid",
  flexShrink: 0,
  height: "28px",
  overflow: "hidden",
  placeItems: "center",
  width: "28px",
});
