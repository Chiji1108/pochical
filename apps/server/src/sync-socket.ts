import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { syncLimits } from "@pochical/design/limits";
import { socketRules } from "@pochical/design/socket";

import {
  ClientFrameSchema,
  ServerError_Code,
  ServerFrameSchema,
} from "./gen/pochical/v1/sync_pb";
import type {
  Change,
  ChatEdits,
  ChatPageRequest,
  ChatPhotosRequest,
  ClientFrame,
  CoworkerEdits,
  DayEdits,
  EntryFinishedEdit,
  PatternEdits,
  PreferenceEdits,
  RepeatOrdersEdits,
  Typing,
} from "./gen/pochical/v1/sync_pb";
import { MIN_PROTOCOL_VERSION } from "./protocol";

// The sync sockets User DOs and Group DOs share (spec/sync-protocol.md):
// accepting one for a signed-in user, the handshake and keepalive, and
// handing each DO the frames that are its own.

/**
 * The header the Worker sets on a socket request once the session checks
 * out. Durable Objects are reached only through the Worker, which
 * overwrites whatever a client sent under this name.
 */
export const USER_HEADER = "X-Pochical-User";
/** The session the socket was opened with, set beside USER_HEADER. */
export const SESSION_HEADER = "X-Pochical-Session";

/** Per-socket state that survives hibernation. */
type SocketAttachment = {
  userId: string;
  // The session it was opened with, so ending the session closes it.
  sessionId: string;
  // Set once Hello is accepted.
  protocolVersion?: number;
};

type ServerFrameKind = MessageInitShape<typeof ServerFrameSchema>["kind"];

// The frames of the owner's edits of what they own, by their kind.
type EditFrames = {
  dayEdits: DayEdits;
  entryFinished: EntryFinishedEdit;
  patternEdits: PatternEdits;
  repeatOrdersEdits: RepeatOrdersEdits;
  coworkerEdits: CoworkerEdits;
  preferenceEdits: PreferenceEdits;
};

// What a DO does with each kind of edit; only a User DO takes them.
type EditHandlers = {
  [Kind in keyof EditFrames]?: (ws: WebSocket, edits: EditFrames[Kind]) => void;
};

/** What a Group DO does with a member's chat frames. */
type ChatHandlers = {
  chatEdits?: (ws: WebSocket, userId: string, edits: ChatEdits) => void;
  chatPageRequest?: (
    ws: WebSocket,
    userId: string,
    request: ChatPageRequest
  ) => void;
  chatPhotosRequest?: (
    ws: WebSocket,
    userId: string,
    request: ChatPhotosRequest
  ) => void;
  typing?: (ws: WebSocket, userId: string, typing: Typing) => void;
};

/** What a DO does with a socket once it is past the handshake. */
type SyncHandlers = EditHandlers &
  ChatHandlers & {
    // Whether the socket's user may still use it: a Group DO's members
    // alone. Every frame asks, Hello first, before anything is sent.
    admits?: (userId: string) => boolean;
    // Hello was accepted: send Welcome and every change after `cursor`
    // that the socket's user may see.
    welcome: (ws: WebSocket, cursor: bigint, userId: string) => void;
  };

const GROUP_SOCKET_ONLY = "Chats go to a group's socket";

const OWN_SOCKET_ONLY = "Edits go to the user's own socket";

/** WebSocket close code for protocol violations (RFC 6455). */
const POLICY_VIOLATION = 1008;

const attachmentOf = (ws: WebSocket): SocketAttachment | null => {
  const value: unknown = ws.deserializeAttachment();
  if (
    typeof value !== "object" ||
    value === null ||
    !("userId" in value) ||
    typeof value.userId !== "string" ||
    !("sessionId" in value) ||
    typeof value.sessionId !== "string"
  ) {
    return null;
  }
  const protocolVersion =
    "protocolVersion" in value && typeof value.protocolVersion === "number"
      ? value.protocolVersion
      : undefined;
  return { protocolVersion, sessionId: value.sessionId, userId: value.userId };
};

const decodeClientFrame = (
  message: ArrayBuffer | string
): ClientFrame | null => {
  if (typeof message === "string") {
    return null;
  }
  try {
    return fromBinary(ClientFrameSchema, new Uint8Array(message));
  } catch {
    return null;
  }
};

// A socket closed meanwhile, by its device or here (as its user leaves a
// group), is still listed until the runtime lets it go; it hears nothing
// more, and sending to it would throw.
export const send = (ws: WebSocket, kind: ServerFrameKind): void => {
  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }
  ws.send(toBinary(ServerFrameSchema, create(ServerFrameSchema, { kind })));
};

/**
 * Welcome at the DO's head, with the server's time for the device to
 * correct its clock by (spec/sync-protocol.md, HLC).
 */
const sendWelcome = (ws: WebSocket, head: number): void => {
  send(ws, {
    case: "welcome",
    value: { cursor: BigInt(head), serverMs: BigInt(Date.now()) },
  });
};

export const rejectAndClose = (
  ws: WebSocket,
  code: ServerError_Code,
  message: string
): void => {
  send(ws, { case: "error", value: { code, message } });
  ws.close(POLICY_VIOLATION, message);
};

const handleHello = (
  ws: WebSocket,
  attachment: SocketAttachment,
  { protocolVersion, cursor }: { protocolVersion: number; cursor: bigint },
  handlers: SyncHandlers
): void => {
  if (protocolVersion < MIN_PROTOCOL_VERSION) {
    rejectAndClose(
      ws,
      ServerError_Code.PROTOCOL_TOO_OLD,
      `Protocol ${protocolVersion} is below minimum ${MIN_PROTOCOL_VERSION}`
    );
    return;
  }
  ws.serializeAttachment({
    ...attachment,
    protocolVersion,
  } satisfies SocketAttachment);
  handlers.welcome(ws, cursor, attachment.userId);
};

/** Changes in cursor order, as frames of up to syncLimits.changesPerFrame. */
const sendChanges = (ws: WebSocket, changes: Change[]): void => {
  for (let at = 0; at < changes.length; at += syncLimits.changesPerFrame) {
    send(ws, {
      case: "changes",
      value: { changes: changes.slice(at, at + syncLimits.changesPerFrame) },
    });
  }
};

/** Changes gathered from a DO's several logs, in cursor order. */
export const byCursor = (changes: Change[]): Change[] =>
  changes.toSorted((a, b) => (a.cursor < b.cursor ? -1 : 1));

/**
 * Welcome at the DO's head, then every value changed after the device's
 * cursor. Each value keeps only its latest change, so this reaches back
 * any distance; a device ahead of the DO (its data restored from an older
 * copy) is told to reset and gets everything.
 */
export const welcome = (
  ws: WebSocket,
  cursor: bigint,
  head: number,
  changesAfter: (cursor: number) => Change[]
): void => {
  sendWelcome(ws, head);
  if (cursor > BigInt(head)) {
    send(ws, { case: "reset", value: {} });
    sendChanges(ws, changesAfter(0));
    return;
  }
  sendChanges(ws, changesAfter(Number(cursor)));
};

/**
 * Sends changes to every socket of the DO past Hello: each of the user's
 * devices, or everyone with the group open; with `seenBy`, each socket
 * only the changes its user may see.
 */
/**
 * Relays someone's typing to the other users' sockets that may read the
 * chat, never kept (spec/sync-protocol.md, Ephemeral state).
 */
export const relayTyping = (
  ctx: DurableObjectState,
  typing: Typing,
  mayRead: (threadId: string, userId: string) => boolean
): void => {
  for (const socket of ctx.getWebSockets()) {
    const attachment = attachmentOf(socket);
    const reader = attachment?.userId;
    const relays =
      attachment?.protocolVersion !== undefined &&
      reader !== undefined &&
      reader !== typing.userId &&
      mayRead(typing.threadId, reader);
    if (relays) {
      send(socket, { case: "typing", value: typing });
    }
  }
};

/** A frame to every socket that has said hello. */
export const tellSockets = (
  ctx: DurableObjectState,
  kind: ServerFrameKind
): void => {
  for (const socket of ctx.getWebSockets()) {
    if (attachmentOf(socket)?.protocolVersion !== undefined) {
      send(socket, kind);
    }
  }
};

export const broadcastChanges = (
  ctx: DurableObjectState,
  changes: Change[],
  seenBy?: (change: Change, userId: string) => boolean,
  // The change as this reader gets it, when it differs by reader.
  forReader?: (change: Change, userId: string) => Change
): void => {
  for (const socket of ctx.getWebSockets()) {
    const attachment = attachmentOf(socket);
    if (attachment?.protocolVersion === undefined) {
      continue;
    }
    const visible =
      seenBy === undefined
        ? changes
        : changes.filter((change) => seenBy(change, attachment.userId));
    const seen =
      forReader === undefined
        ? visible
        : visible.map((change) => forReader(change, attachment.userId));
    if (seen.length > 0) {
      sendChanges(socket, seen);
    }
  }
};

/**
 * Has the runtime answer a device's keepalive text, so a socket kept
 * alive does not wake a hibernating Durable Object (spec/sync-protocol.md,
 * Keepalive). Set as each DO starts.
 */
export const answerKeepalive = (ctx: DurableObjectState): void => {
  ctx.setWebSocketAutoResponse(
    new WebSocketRequestResponsePair(
      socketRules.keepaliveText,
      socketRules.keepaliveReply
    )
  );
};

/**
 * Accepts the socket the Worker forwarded, for the user it named. Uses the
 * Hibernation API, so an idle object costs nothing while clients stay
 * connected.
 */
export const acceptSyncSocket = (
  ctx: DurableObjectState,
  request: Request,
  // Whether the user may open it: a Group DO's members alone, asked as it
  // is accepted, so no one taken out before then gets in.
  admits: (userId: string) => boolean = () => true
): Response => {
  if (request.headers.get("Upgrade") !== "websocket") {
    return new Response("Expected a WebSocket upgrade", { status: 426 });
  }
  const userId = request.headers.get(USER_HEADER);
  const sessionId = request.headers.get(SESSION_HEADER);
  if (userId === null || sessionId === null) {
    return new Response("Sign in first", { status: 401 });
  }
  if (!admits(userId)) {
    return new Response("Not a member of this group", { status: 403 });
  }
  const { 0: client, 1: server } = new WebSocketPair();
  ctx.acceptWebSocket(server);
  server.serializeAttachment({ sessionId, userId } satisfies SocketAttachment);
  return new Response(null, { status: 101, webSocket: client });
};

/** WebSocket close code for a normal closure (RFC 6455). */
const NORMAL_CLOSURE = 1000;

/**
 * Closes the sockets opened with a session that has ended (signed out, or
 * the account deleted), which were let in when it was live. A device that
 * reconnects is then refused with 401 (spec/sync-protocol.md, Reconnecting).
 */
export const closeSessionSockets = (
  ctx: DurableObjectState,
  sessionId: string
): void => {
  for (const socket of ctx.getWebSockets()) {
    if (attachmentOf(socket)?.sessionId === sessionId) {
      socket.close(NORMAL_CLOSURE, "Session ended");
    }
  }
};

/**
 * Closes a socket whose user is not in the group, with the code that has
 * the device stop trying (socketRules.notMemberCloseCode).
 */
const closeAsNotMember = (ws: WebSocket): void => {
  ws.close(socketRules.notMemberCloseCode, "Not in the group");
};

/**
 * Closes the sockets of a user the group no longer has, taken out or
 * gone; with none named, everyone's, as the group goes.
 */
export const closeUserSockets = (
  ctx: DurableObjectState,
  userId?: string
): void => {
  for (const socket of ctx.getWebSockets()) {
    if (userId === undefined || attachmentOf(socket)?.userId === userId) {
      closeAsNotMember(socket);
    }
  }
};

// Edits go to the DO's handler for their kind; a DO without one is not the
// user's own.
const handleEdits = <Kind extends keyof EditFrames>(
  ws: WebSocket,
  { case: kind, value }: { case: Kind; value: EditFrames[Kind] },
  handlers: EditHandlers
): void => {
  const handle = handlers[kind];
  if (handle) {
    handle(ws, value);
  } else {
    rejectAndClose(ws, ServerError_Code.BAD_FRAME, OWN_SOCKET_ONLY);
  }
};

/**
 * A client's frame and its socket's state, when the frame decodes and the
 * socket's user may still use it; else none, the socket closed.
 */
const takeFrame = (
  ws: WebSocket,
  message: ArrayBuffer | string,
  handlers: SyncHandlers
): { frame: ClientFrame; attachment: SocketAttachment } | undefined => {
  const frame = decodeClientFrame(message);
  const attachment = attachmentOf(ws);
  if (!(frame && attachment)) {
    rejectAndClose(
      ws,
      ServerError_Code.BAD_FRAME,
      "Expected a binary ClientFrame"
    );
    return undefined;
  }
  if (handlers.admits && !handlers.admits(attachment.userId)) {
    closeAsNotMember(ws);
    return undefined;
  }
  return { attachment, frame };
};

/** One frame from a client: Hello first, then the rest. */
export const handleSyncMessage = (
  ws: WebSocket,
  message: ArrayBuffer | string,
  handlers: SyncHandlers
): void => {
  const taken = takeFrame(ws, message, handlers);
  if (taken === undefined) {
    return;
  }
  const { attachment, frame } = taken;
  const { kind } = frame;
  if (kind.case === "hello") {
    handleHello(ws, attachment, kind.value, handlers);
    return;
  }
  if (attachment.protocolVersion === undefined) {
    rejectAndClose(ws, ServerError_Code.BAD_FRAME, "Send Hello first");
    return;
  }

  switch (kind.case) {
    case "ping": {
      send(ws, { case: "pong", value: { nonce: kind.value.nonce } });
      return;
    }
    case "dayEdits":
    case "entryFinished":
    case "patternEdits":
    case "repeatOrdersEdits":
    case "coworkerEdits":
    case "preferenceEdits": {
      handleEdits(ws, kind, handlers);
      return;
    }
    case "chatEdits": {
      if (handlers.chatEdits) {
        handlers.chatEdits(ws, attachment.userId, kind.value);
      } else {
        rejectAndClose(ws, ServerError_Code.BAD_FRAME, GROUP_SOCKET_ONLY);
      }
      return;
    }
    case "chatPageRequest": {
      if (handlers.chatPageRequest) {
        handlers.chatPageRequest(ws, attachment.userId, kind.value);
      } else {
        rejectAndClose(ws, ServerError_Code.BAD_FRAME, GROUP_SOCKET_ONLY);
      }
      return;
    }
    case "chatPhotosRequest": {
      if (handlers.chatPhotosRequest) {
        handlers.chatPhotosRequest(ws, attachment.userId, kind.value);
      } else {
        rejectAndClose(ws, ServerError_Code.BAD_FRAME, GROUP_SOCKET_ONLY);
      }
      return;
    }
    case "typing": {
      if (handlers.typing) {
        handlers.typing(ws, attachment.userId, kind.value);
      } else {
        rejectAndClose(ws, ServerError_Code.BAD_FRAME, GROUP_SOCKET_ONLY);
      }
      return;
    }
    // A frame kind from a newer client decodes as undefined.
    case undefined: {
      rejectAndClose(ws, ServerError_Code.BAD_FRAME, "Unknown frame kind");
    }
  }
};
