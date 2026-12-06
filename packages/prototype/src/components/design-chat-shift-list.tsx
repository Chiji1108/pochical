import { css, cx } from "@pochical/styled-system/css";
import { CalendarClock } from "lucide-react";
import { useState } from "react";

import type { Member, Message } from "../lib/design-group-data";
import { shiftChangeLines } from "../lib/design-shift-notice";
import { chatRow } from "./design-chat-style";
import { ChoiceChip, ChoiceGrid } from "./design-choices";
import { Avatar } from "./design-group-parts";
import { people } from "./design-group-shifts-parts";
import { PageHeader } from "./design-header";
import { List, listRow } from "./design-list";
import { Screen, Section } from "./design-ui";

// The group chat's shifts changed alone (#1316), as its 写真 lists its
// photos: from the chat's ⋯, the members' lines of shifts changed, a row
// each as the chats are listed, the days it changed under its writer, the
// latest first, picked down to one member by the chips over them, as
// 1人ずつ picks whom it shows. Each opens the chat on itself, with what
// was said under it. Nothing is kept apart from the chat: this is the
// chat, its other lines left out.

const ALL = "all";

const list = {
  empty: css({
    alignItems: "center",
    color: "text.tertiary",
    display: "flex",
    flex: 1,
    flexDirection: "column",
    gap: "12px",
    justifyContent: "center",
    textStyle: "body",
  }),
  days: css({ display: "flex", flexDirection: "column", gap: "24px" }),
  header: css({ paddingBottom: "16px" }),
  // A day changed a line, as its notification says them.
  lines: css({
    color: "text.secondary",
    textStyle: "caption",
    whiteSpace: "pre-line",
  }),
  row: css({ alignItems: "flex-start", paddingBlock: "12px" }),
  scroll: css({
    flex: 1,
    marginBottom: "calc(-1 * var(--safe-bottom))",
    minHeight: 0,
    overflowY: "auto",
    paddingBottom: "var(--safe-bottom)",
    paddingTop: "12px",
  }),
  when: css({ alignSelf: "flex-start", flexShrink: 0 }),
};

// The lines under the day they were written, as the chat itself parts
// its days, the latest day first.
function daysOf(messages: Message[]) {
  const days: { day: string; messages: Message[] }[] = [];
  for (const message of messages) {
    const day = message.when ?? "";
    const last = days.at(-1);
    if (last?.day === day) {
      last.messages.push(message);
    } else {
      days.push({ day, messages: [message] });
    }
  }
  return days;
}

export function ChatShiftList({
  messages,
  members,
  backLabel,
  onBack,
  onJump,
}: {
  messages: Message[];
  members: Member[];
  backLabel: string;
  onBack: () => void;
  // Opens the chat on the line.
  onJump: (id: string) => void;
}) {
  const [picked, setPicked] = useState(ALL);
  const lines = messages
    .filter(
      (message) =>
        message.content.kind === "shifts" &&
        (picked === ALL || message.from === picked)
    )
    .toReversed();
  // Only those who have changed theirs here.
  const writers = members.filter((member) =>
    messages.some(
      (message) =>
        message.content.kind === "shifts" && message.from === member.id
    )
  );
  return (
    <Screen>
      <div className={list.header}>
        <PageHeader
          back={backLabel}
          inlineTitle="シフトの変更"
          onBack={onBack}
        />
      </div>
      {writers.length > 1 && (
        <ChoiceGrid
          className={people.list}
          label="表示する人"
          onValueChange={setPicked}
          value={picked}
        >
          <ChoiceChip className={people.choice} ring="inside" value={ALL}>
            すべて
          </ChoiceChip>
          {writers.map((member) => (
            <ChoiceChip
              avatar
              className={people.choice}
              key={member.id}
              ring="inside"
              value={member.id}
            >
              <Avatar member={member} />
              {member.name}
            </ChoiceChip>
          ))}
        </ChoiceGrid>
      )}
      {lines.length === 0 ? (
        <div className={list.empty}>
          <CalendarClock aria-hidden="true" size={40} strokeWidth={1.5} />
          シフトの変更はまだありません
        </div>
      ) : (
        <div className={list.scroll}>
          <div className={list.days}>
            {daysOf(lines).map(({ day, messages: ofDay }) => (
              <Section key={day} title={day}>
                <List>
                  {ofDay.map((message) => {
                    const member = members.find(
                      (item) => item.id === message.from
                    );
                    if (
                      message.content.kind !== "shifts" ||
                      message.id === undefined
                    ) {
                      return null;
                    }
                    const { id } = message;
                    const { what, lines: days } = shiftChangeLines(
                      message.content.changes
                    );
                    return (
                      <button
                        aria-label={`${member?.name ?? ""}のシフトの変更、${day} ${message.time}。押すとチャットのその位置`}
                        className={cx(
                          listRow.twoLine,
                          listRow.pressable,
                          list.row
                        )}
                        data-list-row=""
                        key={id}
                        onClick={() => {
                          onJump(id);
                        }}
                        type="button"
                      >
                        {member && <Avatar member={member} size={28} />}
                        <span className={chatRow.text}>
                          <span className={chatRow.name}>{member?.name}</span>
                          <small className={list.lines}>
                            {days.length > 0 ? days.join("\n") : what}
                          </small>
                        </span>
                        <small className={cx(chatRow.time, list.when)}>
                          {message.time}
                        </small>
                      </button>
                    );
                  })}
                </List>
              </Section>
            ))}
          </div>
        </div>
      )}
    </Screen>
  );
}
