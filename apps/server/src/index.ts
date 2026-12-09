import { createConnectRouter } from "@connectrpc/connect";
import { createFetchHandler } from "@connectrpc/connect/protocol";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";

import { eraseNotedSlackThreads } from "./account-deletion";
import {
  answered,
  APPLE_CALLBACK_PATH,
  authorize,
  eraseExpiredHandoffs,
  redeem,
} from "./apple-handoff";
import { registerChatService } from "./chat-service";
import { registerGroupService } from "./group-service";
import { registerInviteService } from "./invite-service";
import { isMemberOf, listsGroup } from "./membership";
import {
  getInviteMark,
  getInvitePhoto,
  getPersonPhoto,
  getPhoto,
  getPreviewImage,
  putPersonPhoto,
  putPhoto,
} from "./photos";
import { tooManySignIns } from "./rate-limits";
import { eraseDueReports } from "./report-retention";
import { getAuth, sessionUser } from "./session";
import type { SessionUser } from "./session";
import { slackEvents } from "./slack-events";
import { supportPlace } from "./support-lines";
import { SESSION_HEADER, USER_HEADER } from "./sync-socket";
import { registerSystemService } from "./system-service";
import { registerUserService } from "./user-service";

// Workers only binds Durable Object classes and named entrypoints exported
// from the entry module.
export { AdminEntrypoint } from "./admin-entrypoint";
export { GroupDO } from "./group-do";
export { UserDO } from "./user-do";

/** What a route has: the Worker's bindings, and the user once signed in. */
type Server = { Bindings: Env; Variables: { user: SessionUser } };

const app = new Hono<Server>();

// A request a middleware turns away is answered as it says; any other
// failure is the runtime's to answer and log, as it was before Hono.
// oxlint-disable-next-line promise/prefer-await-to-callbacks -- Hono's error handler, not a callback to await
app.onError((error) => {
  if (error instanceof HTTPException) {
    return error.getResponse();
  }
  throw error;
});

app.notFound(() => new Response("Not found", { status: 404 }));

const methodNotAllowed = (): Response =>
  new Response("Method not allowed", { status: 405 });

/** The user behind the request's session, or 401. */
const signedIn = createMiddleware<Server>(async (c, next) => {
  const user = await sessionUser(c.req.raw.headers);
  if (!user) {
    throw new HTTPException(401, { message: "Sign in first" });
  }
  c.set("user", user);
  await next();
});

/** The route's group as `isIn` finds the user in it, or 403. */
const inGroup = (
  isIn: (env: Env, userId: string, groupId: string) => Promise<boolean>
) =>
  createMiddleware<Server>(async (c, next) => {
    if (!(await isIn(c.env, c.var.user.id, c.req.param("groupId") ?? ""))) {
      throw new HTTPException(403, { message: "Not a member of this group" });
    }
    await next();
  });

/**
 * The user's chat with Pochical's people, a place of its own kept as a
 * group's chats are (spec/chat.md, Where a chat is kept), named by the
 * user, so no one else's is reached; set up before its socket or a photo
 * of it is reached.
 */
const supportSetUp = createMiddleware<Server>(async (c, next) => {
  const userId = c.var.user.id;
  await c.env.GROUPS.getByName(supportPlace(userId)).setUpSupport(userId);
  await next();
});

// The socket request as a Durable Object receives it: naming the user the
// session belongs to and the session, whatever the client sent under
// those headers.
const forUser = (request: Request, user: SessionUser): Request => {
  const headers = new Headers(request.headers);
  headers.set(USER_HEADER, user.id);
  headers.set(SESSION_HEADER, user.sessionId);
  return new Request(request, { headers });
};

// better-auth's own paths, anonymous sign-ins held back by address.
app.use("/api/auth/sign-in/anonymous", async (c, next) => {
  if (await tooManySignIns(c.env.SIGN_IN_LIMIT, c.req.raw)) {
    throw new HTTPException(429, {
      res: Response.json({
        code: "TOO_MANY_REQUESTS",
        message: "Try again in a minute",
      }),
    });
  }
  await next();
});
app.all("/api/auth/*", async (c) => await getAuth().handler(c.req.raw));

// Sign in with Apple's web page, for Android, and its handoff to the app.
app.get(
  "/apple/authorize",
  async (c) => await authorize(new URL(c.req.url), c.env)
);
app.post(APPLE_CALLBACK_PATH, async (c) => await answered(c.req.raw, c.env));
app.post("/apple/redeem", async (c) => await redeem(c.req.raw));

// Replies from Pochical's people's Slack, signed by Slack.
app.post("/slack/events", async (c) => await slackEvents(c.req.raw, c.env));

const router = createConnectRouter({ grpc: false, grpcWeb: false });
registerSystemService(router);
registerInviteService(router);
registerGroupService(router);
registerUserService(router);
registerChatService(router);
for (const handler of router.handlers) {
  const rpc = createFetchHandler(handler);
  app.all(handler.requestPath, async (c) => await rpc(c.req.raw));
}

app.all(
  "/v1/me/socket",
  signedIn,
  async (c) =>
    await c.env.USERS.getByName(c.var.user.id).fetch(
      forUser(c.req.raw, c.var.user)
    )
);

app.all(
  "/v1/me/support/socket",
  signedIn,
  supportSetUp,
  async (c) =>
    await c.env.GROUPS.getByName(supportPlace(c.var.user.id)).fetch(
      forUser(c.req.raw, c.var.user)
    )
);

// Only groups the user's own DO lists reach a Group DO, so an id that is
// not theirs never wakes (or creates) one; the group then decides,
// letting in its members alone (GroupDO.fetch).
app.all(
  "/v1/groups/:groupId/socket",
  signedIn,
  inGroup(listsGroup),
  async (c) =>
    await c.env.GROUPS.getByName(c.req.param("groupId")).fetch(
      forUser(c.req.raw, c.var.user)
    )
);

// A group's photo mark, shown with its name to anyone holding its link.
app.all(
  "/v1/invites/:code/mark/:photoId",
  async (c) =>
    await getInviteMark(c.env, c.req.param("code"), c.req.param("photoId"))
);

// A link preview's picture, for anyone signed in: its id comes only with a
// preview.
app.all(
  "/v1/previews/:imageId",
  signedIn,
  async (c) => await getPreviewImage(c.env, c.req.param("imageId"))
);

// Faces on a join screen, for anyone signed in holding a live invitation.
app.all(
  "/v1/invites/:code/photos/:photoId",
  signedIn,
  async (c) =>
    await getInvitePhoto(c.env, c.req.param("code"), c.req.param("photoId"))
);

// A photo in the user's chat with Pochical's people, kept with that
// place's photos as a group's are, the user's uploads noted by it, read by
// the user alone.
const SUPPORT_PHOTO = "/v1/support/photos/:photoId";
app.use(SUPPORT_PHOTO, signedIn, supportSetUp);
app.put(
  SUPPORT_PHOTO,
  async (c) =>
    await putPhoto(
      c.req.raw,
      c.env,
      supportPlace(c.var.user.id),
      c.req.param("photoId"),
      c.var.user.id
    )
);
app.get(
  SUPPORT_PHOTO,
  async (c) =>
    await getPhoto(
      c.req.raw,
      c.env,
      supportPlace(c.var.user.id),
      c.req.param("photoId")
    )
);
app.all(SUPPORT_PHOTO, methodNotAllowed);

// The user's own photo, for them alone.
const PERSON_PHOTO = "/v1/me/photos/:photoId";
app.use(PERSON_PHOTO, signedIn);
app.put(
  PERSON_PHOTO,
  async (c) =>
    await putPersonPhoto(
      c.req.raw,
      c.env,
      c.req.param("photoId"),
      c.var.user.id
    )
);
app.get(
  PERSON_PHOTO,
  async (c) =>
    await getPersonPhoto(c.env, c.req.param("photoId"), c.var.user.id)
);
app.all(PERSON_PHOTO, methodNotAllowed);

// A group's photos: its members alone, as the group says.
const GROUP_PHOTO = "/v1/groups/:groupId/photos/:photoId";
app.use(GROUP_PHOTO, signedIn, inGroup(isMemberOf));
app.put(
  GROUP_PHOTO,
  async (c) =>
    await putPhoto(
      c.req.raw,
      c.env,
      c.req.param("groupId"),
      c.req.param("photoId"),
      c.var.user.id
    )
);
app.get(
  GROUP_PHOTO,
  async (c) =>
    await getPhoto(
      c.req.raw,
      c.env,
      c.req.param("groupId"),
      c.req.param("photoId")
    )
);
app.all(GROUP_PHOTO, methodNotAllowed);

export default {
  fetch: app.fetch,
  // Daily (`triggers.crons` in wrangler.jsonc): the reports whose year
  // after an account's deletion is up, what Slack has not yet taken of
  // erasing deleted accounts' chat threads, and Sign in with Apple's
  // handoffs never redeemed.
  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime);
    // Each goes on should the other fail; a failure fails the run, logged.
    const runs = await Promise.allSettled([
      eraseDueReports(env, now),
      eraseNotedSlackThreads(env, now),
      eraseExpiredHandoffs(env, now),
    ]);
    const failed = runs.flatMap((run): unknown[] =>
      run.status === "rejected" ? [run.reason] : []
    );
    if (failed.length > 0) {
      throw new AggregateError(failed, "A daily sweep failed");
    }
  },
} satisfies ExportedHandler<Env>;
