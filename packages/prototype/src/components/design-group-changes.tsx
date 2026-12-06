import historySymbol from "@iconify-icons/material-symbols/history-rounded";
import { css, cx } from "@pochical/styled-system/css";
import { ChevronRight } from "lucide-react";

import { formatDay } from "../lib/design-days";
import type { Group, Member } from "../lib/design-group-data";
import { changedAtText, shiftChangeLines } from "../lib/design-shift-notice";
import type { ShiftChangeBatch } from "../lib/design-shift-notice";
import { chatRow } from "./design-chat-style";
import { Avatar } from "./design-group-parts";
import { BackButton, PageHeader } from "./design-header";
import { List, ListRow, listRow } from "./design-list";
import { Note, Section, srOnly } from "./design-ui";

// A group's shifts as they changed (#1316): what each member entered in
// one go, as its notification said it, newest first. The hub shows those
// not seen yet under the week, folding to one row to 変更履歴 once all
// are; 変更履歴 shows them all. One not seen yet is
// bold with a dot, as a chat with unread lines, so a change is found
// however its notification went: missed, swiped away or turned off.

// The hub's few; すべて見る opens them all.
const RECENT = 3;

const styles = {
  dot: css({
    bg: "accent.default",
    borderRadius: "circle",
    flexShrink: 0,
    height: "8px",
    width: "8px",
  }),
  lines: css({
    color: "text.secondary",
    textStyle: "caption",
    whiteSpace: "pre-line",
  }),
  link: css({
    alignItems: "center",
    bg: "transparent",
    border: 0,
    color: "accent.default",
    display: "flex",
    gap: "2px",
    padding: 0,
    textStyle: "subheadline",
  }),
  page: css({ display: "flex", flexDirection: "column", gap: "8px" }),
  row: css({ alignItems: "flex-start", paddingBlock: "12px" }),
  unseen: css({ fontWeight: 700 }),
};

// The days changed, a line each, or what was entered: the row's name
// and time say who and when.
function linesOf(batch: ShiftChangeBatch) {
  const { what, lines } = shiftChangeLines(batch.changes);
  return lines.length > 0 ? lines.join("\n") : what;
}

export function ChangeRow({
  batch,
  member,
  seen,
  onOpen,
}: {
  batch: ShiftChangeBatch;
  member: Member;
  seen: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      className={cx(listRow.twoLine, listRow.pressable, styles.row)}
      data-list-row=""
      onClick={onOpen}
      type="button"
    >
      <Avatar member={member} size={28} />
      <span className={chatRow.text}>
        <span className={cx(chatRow.name, !seen && styles.unseen)}>
          {member.name}
          {!seen && <span className={srOnly}>、未確認</span>}
        </span>
        <small className={styles.lines}>{linesOf(batch)}</small>
      </span>
      <span className={chatRow.meta}>
        <small className={chatRow.time}>{changedAtText(batch.at)}</small>
        {!seen && <span aria-hidden="true" className={styles.dot} />}
      </span>
    </button>
  );
}

function memberOf(group: Group, batch: ShiftChangeBatch) {
  return group.members.find((member) => member.id === batch.memberId);
}

// The hub's 最近の変更, under the week.
export function RecentChanges({
  group,
  changes,
  seen,
  onOpen,
  onAll,
}: {
  group: Group;
  changes: ShiftChangeBatch[];
  seen: readonly string[];
  onOpen: (batch: ShiftChangeBatch) => void;
  onAll: () => void;
}) {
  if (group.members.length <= 1) {
    return null;
  }
  const unseen = changes.filter((batch) => !seen.includes(batch.id));
  // All seen: one row to 変更履歴, saying when the last change was, so
  // the chats stay where they were.
  if (unseen.length === 0) {
    const [latest] = changes;
    return (
      <section>
        <List>
          <ListRow
            label="変更履歴"
            onClick={onAll}
            symbol={historySymbol}
            value={latest ? changedAtText(latest.at) : "まだありません"}
          />
        </List>
      </section>
    );
  }
  // Changes not seen yet: those, a row each, until seen.
  return (
    <Section
      note={`未確認${unseen.length}件`}
      title="最近の変更"
      trailing={
        <button className={styles.link} onClick={onAll} type="button">
          すべて見る
          <ChevronRight aria-hidden="true" size={15} />
        </button>
      }
    >
      <List>
        {unseen.slice(0, RECENT).map((batch) => {
          const member = memberOf(group, batch);
          return (
            member && (
              <ChangeRow
                batch={batch}
                key={batch.id}
                member={member}
                onOpen={() => {
                  onOpen(batch);
                }}
                seen={false}
              />
            )
          );
        })}
      </List>
    </Section>
  );
}

// 変更履歴: every change kept, newest first.
export function ChangesPage({
  group,
  changes,
  seen,
  onOpen,
  onBack,
}: {
  group: Group;
  changes: ShiftChangeBatch[];
  seen: readonly string[];
  onOpen: (batch: ShiftChangeBatch) => void;
  onBack: () => void;
}) {
  return (
    <>
      <PageHeader
        inlineTitle="変更履歴"
        leading={<BackButton onClick={onBack}>{group.name}</BackButton>}
      />
      <div className={styles.page}>
        <List>
          {changes.map((batch) => {
            const member = memberOf(group, batch);
            return (
              member && (
                <ChangeRow
                  batch={batch}
                  key={batch.id}
                  member={member}
                  onOpen={() => {
                    onOpen(batch);
                  }}
                  seen={seen.includes(batch.id)}
                />
              )
            );
          })}
        </List>
        <Note>メンバーがグループを抜けると、その人の変更も消えます。</Note>
      </div>
    </>
  );
}

// A day's sheet: when the member's shift that day last changed, and from
// what, under their row.
export function dayChangeText(
  changes: ShiftChangeBatch[],
  member: Member,
  date: Date
) {
  for (const batch of changes) {
    if (batch.memberId !== member.id) {
      continue;
    }
    const change = batch.changes.find(
      (item) => formatDay(item.date) === formatDay(date)
    );
    if (change) {
      return change.before === undefined
        ? `${changedAtText(batch.at)}に入力`
        : `${changedAtText(batch.at)}に変更（${change.before}から）`;
    }
  }
}
