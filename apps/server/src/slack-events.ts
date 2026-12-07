// What Pochical's people do in their Slack channel (spec/admin.md), as
// Slack's Events API tells it at `/slack/events`: a reply in a chat's
// thread is an answer, an emoji on a user's line is their reaction, and
// an answer deleted there is taken back.
import { create } from "@bufbuild/protobuf";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { chatRules } from "@pochical/design/chat";
import { textLimits } from "@pochical/design/limits";
import { withinLimit } from "@pochical/design/text";
import { waitUntil } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import * as z from "zod";

import { supportChats } from "./db/schema";
import { ChatEditSchema } from "./gen/pochical/v1/sync_pb";
import { GROUP_THREAD } from "./group-chat";
import { jsonOf, listOf, maybe } from "./schema";
import {
  fromSlackText,
  maybeString,
  signedBySlack,
  slackCall,
  slackFile,
  slackSecret,
} from "./slack";
import { emojiOfSlackName } from "./slack-emoji";
import { supportPlace } from "./support-lines";
import { linesOfSlackTs } from "./support-place";

type EditKind = MessageInitShape<typeof ChatEditSchema>["kind"];

const maybeNumber = maybe(z.number());

/** A file shared in a message: what it is, and its pictures. */
const SlackFileSchema = z.object({
  id: maybeString,
  mimetype: maybeString,
  original_h: maybeNumber,
  original_w: maybeNumber,
  thumb_1024: maybeString,
  thumb_1024_h: maybeNumber,
  thumb_1024_w: maybeNumber,
  url_private_download: maybeString,
});

/** A message in the channel, new or deleted. */
const MessageEventSchema = z.object({
  blocks: z.unknown().optional(),
  bot_id: z.unknown().optional(),
  channel: z.unknown().optional(),
  client_msg_id: maybeString,
  deleted_ts: maybeString,
  files: listOf(SlackFileSchema).catch([]),
  subtype: maybeString,
  text: maybeString,
  thread_ts: maybeString,
  ts: maybeString,
  type: z.literal("message"),
});

type MessageEvent = z.infer<typeof MessageEventSchema>;

/** An emoji put on a message in the channel, or taken off. */
const ReactionEventSchema = z.object({
  item: z.object({ channel: z.unknown().optional(), ts: z.string() }),
  reaction: z.string(),
  type: z.enum(["reaction_added", "reaction_removed"]),
  user: maybeString,
});

type ReactionEvent = z.infer<typeof ReactionEventSchema>;

/** What Slack's Events API sends: its check of the address, or an event. */
const PayloadSchema = jsonOf(
  z.object({
    // The app's own bot, whose reactions are the app's, not a person's.
    authorizations: listOf(z.object({ user_id: maybeString })).catch([]),
    challenge: z.unknown().optional(),
    event: maybe(z.union([MessageEventSchema, ReactionEventSchema])),
    type: z.unknown().optional(),
  })
);

type Payload = z.infer<typeof PayloadSchema>;

/** One of Pochical's people's edits of the chat, as a member's outbox sends one. */
const editOf = (opId: string, kind: EditKind) =>
  create(ChatEditSchema, { kind, opId });

/**
 * An image Pochical's people shared, kept with the chat's photos at a size
 * the chat shows (Slack's 1024 pixel picture of it, or the image itself
 * when it has none and fits chatRules.photoMaxBytes) and noted as theirs,
 * so their line may send it.
 */
const keepSlackPhoto = async (
  env: Env,
  userId: string,
  file: z.infer<typeof SlackFileSchema>
): Promise<{ id: string; width: number; height: number } | null> => {
  const fileId = file.id;
  const thumb = file.thumb_1024;
  const url = thumb ?? file.url_private_download;
  const width = thumb === undefined ? file.original_w : file.thumb_1024_w;
  const height = thumb === undefined ? file.original_h : file.thumb_1024_h;
  if (
    fileId === undefined ||
    url === undefined ||
    width === undefined ||
    height === undefined
  ) {
    return null;
  }
  const image = await slackFile(env, url, chatRules.photoMaxBytes);
  if (image === null) {
    return null;
  }
  const id = `slack-${fileId}`;
  // Sent already, as Slack tells an event again, it stores nothing: its
  // line, by the same op_id, is dropped as sent.
  const note = await env.GROUPS.getByName(supportPlace(userId)).storePhoto(
    id,
    chatRules.pochicalMember,
    image.bytes,
    { contentType: image.type, small: false }
  );
  if (note === "refused") {
    return null;
  }
  return { height, id, width };
};

/**
 * A reply in a chat's thread, by one of Pochical's people: each image in
 * it, then its words, sent to the user as ポチカル, each line keeping the
 * reply's message, and marked ✅, or answered with what did not go. Slack
 * sends an event again when unsure it arrived; its message's id keeps
 * each line once.
 */
const answerFromSlack = async (
  env: Env,
  event: MessageEvent
): Promise<void> => {
  const { thread_ts: thread, ts } = event;
  if (thread === undefined || ts === undefined) {
    return;
  }
  const [chat] = await drizzle(env.DB)
    .select({ userId: supportChats.userId })
    .from(supportChats)
    .where(eq(supportChats.slackThreadTs, thread));
  if (chat === undefined) {
    return;
  }
  const place = env.GROUPS.getByName(supportPlace(chat.userId));
  const base = event.client_msg_id ?? `slack-${ts}`;
  const { files } = event;
  const images = files
    .filter((file) => file.mimetype?.startsWith("image/") === true)
    .slice(0, chatRules.photosPerSend);
  const missed: string[] = [];
  if (images.length < files.length) {
    missed.push("写真のほかのファイルや、一度に送れる枚数を超えた写真");
  }
  const photos: { id: string; width: number; height: number }[] = [];
  for (const image of images) {
    // oxlint-disable-next-line no-await-in-loop -- the photos go in order
    const photo = await keepSlackPhoto(env, chat.userId, image);
    if (photo === null) {
      missed.push("読めなかった写真");
    } else {
      photos.push(photo);
    }
  }
  const edits: ReturnType<typeof editOf>[] = [];
  // Photos posted at once are one line, as the app sends them.
  if (photos.length > 0) {
    edits.push(
      editOf(`${base}-photos`, {
        case: "send",
        value: {
          content: { kind: { case: "photos", value: { photos } } },
          threadId: GROUP_THREAD,
        },
      })
    );
  }
  const words = fromSlackText(event.text ?? "", event.blocks).trim();
  if (words !== "" || images.length === 0) {
    if (words === "" || !withinLimit(words, textLimits.chatMessage)) {
      missed.push("空か、長すぎる文");
    } else {
      edits.push(
        editOf(base, {
          case: "send",
          value: {
            content: { kind: { case: "words", value: { text: words } } },
            threadId: GROUP_THREAD,
          },
        })
      );
    }
  }
  // The chat's relay keeps which lines the message is (support_slack).
  await place.answerAsPochical(edits, ts);
  await (missed.length === 0
    ? slackCall(env, "reactions.add", {
        name: "white_check_mark",
        timestamp: ts,
      })
    : slackCall(env, "chat.postMessage", {
        text: `届けられなかったもの：${[...new Set(missed)].join("、")}`,
        thread_ts: thread,
      }));
};

/**
 * An answer deleted in Slack, taken back from the user's chat too: each
 * line it was, its photos and its words.
 */
const unsendFromSlack = async (env: Env, ts: string): Promise<void> => {
  const lines = await linesOfSlackTs(env, ts);
  const [first] = lines;
  if (first === undefined) {
    return;
  }
  await env.GROUPS.getByName(supportPlace(first.userId)).answerAsPochical(
    lines.map(({ seq }) =>
      editOf(`slack-unsend-${ts}-${seq}`, {
        case: "unsend",
        value: { seq: BigInt(seq), threadId: GROUP_THREAD },
      })
    )
  );
};

/**
 * An emoji Pochical's people put on a user's line in Slack, or took off,
 * as their reaction in the user's chat; one with no emoji known here is
 * left in Slack alone.
 */
const reactFromSlack = async (
  env: Env,
  event: ReactionEvent
): Promise<void> => {
  const { ts } = event.item;
  const emoji = emojiOfSlackName(event.reaction);
  if (emoji === undefined) {
    return;
  }
  const [line] = await linesOfSlackTs(env, ts);
  if (line === undefined) {
    return;
  }
  const place = env.GROUPS.getByName(supportPlace(line.userId));
  // Only the user's lines: an emoji on an answer stays in Slack.
  if (!(await place.isUsersLine(line.seq))) {
    return;
  }
  await place.answerAsPochical([
    editOf(crypto.randomUUID(), {
      case: "react",
      value: {
        emoji,
        on: event.type === "reaction_added",
        seq: BigInt(line.seq),
        threadId: GROUP_THREAD,
      },
    }),
  ]);
};

/**
 * The kinds of message a person's reply comes as: plain, also sent to the
 * channel, or with a file.
 */
const REPLY_SUBTYPES = new Set([undefined, "thread_broadcast", "file_share"]);

/** Whether an event is a person's new reply in a thread of the channel. */
const isStaffReply = (event: MessageEvent): boolean =>
  REPLY_SUBTYPES.has(event.subtype) &&
  event.bot_id === undefined &&
  event.thread_ts !== undefined &&
  event.thread_ts !== event.ts;

/** The work an event in the channel asks for, if any. */
const workOf = (
  env: Env,
  { authorizations, event }: Payload
): Promise<void> | undefined => {
  if (event === undefined) {
    return undefined;
  }
  const channel = event.type === "message" ? event.channel : event.item.channel;
  if (channel !== slackSecret(env.SLACK_CHANNEL_ID)) {
    return undefined;
  }
  if (event.type !== "message") {
    return event.user === authorizations.at(0)?.user_id
      ? undefined
      : reactFromSlack(env, event);
  }
  const deleted = event.deleted_ts;
  if (event.subtype === "message_deleted" && deleted !== undefined) {
    return unsendFromSlack(env, deleted);
  }
  return isStaffReply(event) ? answerFromSlack(env, event) : undefined;
};

/**
 * Slack's Events API (`/slack/events`): Slack's check of the address, and
 * what is done in the channel, taken after Slack is answered, within the
 * three seconds it waits.
 */
export const slackEvents = async (
  request: Request,
  env: Env
): Promise<Response> => {
  const body = await request.text();
  const signed = await signedBySlack(
    slackSecret(env.SLACK_SIGNING_SECRET),
    request.headers,
    body,
    Date.now()
  );
  if (!signed) {
    return new Response("Not from Slack", { status: 401 });
  }
  const payload = PayloadSchema.safeParse(body).data;
  if (payload === undefined) {
    return new Response("Not an event", { status: 400 });
  }
  if (payload.type === "url_verification") {
    return Response.json({ challenge: payload.challenge });
  }
  const work = workOf(env, payload);
  if (work !== undefined) {
    waitUntil(work);
  }
  return new Response(null, { status: 200 });
};
