import { and, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import type { OwnerChange } from "./chat-content";
import type { Change } from "./gen/pochical/v1/sync_pb";
import {
  atLine,
  chatLineChanges,
  GROUP_THREAD,
  kindIs,
  writeNotice,
} from "./group-chat";
import { chatLines } from "./group-do-schema";

// A calendar's change of owner as its group's chat says it (spec/chat.md,
// Changing a calendar's owner): a card while it waits for the one who
// confirms it, then the line it ends as. The calendar itself is moved by
// its owner's User DO (calendar-passing.ts).

type Card = { change: OwnerChange; seq: number };

/** A calendar, as `from`'s, that went or is to go to `to`. */
type Moved = Pick<OwnerChange, "calendarId" | "from" | "to">;

const cardsIn = (
  db: DrizzleSqliteDODatabase,
  state: OwnerChange["state"]
): Card[] =>
  db
    .select()
    .from(chatLines)
    .where(
      and(
        kindIs("notice"),
        sql`${chatLines.content} ->> '$.notice.ownerChange.state' = ${state}`
      )
    )
    .all()
    .flatMap(({ content, seq }) =>
      content.kind === "notice" && content.notice.ownerChange !== undefined
        ? [{ change: content.notice.ownerChange, seq }]
        : []
    );

/** The card at `seq` of the group's chat, or the line it ended as. */
export const cardAt = (
  db: DrizzleSqliteDODatabase,
  seq: number
): OwnerChange | undefined => {
  const content = db
    .select({ content: chatLines.content })
    .from(chatLines)
    .where(atLine(GROUP_THREAD, seq))
    .get()?.content;
  return content?.kind === "notice" ? content.notice.ownerChange : undefined;
};

const settle = (
  db: DrizzleSqliteDODatabase,
  cards: Card[],
  state: OwnerChange["state"],
  nextCursor: () => number
): Change[] =>
  cards.flatMap(({ change, seq }) =>
    chatLineChanges(
      db,
      db
        .update(chatLines)
        .set({
          content: {
            kind: "notice",
            notice: { kind: "ownerChange", ownerChange: { ...change, state } },
          },
          cursor: nextCursor(),
        })
        .where(atLine(GROUP_THREAD, seq))
        .returning()
        .all()
    )
  );

const isOf = (
  { change }: Card,
  { calendarId, from }: { calendarId: string; from: string }
): boolean => change.calendarId === calendarId && change.from === from;

/**
 * The proposal's card, unless the same waits already. Its owner offering
 * the calendar to someone calls off their offer to another, as it can be
 * only one person's.
 */
export const writeProposal = (
  db: DrizzleSqliteDODatabase,
  proposed: Omit<OwnerChange, "state">,
  nextCursor: () => number
): Change[] => {
  const waiting = cardsIn(db, "waiting").filter((card) => isOf(card, proposed));
  const { asked, from, to } = proposed;
  if (
    waiting.some(({ change }) => change.to === to && change.asked === asked)
  ) {
    return [];
  }
  const earlier = asked ? [] : waiting.filter(({ change }) => !change.asked);
  return [
    ...settle(db, earlier, "cancelled", nextCursor),
    writeNotice(
      db,
      asked ? to : from,
      {
        kind: "ownerChange",
        ownerChange: { ...proposed, state: "waiting" },
      },
      nextCursor()
    ),
  ];
};

/** The card called off, while it waits. */
export const cancelCard = (
  db: DrizzleSqliteDODatabase,
  seq: number,
  nextCursor: () => number
): Change[] =>
  settle(
    db,
    cardsIn(db, "waiting").filter((card) => card.seq === seq),
    "cancelled",
    nextCursor
  );

/** The cards someone leaving the group is of, called off. */
export const cancelCardsOf = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  nextCursor: () => number
): Change[] =>
  settle(
    db,
    cardsIn(db, "waiting").filter(
      ({ change }) => change.from === userId || change.to === userId
    ),
    "cancelled",
    nextCursor
  );

/**
 * The names a deleted account gave its calendars, gone from the cards
 * called off; one whose calendar has a new owner keeps it, as theirs.
 */
export const eraseCardNames = (
  db: DrizzleSqliteDODatabase,
  userId: string,
  nextCursor: () => number
): Change[] =>
  settle(
    db,
    cardsIn(db, "cancelled").flatMap(({ change, seq }) =>
      change.from === userId
        ? [{ change: { ...change, calendarName: "" }, seq }]
        : []
    ),
    "cancelled",
    nextCursor
  );

/**
 * The cards of a calendar whose owner changed: done for the one it went
 * to, called off for anyone else.
 */
export const settleChanged = (
  db: DrizzleSqliteDODatabase,
  changed: Moved,
  nextCursor: () => number
): Change[] => {
  const waiting = cardsIn(db, "waiting").filter((card) => isOf(card, changed));
  const isTo = ({ change }: Card) => change.to === changed.to;
  return [
    ...settle(db, waiting.filter(isTo), "done", nextCursor),
    ...settle(
      db,
      waiting.filter((card) => !isTo(card)),
      "cancelled",
      nextCursor
    ),
  ];
};

/**
 * A calendar's change of owner said by a line of its own, unless a card of
 * it says so, as when its owner passed it on leaving.
 */
export const sayChanged = (
  db: DrizzleSqliteDODatabase,
  changed: Moved & { calendarName: string },
  nextCursor: () => number
): Change[] =>
  cardsIn(db, "done").some(
    (card) => isOf(card, changed) && card.change.to === changed.to
  )
    ? []
    : [
        writeNotice(
          db,
          changed.from,
          {
            kind: "ownerChange",
            ownerChange: { ...changed, asked: false, state: "done" },
          },
          nextCursor()
        ),
      ];
