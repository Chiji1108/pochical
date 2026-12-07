import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { expect } from "vitest";

import type { LineContent } from "../src/chat-content";
import { photosPage } from "../src/group-chat";
import {
  chatLines,
  logHead,
  memberBlocks,
  members,
} from "../src/group-do-schema";

export const ORIGIN = "https://server.test";

/** How many tests have ended, so a wait does not outlive its own. */
let testsEnded = 0;

/** Ends the waits of the test that ran (setup.ts, after each test). */
export const endWaits = (): void => {
  testsEnded += 1;
};

/** Whether a value read back from JSON is an object, for its fields. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * Waits until `done`, for as long as the test runs: what a mocked
 * service took, what was logged, or what was stored. What a step sets off
 * goes through Durable Objects, whose calls go through the pool's main
 * process, which a busy runner can stall past expect.poll's and
 * vi.waitFor's second (#1031), so no wait has a deadline of its own.
 */
export const until = async (
  done: () => boolean | Promise<boolean>
): Promise<void> => {
  const test = testsEnded;
  const look = async (): Promise<void> => {
    if (testsEnded !== test) {
      throw new Error("Its test ended before it was done");
    }
    if (await done()) {
      return;
    }
    await scheduler.wait(10);
    await look();
  };
  await look();
};

/**
 * Waits until `taken` holds `count` items, what a mocked service took or
 * what was logged, then expects no more.
 */
export const arrived = async (
  taken: readonly unknown[],
  count: number
): Promise<void> => {
  await until(() => taken.length >= count);
  expect(taken).toHaveLength(count);
};

/** Signs in anonymously and returns the session token the bearer plugin hands back. */
export const signInAnonymously = async (): Promise<string> => {
  const response = await exports.default.fetch(
    `${ORIGIN}/api/auth/sign-in/anonymous`,
    // As the apps send it: better-auth wants a JSON body.
    {
      body: "{}",
      headers: { "Content-Type": "application/json" },
      method: "POST",
    }
  );
  expect(response.status).toBe(200);
  const token = response.headers.get("set-auth-token");
  if (token === null) {
    throw new Error("Sign-in gave no set-auth-token header");
  }
  return token;
};

/** The user id a session token belongs to, from UserService.GetMe. */
export const userIdOf = async (token: string): Promise<string> => {
  const response = await exports.default.fetch(
    `${ORIGIN}/pochical.v1.UserService/GetMe`,
    {
      body: "{}",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
    }
  );
  const { userId } = (await response.json()) as { userId: string };
  return userId;
};

/**
 * A signed-in member of the group, as their session token: its maker when
 * the group is new, else someone added to it.
 */
export const memberOf = async (groupId: string): Promise<string> => {
  const token = await signInAnonymously();
  const userId = await userIdOf(token);
  const member = { ownName: null, userId, usualName: "テスト", usualPhoto: "" };
  const group = env.GROUPS.getByName(groupId);
  await env.USERS.getByName(userId).noteGroup(groupId);
  const made = await group.create(
    {
      mark: { color: 0, emoji: "🍉", icon: "", letter: "", photoId: "" },
      name: "テスト",
    },
    member
  );
  if (!made) {
    await group.addMember(member);
  }
  return token;
};

/**
 * The group with `count` more members, written in one call, each at its
 * own cursor. They have no accounts, so no one's own DO is told, and a
 * test filling a group makes no round trips for each, as addMember does.
 */
export const fillGroup = async (
  groupId: string,
  count: number
): Promise<void> => {
  await runInDurableObject(env.GROUPS.getByName(groupId), (_, state) => {
    const db = drizzle(state.storage);
    state.storage.transactionSync(() => {
      const head = db.select().from(logHead).get()?.cursor ?? 0;
      for (let index = 0; index < count; index += 1) {
        db.insert(members)
          .values({
            cursor: head + index + 1,
            displayName: `メンバー${index}`,
            joinedAt: new Date(),
            userId: `filler-${index}`,
            usualName: `メンバー${index}`,
          })
          .run();
      }
      db.insert(logHead)
        .values({ cursor: head + count, id: 1 })
        .onConflictDoUpdate({
          set: { cursor: head + count },
          target: logHead.id,
        })
        .run();
    });
  });
};

/**
 * Has the group's telling of `userId`'s own DO of their membership go
 * through `takeMembership` instead, failing as an unreachable DO would
 * unless given another, until the function it gives back is called.
 */
export const failTelling = async (
  groupId: string,
  userId: string,
  takeMembership: (...news: unknown[]) => Promise<void> = () => {
    throw new Error("unreachable");
  },
  // The calls of their DO that still go through, none unless given.
  reached: Record<string, unknown> = {}
): Promise<() => Promise<void>> => {
  const group = env.GROUPS.getByName(groupId);
  const users = {
    getByName: (name: string) =>
      name === userId
        ? { ...reached, takeMembership }
        : env.USERS.getByName(name),
  };
  await runInDurableObject(group, (instance) => {
    Reflect.set(
      instance,
      "env",
      new Proxy(env, {
        get: (target, key): unknown =>
          key === "USERS" ? users : Reflect.get(target, key),
      })
    );
  });
  return async () => {
    await runInDurableObject(group, (instance) => {
      Reflect.set(instance, "env", env);
    });
  };
};

/** Opens a socket at the path, expecting it to be accepted. */
export const openSocket = async (
  path: string,
  token: string
): Promise<WebSocket> => {
  const response = await exports.default.fetch(`${ORIGIN}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Upgrade: "websocket" },
  });
  expect(response.status).toBe(101);
  const socket = response.webSocket;
  if (!socket) {
    throw new Error("Upgrade response had no WebSocket");
  }
  socket.accept();
  return socket;
};

/** A Connect JSON call, as the apps make one, with the session token. */
export const call = async (
  method: string,
  body: Record<string, unknown>,
  token?: string
): Promise<Response> =>
  await exports.default.fetch(`${ORIGIN}/pochical.v1.${method}`, {
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
    method: "POST",
  });

// The limiters (wrangler.jsonc's `ratelimits`) count in windows of `period`
// seconds, and miniflare lines its windows up with the clock: a run of
// requests that crosses into the next minute is counted in two windows and
// may never reach the limit.
const LIMIT_PERIOD_MS = 60_000;
const LIMIT_ROUNDS = 3;

/**
 * Runs `run` until one round of it falls inside a single limiter window, and
 * returns that round's result. A round that crossed a window's end counts for
 * nothing, so the next round starts over; `run` is given the round's number
 * to make fresh keys from, untouched by the rounds before.
 */
export const inOneLimitWindow = async <T>(
  run: (round: number) => Promise<T>
): Promise<T> => {
  for (let round = 0; round < LIMIT_ROUNDS; round += 1) {
    // Before the first request is sent and after the last answer arrives,
    // so every count the limiter made falls between the two.
    const window = Math.floor(Date.now() / LIMIT_PERIOD_MS);
    // oxlint-disable-next-line no-await-in-loop -- a round at a time
    const result = await run(round);
    if (Math.floor(Date.now() / LIMIT_PERIOD_MS) === window) {
      return result;
    }
  }
  throw new Error(`No round of ${LIMIT_ROUNDS} fell inside one limit window`);
};

/**
 * A line of a chat laid straight into a group's database, by what makes
 * its photos seen or not: how many it holds, none for words, or "unsent"
 * once taken back.
 */
export type PhotoLine = {
  authorId: string;
  hiddenFrom?: string;
  photos: number | "unsent";
  seq: number;
  threadId?: string;
};

/**
 * A line's photo as spec/vectors/chat-photos.json names it: its line's
 * seq, and a letter for its place in the line.
 */
export const photoName = (seq: number, at: number): string =>
  `${seq}${String.fromCodePoint(("a".codePointAt(0) ?? 0) + at)}`;

/** A PhotoLine as its row keeps what it is. */
const contentOf = ({ photos, seq }: PhotoLine): LineContent => {
  if (photos === "unsent") {
    return { kind: "unsent" };
  }
  return photos === 0
    ? { edited: false, kind: "words", preview: null, text: "words" }
    : {
        kind: "photos",
        photos: Array.from({ length: photos }, (_, at) => ({
          height: 1,
          id: photoName(seq, at),
          width: 1,
        })),
      };
};

/**
 * What a ChatPhotosRequest answers `userId` (photosPage), the page's
 * photos as photoName names them, in a new group whose chats hold `lines`
 * and where `userId` has blocked `blocked`.
 */
export const photosAmong = async ({
  after,
  blocked = [],
  lines,
  seq,
  size,
  threadId = "group",
  userId,
}: {
  after: boolean;
  blocked?: string[];
  lines: PhotoLine[];
  seq: number;
  size?: number;
  threadId?: string;
  userId: string;
}): Promise<{ offset: number; photos: string[]; total: number }> =>
  await runInDurableObject(
    env.GROUPS.getByName(crypto.randomUUID()),
    (_, state) => {
      const db = drizzle(state.storage);
      for (const [index, line] of lines.entries()) {
        db.insert(chatLines)
          .values({
            authorId: line.authorId,
            content: contentOf(line),
            createdCursor: index + 1,
            cursor: index + 1,
            hiddenFrom: line.hiddenFrom ?? null,
            opId: `op-${index}`,
            sentAt: new Date(line.seq),
            seq: line.seq,
            threadId: line.threadId ?? "group",
          })
          .run();
      }
      for (const blockedId of blocked) {
        db.insert(memberBlocks).values({ blockedId, userId }).run();
      }
      const page = photosPage(db, userId, threadId, BigInt(seq), after, size);
      return {
        offset: page.offset,
        photos: page.photos.map((entry) => entry.photo?.id ?? ""),
        total: page.total,
      };
    }
  );
