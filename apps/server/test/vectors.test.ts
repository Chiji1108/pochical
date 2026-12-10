import { create, fromBinary } from "@bufbuild/protobuf";
import { chatPlaces } from "@pochical/design/chat";
import { syncLimits } from "@pochical/design/limits";
import { characterCount, fitsText, isEmoji } from "@pochical/design/text";
import {
  fitsCalendarName,
  fitsCalendarOrder,
  fitsCoworkerName,
  fitsGroupName,
  fitsPatternOrder,
  fitsPersonName,
  fitsRepeatOrders,
  fitsRotation,
} from "@pochical/design/values";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { describe, expect, it } from "vitest";

// The cases every platform checks its own code against (spec/vectors).
import calendarCases from "../../../spec/vectors/calendars.json";
import chatPhotos from "../../../spec/vectors/chat-photos.json";
import chatText from "../../../spec/vectors/chat-text.json";
import chat from "../../../spec/vectors/chat.json";
import fits from "../../../spec/vectors/fits.json";
import groupEnd from "../../../spec/vectors/group-end.json";
import hlc from "../../../spec/vectors/hlc.json";
import orderClears from "../../../spec/vectors/order-clears.json";
import patterns from "../../../spec/vectors/patterns.json";
import shiftChanges from "../../../spec/vectors/shift-changes.json";
import text from "../../../spec/vectors/text.json";
import unread from "../../../spec/vectors/unread.json";
import {
  calendarsInOrder,
  mayEdit,
  memberRows,
  tellsGroup,
} from "../src/calendars";
import type { LineContent } from "../src/chat-content";
import { inviteCodeOf, textParts } from "../src/chat-links";
import { pinStep } from "../src/chat-pins";
import { fitsField } from "../src/day-values";
import { GroupMarkSchema } from "../src/gen/pochical/v1/marks_pb";
import type { GroupMark } from "../src/gen/pochical/v1/marks_pb";
import {
  Calendar_Blanks,
  CalendarEditorsSchema,
  ChatContentSchema,
  ChatNotice_Kind,
  ChatEditSchema,
  ChatShiftChangeSchema,
  DayField,
  PatternSchema,
} from "../src/gen/pochical/v1/sync_pb";
import {
  directThread,
  GROUP_THREAD,
  lineKey,
  plainText,
  reactionsOn,
  shiftsArguments,
  takeChatEdit,
  unreadCount,
} from "../src/group-chat";
import { chatLines, readMarks } from "../src/group-do-schema";
import { endNoticeAt } from "../src/group-end";
import { requireMark } from "../src/group-marks";
import { compareClocks, isAhead } from "../src/hlc";
import { givesWay, heldBackBy } from "../src/order-clears";
import { fitsPattern } from "../src/pattern-values";
import { notifyingCount } from "../src/user-do-values";
import { photosAmong } from "./helpers";

// Which thread two members' one-to-one chat is, as their apps name it.
describe("spec/vectors/chat.json", () => {
  it.each(chatText.plainText)(
    "plainText: $text",
    ({ text: words, names, expected }) => {
      const byId = new Map(Object.entries(names));
      expect(plainText(words, (id) => byId.get(id) ?? id)).toBe(expected);
    }
  );

  it.each(chatText.textParts)(
    "textParts: $name",
    ({ text: words, expected }) => {
      expect(textParts(words)).toStrictEqual(expected);
    }
  );

  it.each(chatText.inviteCode)("inviteCode: $url", ({ url, expected }) => {
    expect(inviteCodeOf(url) ?? null).toBe(expected);
  });

  it.each(chat.directThread)("directThread: $name", ({ a, b, expected }) => {
    expect(directThread(a, b)).toBe(expected);
  });

  // The bytes are the wire's: a kind the apps are to read is that kind to
  // the server, and one they are to take as unknown is no kind of the
  // ChatContent they are generated from either.
  it.each(chat.content)("content: $name", ({ bytes, expected }) => {
    const wireBytes = Uint8Array.from(bytes.match(/../gu) ?? [], (byte) =>
      Number.parseInt(byte, 16)
    );
    const { kind } = fromBinary(ChatContentSchema, wireBytes);
    // A notice the apps cannot word, of no kind they name, is hidden to them.
    const worded =
      kind.case !== "notice" ||
      (kind.value.kind !== ChatNotice_Kind.UNSPECIFIED &&
        kind.value.kind in ChatNotice_Kind);
    const wire = worded ? kind.case : "hidden";
    const words = kind.case === "words" ? kind.value.text : undefined;
    expect({ kind: wire ?? "unknown", words }).toStrictEqual({
      kind: expected.kind,
      words: expected.kind === "words" ? expected.words : undefined,
    });
  });

  it.each(chat.pins)("pins: $name", ({ pins, step, expected }) => {
    expect(pinStep(pins, step)).toStrictEqual(expected);
  });

  // A line's reactions as its group keeps them: those it starts with chosen
  // in the order listed, then the steps, each taken as a member's edit.
  it.each(chat.reactions)(
    "reactions: $name",
    async ({ reactions, steps, expected }) => {
      const chosen = [
        ...reactions.flatMap(({ emoji, userIds }) =>
          userIds.map((user) => ({ emoji, on: true, user }))
        ),
        ...steps,
      ];
      const after = await runInDurableObject(
        env.GROUPS.getByName(crypto.randomUUID()),
        (_, state) => {
          const db = drizzle(state.storage);
          db.insert(chatLines)
            .values({
              authorId: "yuki",
              content: {
                edited: false,
                kind: "words",
                preview: null,
                text: "21日どう？",
              },
              createdCursor: 1,
              cursor: 1,
              opId: "line",
              sentAt: new Date(0),
              seq: 1,
              threadId: GROUP_THREAD,
            })
            .run();
          let cursor = 1;
          const nextCursor = () => {
            cursor += 1;
            return cursor;
          };
          for (const [at, { user, emoji, on }] of chosen.entries()) {
            takeChatEdit(
              db,
              user,
              create(ChatEditSchema, {
                kind: {
                  case: "react",
                  value: { emoji, on, seq: 1n, threadId: GROUP_THREAD },
                },
                opId: `react-${at}`,
              }),
              nextCursor,
              () => true,
              chatPlaces.group
            );
          }
          return reactionsOn(db, [{ seq: 1, threadId: GROUP_THREAD }]).get(
            lineKey(GROUP_THREAD, 1)
          );
        }
      );
      expect(after ?? []).toStrictEqual(expected);
    }
  );
});

describe("spec/vectors/hlc.json", () => {
  it.each(hlc.compare)("$name", ({ a, b, expected }) => {
    expect(Math.sign(compareClocks(a, b))).toBe(expected);
  });

  it.each(hlc.ahead)("$name", ({ now, pastLimitMs, expected }) => {
    const ms = now + syncLimits.clockAheadMs + pastLimitMs;
    expect(isAhead({ counter: 0, device: "phone", ms }, now)).toBe(expected);
  });
});

// The patterns the server takes, which the apps check before they save one.
describe("spec/vectors/patterns.json", () => {
  it.each(patterns.fits)("fits: $name", ({ pattern, expected }) => {
    const { id, ...fields } = pattern;
    expect(fitsPattern(id, create(PatternSchema, fields))).toBe(expected);
  });
});

// The server holds text to the limits with its own count, and marks to
// one emoji, which must be the apps'.
describe("spec/vectors/text.json", () => {
  it.each(text.characterCount)("$name", ({ text: written, expected }) => {
    expect(characterCount(written)).toBe(expected);
  });

  it.each(text.isEmoji)("isEmoji: $name", ({ text: written, expected }) => {
    expect(isEmoji(written)).toBe(expected);
  });

  it.each(text.fitsText)(
    "fitsText: $name",
    ({ text: written, limit, expected }) => {
      expect(fitsText(written, limit)).toBe(expected);
    }
  );
});

// The vectors name fields as DayField does, without DAY_FIELD_.
const FIELDS: Record<string, DayField | undefined> = {
  END: DayField.END,
  NOTE: DayField.NOTE,
  PATTERN: DayField.PATTERN,
  PEOPLE: DayField.PEOPLE,
  START: DayField.START,
};
const fieldOf = (name: string): DayField =>
  FIELDS[name] ?? DayField.UNSPECIFIED;

// Whether a call's mark is one the server keeps.
const takesMark = (mark: GroupMark): boolean => {
  try {
    requireMark(mark);
    return true;
  } catch {
    return false;
  }
};

// Ids separated by single spaces, "" for none, as fits.json writes lists.
const idsOf = (spaced: string) => (spaced === "" ? [] : spaced.split(" "));

// What the server takes of each value the apps edit, which the apps check
// before they save one.
describe("spec/vectors/fits.json", () => {
  it.each(fits.dayField)("dayField: $name", ({ field, value, expected }) => {
    expect(fitsField(fieldOf(field.toUpperCase()), value ?? undefined)).toBe(
      expected
    );
  });

  it.each(fits.coworkerName)(
    "coworkerName: $name",
    ({ text: written, expected }) => {
      expect(fitsCoworkerName(written)).toBe(expected);
    }
  );

  it.each(fits.personName)(
    "personName: $name",
    ({ text: written, expected }) => {
      expect(fitsPersonName(written)).toBe(expected);
    }
  );

  it.each(fits.groupName)("groupName: $name", ({ text: written, expected }) => {
    expect(fitsGroupName(written)).toBe(expected);
  });

  it.each(fits.calendarName)(
    "calendarName: $name",
    ({ text: written, expected }) => {
      expect(fitsCalendarName(written)).toBe(expected);
    }
  );

  it.each(fits.calendarOrder)("calendarOrder: $name", ({ ids, expected }) => {
    expect(fitsCalendarOrder(ids)).toBe(expected);
  });

  it.each(fits.groupMark)("groupMark: $name", ({ mark, expected }) => {
    expect(takesMark(create(GroupMarkSchema, mark))).toBe(expected);
  });

  it.each(fits.patternOrder)("patternOrder: $name", ({ ids, expected }) => {
    expect(fitsPatternOrder(idsOf(ids))).toBe(expected);
  });

  it.each(fits.rotation)("rotation: $name", ({ sequence, expected }) => {
    expect(fitsRotation(idsOf(sequence))).toBe(expected);
  });

  it.each(fits.repeatOrders)("repeatOrders: $name", ({ orders, expected }) => {
    expect(
      fitsRepeatOrders(
        orders.map((sequence) => ({ sequence: idsOf(sequence) }))
      )
    ).toBe(expected);
  });
});

describe("spec/vectors/order-clears.json", () => {
  it.each(orderClears.givesWay)(
    "gives way: $name",
    ({ date, expected, field, floor, set }) => {
      expect(givesWay(date, fieldOf(field), set, floor)).toBe(expected);
    }
  );

  it.each(orderClears.heldBackBy)(
    "held back: $name",
    ({ date, expected, field, floors, set }) => {
      expect(heldBackBy(floors, date, fieldOf(field), set)?.from ?? null).toBe(
        expected
      );
    }
  );
});

describe("spec/vectors/chat-photos.json", () => {
  // A seen line's kind as a line laid in the database holds it.
  const seenPhotos: Record<string, number | "unsent"> = {
    photos: 1,
    unsent: "unsent",
    words: 0,
  };

  // The group's own answer, from its database: the line alone in its chat,
  // counted among the reader's photos or not.
  it.each(chatPhotos.seen)("seen: $name", async ({ line, expected }) => {
    const threadId = line.ownChat ? "group" : directThread("reader", "writer");
    const { total } = await photosAmong({
      after: false,
      blocked: line.writerBlocked ? ["writer"] : [],
      lines: [
        {
          authorId: "writer",
          hiddenFrom: line.hidden ? "reader" : undefined,
          photos: seenPhotos[line.kind] ?? 0,
          seq: 1,
          threadId,
        },
      ],
      seq: 0,
      threadId,
      userId: "reader",
    });
    expect(total).toBe(expected ? 1 : 0);
  });

  // The chat's lines from the first, each holding the photos its seq
  // names, words where none is.
  it.each(chatPhotos.page)(
    "page: $name",
    async ({ photos, seq, after, size, expected }) => {
      const seqs = photos.map((name) => Number(name.slice(0, -1)));
      const last = Math.max(seq, ...seqs);
      const lines = Array.from({ length: last }, (_, index) => ({
        authorId: "writer",
        photos: seqs.filter((each) => each === index + 1).length,
        seq: index + 1,
      }));
      await expect(
        photosAmong({ after, lines, seq, size, userId: "reader" })
      ).resolves.toStrictEqual(expected);
    }
  );
});

describe("spec/vectors/shift-changes.json", () => {
  it.each(shiftChanges.said)("$name", (said) => {
    const { args, days } = said;
    const change = create(ChatShiftChangeSchema, {
      calendarName: "calendar" in said ? said.calendar : "",
      days: days.map((day) => ({
        after: "after" in day ? { name: day.after } : undefined,
        before: "before" in day ? { name: day.before } : undefined,
        date: day.date,
      })),
    });
    expect(shiftsArguments(change)).toStrictEqual(args);
  });
});

describe("spec/vectors/unread.json", () => {
  type Chat = {
    muted: boolean;
    read: string[];
    unread: string[];
    shifts?: number;
  };

  // A chat's unread lines, their mentions of `me` and its members' shifts
  // changed, as its group counts them from its database.
  const countedIn = async ({ read, unread: words, shifts = 0 }: Chat) =>
    await runInDurableObject(
      env.GROUPS.getByName(crypto.randomUUID()),
      (_, state) => {
        const db = drizzle(state.storage);
        const contents: LineContent[] = [
          ...[...read, ...words].map((said): LineContent => ({
            edited: false,
            kind: "words",
            preview: null,
            text: said,
          })),
          ...Array.from({ length: shifts }, (): LineContent => ({
            days: [{ after: "off", before: "day", date: "2026-10-03" }],
            kind: "shifts",
          })),
        ];
        const lines = contents.slice(read.length);
        for (const [index, content] of contents.entries()) {
          db.insert(chatLines)
            .values({
              authorId: "yuki",
              content,
              createdCursor: index + 1,
              cursor: index + 1,
              opId: `op-${index}`,
              sentAt: new Date(index),
              seq: index + 1,
              threadId: "group",
            })
            .run();
        }
        db.insert(readMarks)
          .values({
            cursor: read.length + lines.length + 1,
            lastReadSeq: read.length,
            threadId: "group",
            userId: "me",
          })
          .run();
        return unreadCount(db, "me", "group");
      }
    );

  it.each(unread.notifying)(
    "$name",
    async ({ expected, groups, mentionsWhenMuted, shiftsWhenMuted }) => {
      const counts = await Promise.all(
        groups
          .flatMap((group) => group.chats)
          .map(async (one) =>
            notifyingCount(await countedIn(one), one.muted, {
              mentions: mentionsWhenMuted,
              shifts: shiftsWhenMuted,
            })
          )
      );
      expect(counts.reduce((sum, count) => sum + count, 0)).toBe(expected);
    }
  );
});

describe("spec/vectors/calendars.json", () => {
  it.each(calendarCases.shown)("shown: $name", ({ kept, order, expected }) => {
    expect(calendarsInOrder(new Set(kept), order)).toStrictEqual(expected);
  });

  const blanksNamed = new Map([
    ["unentered", Calendar_Blanks.UNSPECIFIED],
    ["off", Calendar_Blanks.OFF],
    ["none", Calendar_Blanks.NONE],
  ]);

  const blanksOf = (name: string): Calendar_Blanks => {
    const named = blanksNamed.get(name);
    if (named === undefined) {
      throw new Error(`no blanks ${name}`);
    }
    return named;
  };

  it.each(calendarCases.notify)(
    "notify: $name",
    ({ blanks, set, expected }) => {
      expect(tellsGroup(blanksOf(blanks), set ?? undefined)).toBe(expected);
    }
  );

  it.each(calendarCases.memberRows)(
    "memberRows: $name",
    ({ shown, expected }) => {
      const calendars = shown.map(({ blanks, id }) => ({
        blanks: blanksOf(blanks),
        id,
      }));
      expect(memberRows(calendars)).toStrictEqual(expected);
    }
  );

  it.each(calendarCases.mayEdit)(
    "mayEdit: $name",
    ({ editors, member, expected }) => {
      const set =
        editors === null
          ? undefined
          : create(CalendarEditorsSchema, {
              everyone: editors.everyone,
              people: editors.people.map(({ joinedAtMs, userId }) => ({
                joinedAtMs: BigInt(joinedAtMs),
                userId,
              })),
            });
      expect(mayEdit(set, member)).toBe(expected);
    }
  );
});

describe("spec/vectors/group-end.json", () => {
  it.each(groupEnd.noticeAt)(
    "noticeAt: set at $setAt, $noticeHours hours before $endsAt",
    ({ endsAt, setAt, noticeHours, expected }) => {
      expect(endNoticeAt(endsAt, setAt, noticeHours)).toBe(expected);
    }
  );
});
