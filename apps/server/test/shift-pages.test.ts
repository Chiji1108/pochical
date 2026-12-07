import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { describe, expect, it } from "vitest";

import type { LineContent } from "../src/chat-content";
import { directThread, shiftsPage } from "../src/group-chat";
import { chatLines, memberBlocks } from "../src/group-do-schema";

// シフトの変更's pages (spec/sync-protocol.md, Chat; spec/chat.md, Shifts
// changed): 全体チャット's lines of shifts changed alone, paged back from
// the latest without the lines between them.

type Line = {
  authorId: string;
  kind: "shifts" | "words" | "unsent";
  seq: number;
  threadId?: string;
};

const contentOf = (kind: Line["kind"]): LineContent => {
  if (kind === "shifts") {
    return {
      days: [{ after: '{"name":"休み"}', before: null, date: "2026-12-24" }],
      kind: "shifts",
    };
  }
  return kind === "unsent"
    ? { kind: "unsent" }
    : { edited: false, kind: "words", preview: null, text: "words" };
};

/** What a ChatShiftsRequest answers r, pages of `size`, in a group whose chats hold `lines` and where r has blocked `blocked`. */
const pageOf = async ({
  beforeSeq,
  blocked = [],
  lines,
  size,
}: {
  beforeSeq: number;
  blocked?: string[];
  lines: Line[];
  size: number;
}): Promise<{ atStart: boolean; seqs: number[]; kinds: string[] }> =>
  await runInDurableObject(
    env.GROUPS.getByName(crypto.randomUUID()),
    (_, state) => {
      const db = drizzle(state.storage);
      for (const [index, line] of lines.entries()) {
        db.insert(chatLines)
          .values({
            authorId: line.authorId,
            content: contentOf(line.kind),
            createdCursor: index + 1,
            cursor: index + 1,
            opId: `op-${index}`,
            sentAt: new Date(line.seq),
            seq: line.seq,
            threadId: line.threadId ?? "group",
          })
          .run();
      }
      for (const blockedId of blocked) {
        db.insert(memberBlocks).values({ blockedId, userId: "r" }).run();
      }
      const page = shiftsPage(db, "r", BigInt(beforeSeq), size);
      return {
        atStart: page.atStart,
        kinds: page.lines.map(({ content }) => content?.kind.case ?? ""),
        seqs: page.lines.map(({ seq }) => Number(seq)),
      };
    }
  );

// Shifts changed at 2, 4, 6, 7 and 9, b's at 7; words at 1, 3 and 8, a
// line of shifts taken back at 5, and one in a one-to-one chat at 10.
const chat: Line[] = [
  { authorId: "m", kind: "words", seq: 1 },
  { authorId: "m", kind: "shifts", seq: 2 },
  { authorId: "m", kind: "words", seq: 3 },
  { authorId: "m", kind: "shifts", seq: 4 },
  { authorId: "m", kind: "unsent", seq: 5 },
  { authorId: "m", kind: "shifts", seq: 6 },
  { authorId: "b", kind: "shifts", seq: 7 },
  { authorId: "m", kind: "words", seq: 8 },
  { authorId: "m", kind: "shifts", seq: 9 },
  {
    authorId: "m",
    kind: "shifts",
    seq: 1,
    threadId: directThread("m", "r"),
  },
];

describe("シフトの変更's pages", () => {
  it.each([
    { atStart: false, beforeSeq: 0, seqs: [7, 9] },
    { atStart: false, beforeSeq: 7, seqs: [4, 6] },
    { atStart: true, beforeSeq: 4, seqs: [2] },
    { atStart: true, beforeSeq: 2, seqs: [] },
  ])(
    "hold the group chat's lines of shifts changed alone, oldest first (before $beforeSeq)",
    async ({ atStart, beforeSeq, seqs }) => {
      await expect(
        pageOf({ beforeSeq, lines: chat, size: 2 })
      ).resolves.toStrictEqual({
        atStart,
        kinds: seqs.map(() => "shifts"),
        seqs,
      });
    }
  );

  it("reach the start on a page that holds the last", async () => {
    await expect(
      pageOf({ beforeSeq: 6, lines: chat, size: 2 })
    ).resolves.toMatchObject({ atStart: true, seqs: [2, 4] });
  });

  it("leave out a member's the reader blocked", async () => {
    await expect(
      pageOf({ beforeSeq: 0, blocked: ["b"], lines: chat, size: 2 })
    ).resolves.toMatchObject({ atStart: false, seqs: [6, 9] });
  });
});
