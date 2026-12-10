// Pochical's people's Slack channel (spec/admin.md): each user's support
// chat is a thread there, where a reply goes to the user as ポチカル, and
// new reports are posted with the way to the admin site. Without the
// secrets nothing is posted and no reply is taken; Slack failing never
// fails what the user did.
import { and, eq, isNull, notExists, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as z from "zod";

import { erasingSlackThreads, supportChats } from "./db/schema";
import { errorFields } from "./log";
import { photoKey } from "./photos";
import { jsonOf, listOf, maybe } from "./schema";
import { slackNameOf } from "./slack-emoji";
import { photoWords, STICKER_WORDS, supportPlace } from "./support-lines";
import type { SupportLine } from "./support-lines";

/**
 * A Slack secret, or "" where this server has none: Env says they are
 * there, as production has them, but a local server may not.
 */
export const slackSecret = (value: string | undefined): string => value ?? "";

/** Pochical's people's admin site (apps/admin). */
export const ADMIN_SITE = "https://admin.pochical.app";

/** How long a signed request from Slack stays good, against replays. */
const SIGNATURE_AGE_S = 300;

/** A string field of Slack's, if it is one. */
export const maybeString = maybe(z.string());

/** Words as Slack shows them as written: no mention, link or markup. */
export const toSlackText = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const SLACK_LINK = /<(?<target>[^<>|]*)(?:\|(?<label>[^<>]*))?>/gu;

/** An emoji in a message's rich text blocks: its name, tone and character. */
const RichEmojiSchema = z.object({
  name: z.string(),
  skin_tone: maybe(z.number()),
  type: z.literal("emoji"),
  unicode: z.string(),
});

/** What a part of a message's rich text holds: other parts, if any. */
const RichPartsSchema = z.union([
  z.array(z.unknown()),
  z
    .object({ elements: z.array(z.unknown()) })
    .transform(({ elements }) => elements),
]);

/**
 * Each emoji in a message's rich text blocks, as its text writes it
 * (`:+1::skin-tone-2:`) and as the character it stands for. A workspace's
 * own emoji have no character, and stay as written.
 */
const emojiIn = (blocks: unknown, found = new Map<string, string>()) => {
  const emoji = RichEmojiSchema.safeParse(blocks).data;
  if (emoji !== undefined) {
    const { name, skin_tone: tone, unicode } = emoji;
    const skin = tone === undefined ? "" : `:skin-tone-${tone}:`;
    const points = unicode
      .split("-")
      .map((point) => Number.parseInt(point, 16));
    if (
      points.every(
        (point) => Number.isInteger(point) && point >= 0 && point <= 0x10_ff_ff
      )
    ) {
      found.set(`:${name}:${skin}`, String.fromCodePoint(...points));
    }
  }
  for (const part of RichPartsSchema.safeParse(blocks).data ?? []) {
    emojiIn(part, found);
  }
  return found;
};

/** `text` with each emoji's name as its character. */
const withEmoji = (text: string, blocks: unknown): string => {
  let words = text;
  // The names with a skin tone first, as each starts with the name alone.
  const names = [...emojiIn(blocks)].toSorted(
    ([a], [b]) => b.length - a.length
  );
  for (const [name, emoji] of names) {
    words = words.replaceAll(name, emoji);
  }
  return words;
};

/**
 * A Slack message's words as the user reads them in the app: its links,
 * mentions and escapes as plain words, and its emoji, which Slack's text
 * writes by name, as the characters its blocks give.
 */
export const fromSlackText = (text: string, blocks?: unknown): string =>
  withEmoji(text, blocks)
    .replaceAll(SLACK_LINK, (_, target: string, label?: string) => {
      if (target.startsWith("@") || target.startsWith("!")) {
        return label === undefined ? "" : `@${label}`;
      }
      if (target.startsWith("#")) {
        return `#${label ?? ""}`;
      }
      if (target.startsWith("mailto:")) {
        return label ?? target.slice("mailto:".length);
      }
      return target;
    })
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

/** Hex's bytes, or null for what is not hex. */
const bytesOfHex = (hex: string): Uint8Array<ArrayBuffer> | null => {
  try {
    return Uint8Array.fromHex(hex);
  } catch {
    return null;
  }
};

/**
 * Whether `body` came from Slack: signed with the app's signing secret
 * (v0, HMAC-SHA256 of the timestamp and the body), and lately.
 */
export const signedBySlack = async (
  secret: string,
  headers: Headers,
  body: string,
  nowMs: number
): Promise<boolean> => {
  const timestamp = headers.get("X-Slack-Request-Timestamp") ?? "";
  const signature = bytesOfHex(
    (headers.get("X-Slack-Signature") ?? "").replace(/^v0=/u, "")
  );
  const sentS = Number(timestamp);
  if (
    secret === "" ||
    signature === null ||
    !Number.isInteger(sentS) ||
    Math.abs(nowMs / 1000 - sentS) > SIGNATURE_AGE_S
  ) {
    return false;
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["verify"]
  );
  return await crypto.subtle.verify(
    "HMAC",
    key,
    signature,
    encoder.encode(`v0:${timestamp}:${body}`)
  );
};

/** Whether this server posts to Slack: not on a computer without it. */
export const slackSetUp = (env: Env): boolean =>
  slackSecret(env.SLACK_BOT_TOKEN) !== "" &&
  slackSecret(env.SLACK_CHANNEL_ID) !== "";

/**
 * Why Slack did not take a call: Slack's own word for it (not_in_channel,
 * invalid_auth, ...; `http_{status}` or `network` when it gave none), and
 * whether it passes by itself (Slack busy, down or out of reach, with how
 * long it asked to be left alone, if it said) or lasts until someone puts
 * the app's setup right.
 */
export type SlackRefusal =
  | { kind: "passing"; why: string; afterMs: number | null }
  | { kind: "lasting"; why: string };

/** Slack's errors that are its own side failing for a while. */
const PASSING_ERRORS = new Set([
  "fatal_error",
  "internal_error",
  "ratelimited",
  "request_timeout",
  "service_unavailable",
]);

/**
 * A refusal from Slack's answer: its HTTP status, its Retry-After header
 * and the error its body names. Any other error Slack names lasts: a scope
 * or a channel missing, a token revoked, an argument it refuses.
 */
export const slackRefusal = (
  status: number,
  retryAfter: string | null,
  error: string | undefined
): SlackRefusal => {
  const why = error ?? `http_${status}`;
  if (status === 429 || status >= 500 || PASSING_ERRORS.has(why)) {
    const seconds = retryAfter === null ? Number.NaN : Number(retryAfter);
    return {
      afterMs: Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null,
      kind: "passing",
      why,
    };
  }
  return { kind: "lasting", why };
};

/** A refusal that passes by itself, Slack saying nothing of when. */
const passing = (why: string): SlackRefusal => ({
  afterMs: null,
  kind: "passing",
  why,
});

/** What Slack did not take, and why, for the relay to try again. */
export class SlackRefusedError extends Error {
  readonly refusal: SlackRefusal;

  constructor(what: string, refusal: SlackRefusal) {
    super(`Slack did not take ${what}: ${refusal.why}`);
    this.name = "SlackRefusedError";
    this.refusal = refusal;
  }
}

/** Slack's answer to a call it took, with all it gave back. */
const SlackTakenSchema = z.looseObject({ ok: z.literal(true) });

/** Slack's answer to a call it did not take, naming why if it does. */
const SlackErrorSchema = z.object({ error: maybeString }).catch({});

/** Slack's answer to a call: what it gave back, or why it refused. */
type SlackAnswer =
  | { taken: Record<string, unknown> }
  | { refused: SlackRefusal };

/**
 * One of Slack's Web API methods as the app, and Slack's answer: its
 * arguments as JSON, or in the URL for a method that only reads, as
 * Slack's conversations methods take them.
 */
const askSlack = async (
  env: Env,
  method: string,
  args: Record<string, unknown>,
  reads = false
): Promise<SlackAnswer> => {
  const token = slackSecret(env.SLACK_BOT_TOKEN);
  const all = { channel: slackSecret(env.SLACK_CHANNEL_ID), ...args };
  const url = new URL(`https://slack.com/api/${method}`);
  const headers = { Authorization: `Bearer ${token}` };
  let response: Response;
  try {
    if (reads) {
      for (const [name, value] of Object.entries(all)) {
        url.searchParams.set(
          name,
          typeof value === "string" ? value : JSON.stringify(value)
        );
      }
      response = await fetch(url, { headers });
    } else {
      response = await fetch(url, {
        body: JSON.stringify(all),
        headers: {
          ...headers,
          "Content-Type": "application/json; charset=utf-8",
        },
        method: "POST",
      });
    }
  } catch (error) {
    console.error({
      error: errorFields(error),
      message: "Slack call failed",
      method,
    });
    return { refused: passing("network") };
  }
  const result: unknown = await response.json().catch(() => null);
  const taken = SlackTakenSchema.safeParse(result);
  if (taken.success) {
    return { taken: taken.data };
  }
  const refused = slackRefusal(
    response.status,
    response.headers.get("Retry-After"),
    SlackErrorSchema.parse(result).error
  );
  console.error({
    message: "Slack refused a call",
    method,
    status: response.status,
    why: refused.why,
  });
  return { refused };
};

/** One of Slack's Web API methods as the app; null when it did not take. */
export const slackCall = async (
  env: Env,
  method: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown> | null> => {
  if (!slackSetUp(env)) {
    return null;
  }
  const answer = await askSlack(env, method, args);
  return "taken" in answer ? answer.taken : null;
};

/**
 * One of Slack's Web API methods the relay needs taken (`reads` as
 * askSlack has it): what Slack gave back, or SlackRefusedError thrown,
 * saying why, for the relay to try again.
 */
const slackTake = async (
  env: Env,
  method: string,
  args: Record<string, unknown>,
  what: string,
  reads = false
): Promise<Record<string, unknown>> => {
  const answer = await askSlack(env, method, args, reads);
  if ("refused" in answer) {
    throw new SlackRefusedError(what, answer.refused);
  }
  return answer.taken;
};

export const threadOf = async (
  env: Env,
  userId: string
): Promise<string | null> => {
  const [chat] = await drizzle(env.DB)
    .select({ thread: supportChats.slackThreadTs })
    .from(supportChats)
    .where(eq(supportChats.userId, userId));
  return chat?.thread ?? null;
};

/** The first words of a line, as a reply to it shows them. */
const QUOTE_LENGTH = 80;

/**
 * A chat's thread's first message: the user's first line, with the app
 * and device, the way to the admin site and how to answer.
 */
const threadHead = (line: SupportLine, words: string): string => {
  const page = `${ADMIN_SITE}/support/${encodeURIComponent(line.userId)}`;
  const from = line.device === null ? "" : `（${toSlackText(line.device)}）`;
  return `サポートに新しいメッセージ${from}\n${words}\n<${page}|管理サイトで開く>・このスレッドに書くと、ポチカルとして返信します`;
};

/**
 * The metadata each message the relay posts carries (Slack's message
 * metadata, read back with include_all_metadata): the line it is, by
 * which a retry finds it.
 */
const LINE_EVENT = "pochical_support_line";

const lineMetadata = (line: SupportLine) => ({
  event_payload: { seq: line.seq, user_id: line.userId },
  event_type: LINE_EVENT,
});

/**
 * A message in Slack, as much of it as is read: by whom, its metadata,
 * reactions and files.
 */
const SlackMessageSchema = z.object({
  bot_id: maybeString,
  files: listOf(
    z.object({ id: maybeString, name: maybeString, user: maybeString })
  ).catch([]),
  metadata: maybe(
    z.object({ event_payload: z.unknown().optional(), event_type: maybeString })
  ),
  reactions: listOf(
    z.object({ name: maybeString, users: z.array(z.unknown()).catch([]) })
  ).catch([]),
  ts: maybeString,
  user: maybeString,
});

type SlackMessage = z.infer<typeof SlackMessageSchema>;

/** The payload of a line's metadata. */
const LinePayloadSchema = z.object({
  // Slack may give a number in the payload back as a string.
  seq: z.coerce.number(),
  user_id: maybeString,
});

/** Whether a message in Slack is the one the relay posted for `line`. */
const isMessageOf =
  (line: SupportLine) =>
  ({ metadata }: SlackMessage): boolean => {
    if (metadata?.event_type !== LINE_EVENT) {
      return false;
    }
    const payload = LinePayloadSchema.safeParse(metadata.event_payload).data;
    return payload?.seq === line.seq && payload.user_id === line.userId;
  };

/**
 * The files a line's photos are uploaded as, the line and each photo's
 * place in it in their names, by which a retry finds its message: a
 * file's message carries no metadata.
 */
const photoName = (line: SupportLine, at: number): string =>
  `photo-${line.seq}-${at + 1}`;

// The extensions of a sticker's types.
const STICKER_FILES: Partial<Record<string, string>> = {
  "image/gif": "gif",
  "image/webp": "webp",
};

/**
 * A photo's file as Slack is given it: its name with the extension of its
 * type, and what it is (a sticker is a WebP or a GIF, spec/chat.md
 * Stickers).
 */
const photoFile = (
  name: string,
  type: string | undefined
): { filename: string; title: string } => {
  const sticker = STICKER_FILES[type ?? ""];
  return sticker === undefined
    ? { filename: `${name}.jpg`, title: "写真" }
    : { filename: `${name}.${sticker}`, title: STICKER_WORDS };
};

const hasPhotoOf =
  (line: SupportLine) =>
  (message: SlackMessage): boolean => {
    const names = new Set(line.photos.map((_, at) => photoName(line, at)));
    return (
      // Posted by an app, so not a file of the same name a person shared.
      message.bot_id !== undefined &&
      message.files.some((file) =>
        names.has(String(file.name).replace(/\.[a-z]+$/u, ""))
      )
    );
  };

/** How much earlier than this server's clock Slack's may say a post was. */
const CLOCK_SKEW_S = 60;

/** The most messages one look asks Slack for, as its references advise. */
const LOOK_PAGE = 200;

/** A page of messages a conversations.* method gives, and the next's cursor. */
const MessagePageSchema = z.object({
  messages: listOf(SlackMessageSchema).catch([]),
  response_metadata: maybe(z.object({ next_cursor: maybeString })),
});

/**
 * The messages a conversations.* method gives for `args`, with their
 * metadata, page after page.
 * @yields {SlackMessage[]} Each page's messages.
 * @throws {SlackRefusedError} When Slack refuses a page.
 */
const messagePages = async function* messagePages(
  env: Env,
  method: string,
  args: Record<string, unknown>
): AsyncGenerator<SlackMessage[]> {
  let cursor = "";
  do {
    // oxlint-disable-next-line no-await-in-loop -- page after page
    const taken = await slackTake(
      env,
      method,
      {
        include_all_metadata: true,
        limit: LOOK_PAGE,
        ...args,
        ...(cursor === "" ? {} : { cursor }),
      },
      "a look for messages",
      true
    );
    const page = MessagePageSchema.parse(taken);
    yield page.messages;
    cursor = page.response_metadata?.next_cursor ?? "";
  } while (cursor !== "");
};

/**
 * The message `matches` finds in the channel (conversations.history) or in
 * `thread` (conversations.replies), posted since `since` or a little
 * before, and by `until` or a little after when given; undefined when
 * there is none. For a retry after Slack's answer to a post was lost,
 * which may have been taken all the same: reading needs channels:history
 * or groups:history, which the message event the app takes replies by
 * needs too.
 */
const findPosted = async (
  env: Env,
  since: Date,
  thread: string | null,
  matches: (message: SlackMessage) => boolean,
  until?: Date
): Promise<string | undefined> => {
  const pages = messagePages(
    env,
    thread === null ? "conversations.history" : "conversations.replies",
    {
      oldest: (since.getTime() / 1000 - CLOCK_SKEW_S).toFixed(6),
      ...(until === undefined
        ? {}
        : { latest: (until.getTime() / 1000 + CLOCK_SKEW_S).toFixed(6) }),
      ...(thread === null ? {} : { ts: thread }),
    }
  );
  for await (const messages of pages) {
    const ts = messages.find(matches)?.ts;
    if (ts !== undefined) {
      return ts;
    }
  }
  return undefined;
};

/** A post Slack took: its message, and its warnings of it. */
const PostedSchema = z.object({
  response_metadata: maybe(z.object({ warnings: maybe(z.array(z.unknown())) })),
  ts: maybeString,
});

/**
 * Slack's warnings on a post logged: it takes a post whose metadata it
 * finds wrong without the metadata, by which the post is found again.
 */
const warnOfPost = (posted: Record<string, unknown>, what: string): void => {
  const { warnings = [] } = PostedSchema.parse(posted).response_metadata ?? {};
  if (warnings.length > 0) {
    console.warn({ message: "Slack warned of a post", warnings, what });
  }
};

/**
 * A line's message posted by the relay, with its metadata, and its ts;
 * SlackRefusedError thrown when Slack did not take it, or took it without
 * saying which message it is. Slack ignores metadata it finds wrong, with
 * a warning, so its warnings are logged.
 */
const postForRelay = async (
  env: Env,
  line: SupportLine,
  args: Record<string, unknown>,
  what: string
): Promise<string> => {
  const posted = await slackTake(
    env,
    "chat.postMessage",
    { ...args, metadata: lineMetadata(line) },
    what
  );
  warnOfPost(posted, "a relay post");
  const { ts } = PostedSchema.parse(posted);
  if (ts === undefined) {
    throw new SlackRefusedError(what, passing("no_ts"));
  }
  return ts;
};

/**
 * A line's message, in `thread` or (null) in the channel: posted, or,
 * when a post of it since `unsureSince` may have been taken with Slack's
 * answer lost, found first and posted only when it is not there.
 */
const postOnce = async (
  env: Env,
  line: SupportLine,
  unsureSince: Date | null,
  thread: string | null,
  text: string,
  what: string
): Promise<string> => {
  const found =
    unsureSince === null
      ? undefined
      : await findPosted(env, unsureSince, thread, isMessageOf(line));
  return (
    found ??
    (await postForRelay(
      env,
      line,
      thread === null ? { text } : { text, thread_ts: thread },
      what
    ))
  );
};

/** The message that starts a user's chat's thread, kept as its thread. */
const keepThread = async (
  env: Env,
  userId: string,
  ts: string
): Promise<void> => {
  const db = drizzle(env.DB);
  // Two first lines at once keep the thread the first kept. A chat erased
  // as its account went while the thread was being posted has no row to
  // keep it on, so the thread is noted to be erased instead.
  await db.batch([
    db
      .update(supportChats)
      .set({ slackThreadTs: ts })
      .where(
        and(eq(supportChats.userId, userId), isNull(supportChats.slackThreadTs))
      ),
    db
      .insert(erasingSlackThreads)
      .select(
        db
          .select({
            notedAt: sql<number>`${Date.now()}`.as("noted_at"),
            threadTs: sql<string>`${ts}`.as("thread_ts"),
          })
          .from(sql`(select 1)`)
          .where(
            notExists(
              db
                .select({ userId: supportChats.userId })
                .from(supportChats)
                .where(eq(supportChats.userId, userId))
            )
          )
      )
      .onConflictDoNothing(),
  ]);
};

/** A chat's thread, started by the user's first line. */
const startThread = async (
  env: Env,
  line: SupportLine,
  words: string,
  unsureSince: Date | null
): Promise<string> => {
  const ts = await postOnce(
    env,
    line,
    unsureSince,
    null,
    threadHead(line, words),
    "a thread"
  );
  await keepThread(env, line.userId, ts);
  return ts;
};

/** How often, and how far apart, a shared file's message is looked for. */
const SHARE_TRIES = 3;
const SHARE_WAIT_MS = 1000;

/** Where a file is shared, by channel: each message it is in. */
const SharesSchema = maybe(
  z.record(z.string(), listOf(z.object({ ts: maybeString })).catch([]))
);

/** What files.info says of where a file is shared. */
const FileInfoSchema = z.object({
  file: maybe(
    z.object({
      shares: z
        .object({ private: SharesSchema, public: SharesSchema })
        .catch({}),
    })
  ),
});

/** The message a file was shared in, in the channel, once Slack says. */
const sharedTs = (
  info: Record<string, unknown> | null,
  channel: string
): string | undefined => {
  const shares = FileInfoSchema.parse(info ?? {}).file?.shares ?? {};
  return [shares.private, shares.public]
    .map((kind) => kind?.[channel]?.at(0)?.ts)
    .find((ts) => ts !== undefined);
};

/** Where files.getUploadURLExternal says to upload a file, and its id. */
const UploadSlotSchema = z.object({
  file_id: maybeString,
  upload_url: maybeString,
});

/**
 * A photo's bytes uploaded to Slack (files.getUploadURLExternal) as
 * `filename`, not yet shared: its file's id.
 */
const uploadPhoto = async (
  env: Env,
  bytes: ArrayBuffer,
  { filename, title }: { filename: string; title: string }
): Promise<string> => {
  const slot = await slackTake(
    env,
    "files.getUploadURLExternal",
    { alt_txt: title, filename, length: bytes.byteLength },
    "a photo"
  );
  const { file_id: fileId, upload_url: url } = UploadSlotSchema.parse(slot);
  if (url === undefined || fileId === undefined) {
    throw new SlackRefusedError("a photo", passing("no_upload_url"));
  }
  const uploaded = await fetch(url, { body: bytes, method: "POST" }).catch(
    () => null
  );
  if (uploaded === null) {
    throw new SlackRefusedError("a photo", passing("network"));
  }
  if (!uploaded.ok) {
    throw new SlackRefusedError(
      "a photo",
      slackRefusal(
        uploaded.status,
        uploaded.headers.get("Retry-After"),
        undefined
      )
    );
  }
  return fileId;
};

/**
 * A user's photo line, its photos uploaded into their chat's thread as
 * one message (files:write), a reply's quote over it; the message they
 * were shared in (files:read), for its reactions and its taking back.
 * Null when there is no photo to upload, or Slack shared them without
 * saying where: they are not uploaded again. When an upload since
 * `unsureSince` may have been shared with Slack's answer lost, its
 * message is looked for in the thread first.
 */
const postPhotos = async (
  env: Env,
  line: SupportLine,
  thread: string,
  quote: string,
  unsureSince: Date | null
): Promise<string | null> => {
  const found =
    unsureSince === null
      ? undefined
      : await findPosted(env, unsureSince, thread, hasPhotoOf(line));
  if (found !== undefined) {
    return found;
  }
  const files: { id: string; title: string }[] = [];
  for (const [at, { id }] of line.photos.entries()) {
    // oxlint-disable-next-line no-await-in-loop -- the photos go in order
    const photo = await env.PHOTOS.get(photoKey(supportPlace(line.userId), id));
    if (photo !== null) {
      const file = photoFile(
        photoName(line, at),
        photo.httpMetadata?.contentType
      );
      files.push({
        // oxlint-disable-next-line no-await-in-loop -- the photos go in order
        id: await uploadPhoto(env, await photo.arrayBuffer(), file),
        title: file.title,
      });
    }
  }
  const fileIds = files.map(({ id }) => id);
  const [first] = fileIds;
  if (first === undefined) {
    return null;
  }
  await slackTake(
    env,
    "files.completeUploadExternal",
    {
      channel_id: env.SLACK_CHANNEL_ID,
      files,
      thread_ts: thread,
      ...(quote === "" ? {} : { initial_comment: quote.trim() }),
    },
    "a photo"
  );
  for (let tries = 0; tries < SHARE_TRIES; tries += 1) {
    // oxlint-disable-next-line no-await-in-loop -- Slack shares it in a moment
    const info = await slackCall(env, "files.info", { file: first });
    const ts = sharedTs(info, env.SLACK_CHANNEL_ID);
    if (ts !== undefined) {
      return ts;
    }
    // oxlint-disable-next-line no-await-in-loop -- waiting is the point
    await scheduler.wait(SHARE_WAIT_MS);
  }
  return null;
};

/**
 * A file Pochical's people shared in Slack, read with the app's token
 * (files:read); null past `most` bytes or when Slack does not give it.
 */
export const slackFile = async (
  env: Env,
  url: string,
  most: number
): Promise<{ bytes: ArrayBuffer; type: string } | null> => {
  const token = slackSecret(env.SLACK_BOT_TOKEN);
  if (token === "" || !url.startsWith("https://files.slack.com/")) {
    return null;
  }
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const type = response.headers.get("Content-Type") ?? "";
    if (!response.ok || !type.startsWith("image/")) {
      return null;
    }
    const bytes = await response.arrayBuffer();
    return bytes.byteLength > most ? null : { bytes, type };
  } catch {
    return null;
  }
};

/**
 * A user's new line: their first starts their chat's thread in the
 * channel, with the way to the admin site; each after it stays in the
 * thread, which Pochical's people follow. A reply
 * quotes what it is to. Its message, for its reactions and its taking
 * back, or null when there is none to keep (Slack not set up here, or a
 * photo line shared without its message); throws when Slack did not take it,
 * for the relay to try again. A try after one since `unsureSince` whose
 * answer was lost finds the line's message in Slack before posting it.
 */
export const tellStaffOfLine = async (
  env: Env,
  line: SupportLine,
  repliedTo: SupportLine | null,
  unsureSince: Date | null
): Promise<string | null> => {
  if (!slackSetUp(env)) {
    return null;
  }
  const quote =
    repliedTo === null
      ? ""
      : `> ${toSlackText(repliedTo.words.replaceAll("\n", " ").slice(0, QUOTE_LENGTH))}\n`;
  const words = `${quote}${toSlackText(line.words)}`;
  const thread = await threadOf(env, line.userId);
  if (line.photos.length > 0) {
    // Photos are shared in the thread, which a first line starts.
    const into = thread ?? (await startThread(env, line, words, unsureSince));
    return await postPhotos(env, line, into, quote, unsureSince);
  }
  if (thread === null) {
    return await startThread(env, line, words, unsureSince);
  }
  return await postOnce(env, line, unsureSince, thread, words, "a line");
};

/**
 * The message a try of a line's since `since` may have posted, Slack's
 * answer lost, now that the line is not to be posted (taken back
 * meanwhile, or past the user's limit): its photos', else its own, as a
 * post would have kept; one that started the chat's thread is kept as the
 * thread too. Null when Slack has none, or is not set up here.
 */
export const findStaffLine = async (
  env: Env,
  line: SupportLine,
  since: Date
): Promise<string | null> => {
  if (!slackSetUp(env)) {
    return null;
  }
  let thread = await threadOf(env, line.userId);
  if (thread === null) {
    const head = await findPosted(env, since, null, isMessageOf(line));
    if (head === undefined) {
      return null;
    }
    await keepThread(env, line.userId, head);
    thread = head;
  }
  return (
    (await findPosted(env, since, thread, hasPhotoOf(line))) ??
    (await findPosted(env, since, thread, isMessageOf(line))) ??
    null
  );
};

/**
 * An answer written on the admin site, in the chat's thread, as
 * tellStaffOfLine posts a line: null with no thread to post it in.
 */
export const tellStaffOfAnswer = async (
  env: Env,
  line: SupportLine,
  unsureSince: Date | null
): Promise<string | null> => {
  const thread = await threadOf(env, line.userId);
  if (!slackSetUp(env) || thread === null) {
    return null;
  }
  return await postOnce(
    env,
    line,
    unsureSince,
    thread,
    `管理サイトから返信しました：\n${toSlackText(line.words)}`,
    "an answer"
  );
};

/**
 * The user's reaction on a line, on its message in Slack (`slackTs`). One
 * Slack has no name for here is said in the thread instead, that notice's
 * message given back to be kept, and deleted (`notice`) as it comes off.
 */
export const tellStaffOfReaction = async (
  env: Env,
  line: SupportLine,
  slackTs: string,
  emoji: string,
  on: boolean,
  notice?: string
): Promise<string | undefined> => {
  // A notice said it, whether or not Slack has a name for it now.
  if (!on && notice !== undefined) {
    await slackCall(env, "chat.delete", { ts: notice });
    return undefined;
  }
  const name = slackNameOf(emoji);
  if (name !== undefined) {
    await slackCall(env, on ? "reactions.add" : "reactions.remove", {
      name,
      timestamp: slackTs,
    });
    return undefined;
  }
  if (!on) {
    return undefined;
  }
  const thread = await threadOf(env, line.userId);
  if (thread === null) {
    return undefined;
  }
  const posted = await slackCall(env, "chat.postMessage", {
    text: `ユーザーが ${emoji} を付けました：「${toSlackText(line.words.slice(0, QUOTE_LENGTH))}」`,
    thread_ts: thread,
  });
  return posted === null ? undefined : PostedSchema.parse(posted).ts;
};

/** A line the user took back, so said in its place in Slack (`slackTs`). */
export const tellStaffOfUnsend = async (
  env: Env,
  line: SupportLine,
  slackTs: string
): Promise<void> => {
  const taken = "（ユーザーが送信を取り消しました）";
  // The thread's first message keeps the way to the admin site.
  const first = slackTs === (await threadOf(env, line.userId));
  await slackCall(env, "chat.update", {
    text: first ? threadHead(line, taken) : taken,
    ts: slackTs,
  });
};

/** Each reason as the app's report sheet words it. */
const REASON_WORDS: Record<string, string> = {
  explicit: "性的・暴力的な内容",
  harassment: "嫌がらせ・いじめ",
  impersonation: "なりすまし",
  other: "その他",
  spam: "迷惑・スパム",
};

/** The most of each reported line's words a report shows. */
const REPORT_LINE_LENGTH = 200;

/** A shift changed on a day, as a report's context keeps it. */
const ReportedDaySchema = z.object({
  after: maybeString,
  before: maybeString,
  date: maybeString,
});

/** A line around a reported one, as a report's context keeps it. */
const ReportRowSchema = z.object({
  calendar: maybeString,
  days: maybe(z.array(z.unknown())),
  name: maybeString,
  owner: maybeString,
  photos: maybe(z.array(z.unknown())),
  reported: maybe(z.boolean()),
  shifts: maybe(listOf(ReportedDaySchema)),
  sticker: maybe(z.boolean()),
  text: maybeString,
  unsent: maybe(z.boolean()),
});

/** A report's context: the lines around the reported one, as JSON. */
const ReportContextSchema = jsonOf(listOf(ReportRowSchema)).catch([]);

/**
 * A reported line of shifts changed, as its days: 🗓️, its calendar's name
 * where it says one (「推し活」), or whose they are where an editor wrote it
 * (Aさんの), and each its date and shift before and after (未入力 for none).
 */
const shiftWords = (
  days: z.infer<typeof ReportedDaySchema>[],
  calendar = "",
  owner = ""
): string =>
  toSlackText(
    `🗓️ ${owner === "" ? "" : `${owner}さんの`}${calendar === "" ? "" : `「${calendar}」`}${days
      .map(
        ({ date, before, after }) =>
          `${date ?? ""} ${before ?? "未入力"}→${after ?? "未入力"}`
      )
      .join("、")}`.slice(0, REPORT_LINE_LENGTH)
  );

/** A line around a reported one, as a report shows it. */
const reportLineOf = (row: z.infer<typeof ReportRowSchema>): string => {
  let words = toSlackText(
    (row.text ?? "").replaceAll("\n", " ").slice(0, REPORT_LINE_LENGTH)
  );
  if (row.unsent === true) {
    words = "（取り消されたメッセージ）";
  } else if (row.sticker === true) {
    words = STICKER_WORDS;
  } else if (row.photos !== undefined && row.photos.length > 0) {
    words = photoWords(row.photos.length);
  } else if (row.days !== undefined && row.days.length > 0 && words === "") {
    words = "📅 日にち";
  } else if (row.shifts !== undefined) {
    words = shiftWords(row.shifts, row.calendar, row.owner);
  }
  const mark = row.reported === true ? "▶" : "・";
  return `${mark} ${toSlackText(row.name ?? "メンバー")}：${words}`;
};

/** What a report's context says: the lines around the reported one. */
const reportLinesOf = (context: string): string[] =>
  ReportContextSchema.parse(context).map(reportLineOf);

/**
 * The metadata a report's message carries, as a relay post's does: the
 * report it is, by which the message is found again should Slack's answer
 * to the post be lost.
 */
const REPORT_EVENT = "pochical_report";

/** The payload of a report's metadata. */
const ReportPayloadSchema = z.object({ report_id: maybeString });

const isReportMessage =
  (id: string) =>
  ({ metadata }: SlackMessage): boolean =>
    metadata?.event_type === REPORT_EVENT &&
    ReportPayloadSchema.safeParse(metadata.event_payload).data?.report_id ===
      id;

/**
 * How long after a report is made its message may be posted: the post is
 * tried in the report's own request, which the runtime ends 30 seconds
 * after answering it (waitUntil).
 */
const REPORT_POST_WITHIN_MS = 30_000;

/**
 * A member's report `id`, as the admin site keeps it: why, the group, who
 * reported whom, and for a line, it and the few around it, the reported
 * one marked; with the way to the admin site. The message posted, if
 * Slack took it and said which.
 */
export const tellStaffOfReport = async (
  env: Env,
  id: string,
  report: {
    why: string;
    groupName: string;
    reporterName: string;
    targetName: string;
    context: string;
  }
): Promise<string | undefined> => {
  const lines = reportLinesOf(report.context);
  const what = lines.length === 0 ? "メンバーを通報" : "メッセージを通報";
  const posted = await slackCall(env, "chat.postMessage", {
    metadata: { event_payload: { report_id: id }, event_type: REPORT_EVENT },
    text: [
      `新しい通報：${REASON_WORDS[report.why] ?? report.why}（${what}）`,
      `グループ：${toSlackText(report.groupName)}`,
      `通報した人：${toSlackText(report.reporterName)}　通報された人：${toSlackText(report.targetName)}`,
      ...lines,
      `<${ADMIN_SITE}/reports|管理サイトで開く>`,
    ].join("\n"),
  });
  if (posted !== null) {
    warnOfPost(posted, "a report post");
  }
  return posted === null ? undefined : PostedSchema.parse(posted).ts;
};

/**
 * A call to Slack that is done once Slack takes it or says that what it
 * acts on is already gone (`gone`); SlackRefusedError thrown otherwise.
 */
const settle = async (
  env: Env,
  method: string,
  args: Record<string, unknown>,
  gone: readonly string[]
): Promise<void> => {
  const answer = await askSlack(env, method, args);
  if ("refused" in answer && !gone.includes(answer.refused.why)) {
    throw new SlackRefusedError(method, answer.refused);
  }
};

/**
 * Whether a report's message is gone from Slack, as the report goes:
 * deleted by the ts the report kept; else, for a report whose post was
 * tried, found first by its metadata among the messages posted while its
 * request ran, and deleted, a report with none found having none; and for
 * one never to be posted, none to begin with. False while Slack does not
 * answer or delete it, for the next sweep to try again.
 */
export const eraseReportPost = async (
  env: Env,
  report: {
    id: string;
    createdAt: Date;
    slackTried: boolean;
    slackTs: string | null;
  }
): Promise<boolean> => {
  if (!report.slackTried) {
    return true;
  }
  try {
    const ts =
      report.slackTs ??
      (await findPosted(
        env,
        report.createdAt,
        null,
        isReportMessage(report.id),
        new Date(report.createdAt.getTime() + REPORT_POST_WITHIN_MS)
      ));
    if (ts !== undefined) {
      await settle(env, "chat.delete", { ts }, ["message_not_found"]);
    }
    return true;
  } catch (error) {
    if (error instanceof SlackRefusedError) {
      return false;
    }
    throw error;
  }
};

/**
 * What a deleted account's chat thread keeps of the app's posts: its
 * first message, in place of the user's words, saying the account was
 * deleted, for Pochical's people reading their own replies under it.
 */
const DELETED_EVENT = "pochical_account_deleted";

const DELETED_WORDS =
  "（このユーザーのアカウントは削除されました。ユーザーのメッセージと写真は、アプリ・管理サイト・Slackから削除されています）";

/**
 * Every message of `thread` once, its first included, which Slack gives
 * again on every page (conversations.replies); none for a thread Slack no
 * longer has.
 */
const threadMessages = async (
  env: Env,
  thread: string
): Promise<SlackMessage[]> => {
  const byTs = new Map<string | undefined, SlackMessage>();
  try {
    for await (const messages of messagePages(env, "conversations.replies", {
      ts: thread,
    })) {
      for (const message of messages) {
        byTs.set(message.ts, message);
      }
    }
  } catch (error) {
    if (
      error instanceof SlackRefusedError &&
      error.refusal.why === "thread_not_found"
    ) {
      return [];
    }
    throw error;
  }
  return [...byTs.values()];
};

/** The app's bot and its user, as Slack names them for its token. */
const SlackAppSchema = z
  .object({ bot_id: maybeString, user_id: maybeString })
  .transform(({ bot_id: bot, user_id: user }) => ({ bot, user }));

type SlackApp = z.infer<typeof SlackAppSchema>;

/**
 * What the app put on one message of a deleted account's chat thread
 * gone: the message itself when the app posted it (the thread's first
 * said as deleted instead, its metadata naming no one), else the user's
 * reactions the app put on it (reactions.remove); then the files the app
 * uploaded with it, the user's photos (files.delete).
 */
const eraseAppPartOf = async (
  env: Env,
  app: SlackApp,
  thread: string,
  message: SlackMessage
): Promise<void> => {
  const { metadata, ts } = message;
  if (ts === undefined) {
    return;
  }
  const byApp =
    (app.user !== undefined && message.user === app.user) ||
    (app.bot !== undefined && message.bot_id === app.bot);
  if (byApp && ts !== thread) {
    await settle(env, "chat.delete", { ts }, ["message_not_found"]);
  } else if (byApp) {
    if (metadata?.event_type !== DELETED_EVENT) {
      await settle(
        env,
        "chat.update",
        {
          blocks: [],
          metadata: { event_payload: {}, event_type: DELETED_EVENT },
          text: DELETED_WORDS,
          ts,
        },
        ["message_not_found"]
      );
    }
  } else {
    for (const reaction of message.reactions) {
      if (reaction.users.includes(app.user)) {
        // oxlint-disable-next-line no-await-in-loop -- Slack takes one at a time
        await settle(
          env,
          "reactions.remove",
          { name: reaction.name, timestamp: ts },
          ["no_reaction", "message_not_found"]
        );
      }
    }
  }
  for (const file of message.files) {
    if (app.user !== undefined && file.user === app.user) {
      // oxlint-disable-next-line no-await-in-loop -- as above
      await settle(env, "files.delete", { file: file.id }, [
        "file_deleted",
        "file_not_found",
      ]);
    }
  }
};

/**
 * Whether what the app put in a deleted account's chat thread is gone
 * (eraseAppPartOf, each message): the app's bot named by auth.test, the
 * thread read with conversations.replies. Pochical's people's own replies
 * stay, which the app's token cannot delete. False while Slack does not
 * take it, for the daily cron to try again. Run again, it finds only what
 * is left to do.
 */
export const eraseSupportThread = async (
  env: Env,
  thread: string
): Promise<boolean> => {
  try {
    const me = await slackTake(env, "auth.test", {}, "who the app is");
    const app = SlackAppSchema.parse(me);
    for (const message of await threadMessages(env, thread)) {
      // oxlint-disable-next-line no-await-in-loop -- Slack takes one at a time
      await eraseAppPartOf(env, app, thread, message);
    }
    return true;
  } catch (error) {
    if (error instanceof SlackRefusedError) {
      return false;
    }
    throw error;
  }
};
