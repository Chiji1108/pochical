import { css } from "@pochical/styled-system/css";
import { CalendarClock } from "lucide-react";
import { useState } from "react";

import type { Member, Message } from "../lib/design-group-data";
import { ShiftChangeCard } from "./design-chat-cards";
import { ChoiceChip, ChoiceGrid } from "./design-choices";
import { Avatar } from "./design-group-parts";
import { people } from "./design-group-shifts-parts";
import { PageHeader } from "./design-header";
import { Screen } from "./design-ui";

// The group chat's shifts changed alone (#1316), as its 写真 lists its
// photos: from the chat's ⋯, the members' lines of shifts changed, the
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
  header: css({ paddingBottom: "16px" }),
  item: css({
    alignItems: "flex-start",
    bg: "transparent",
    border: 0,
    color: "inherit",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "12px 0",
    textAlign: "left",
    width: "100%",
  }),
  items: css({
    display: "flex",
    flexDirection: "column",
    listStyle: "none",
    margin: 0,
    padding: 0,
  }),
  scroll: css({
    flex: 1,
    marginBottom: "calc(-1 * var(--safe-bottom))",
    minHeight: 0,
    overflowY: "auto",
    paddingBottom: "var(--safe-bottom)",
  }),
  when: css({ color: "text.tertiary", textStyle: "caption" }),
  who: css({
    alignItems: "center",
    display: "flex",
    gap: "8px",
    textStyle: "subheadline",
  }),
};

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
          <ul aria-label="シフトの変更" className={list.items}>
            {lines.map((message) => {
              const member = members.find((item) => item.id === message.from);
              if (
                message.content.kind !== "shifts" ||
                message.id === undefined
              ) {
                return null;
              }
              const { id } = message;
              return (
                <li key={id}>
                  <button
                    aria-label={`${member?.name ?? ""}のシフトの変更、${message.when ?? ""} ${message.time}。押すとチャットのその位置`}
                    className={list.item}
                    onClick={() => {
                      onJump(id);
                    }}
                    type="button"
                  >
                    <span className={list.who}>
                      {member && <Avatar member={member} />}
                      {member?.name}
                      <span className={list.when}>
                        {message.when} {message.time}
                      </span>
                    </span>
                    <ShiftChangeCard
                      changes={message.content.changes}
                      member={member}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Screen>
  );
}
