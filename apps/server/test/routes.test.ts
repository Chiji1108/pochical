// The entry's routes as a client meets them: what each path answers to a
// request it does not take, before any route's own work.
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { memberOf, ORIGIN, signInAnonymously } from "./helpers";

const PHOTO_ID = "00000000-0000-4000-8000-000000000000";

type Answer = { status: number; text: string };

/** What the path answers the method with. */
const answerOf = async (
  path: string,
  method = "GET",
  token?: string
): Promise<Answer> => {
  const response = await exports.default.fetch(`${ORIGIN}${path}`, {
    headers: token === undefined ? {} : { Authorization: `Bearer ${token}` },
    method,
  });
  return { status: response.status, text: await response.text() };
};

/** What each of the requests is answered with, in their order. */
const answersOf = async (
  requests: (readonly [string, string, string?])[]
): Promise<Answer[]> =>
  await Promise.all(
    requests.map(
      async ([path, method, token]) => await answerOf(path, method, token)
    )
  );

const SIGNED_IN_PATHS = [
  "/v1/me/socket",
  "/v1/me/support/socket",
  "/v1/groups/a/socket",
  `/v1/previews/${PHOTO_ID}`,
  `/v1/invites/code/photos/${PHOTO_ID}`,
  `/v1/support/photos/${PHOTO_ID}`,
  `/v1/me/photos/${PHOTO_ID}`,
  `/v1/groups/a/photos/${PHOTO_ID}`,
];

describe("the entry's routes", () => {
  it("answers a path it has no route for, or a method a route does not take, Not found", async () => {
    const requests = [
      ["/", "GET"],
      ["/v1/me/socket/", "GET"],
      ["/v1/groups/a/photos/b/c", "GET"],
      ["/slack/events", "GET"],
      ["/apple/authorize", "POST"],
      ["/apple/callback", "GET"],
      ["/apple/redeem", "GET"],
    ] as const;
    await expect(answersOf([...requests])).resolves.toStrictEqual(
      requests.map(() => ({ status: 404, text: "Not found" }))
    );
  });

  it("asks for a session on every path that needs one, whatever the method", async () => {
    const requests = SIGNED_IN_PATHS.flatMap((path) =>
      ["GET", "DELETE"].map((method) => [path, method] as const)
    );
    await expect(answersOf(requests)).resolves.toStrictEqual(
      requests.map(() => ({ status: 401, text: "Sign in first" }))
    );
  });

  it("lets only a group's members at its socket and its photos", async () => {
    await memberOf("routes-group");
    const stranger = await signInAnonymously();
    const requests = [
      "/v1/groups/routes-group/socket",
      `/v1/groups/routes-group/photos/${PHOTO_ID}`,
    ].map((path) => [path, "DELETE", stranger] as const);
    await expect(answersOf(requests)).resolves.toStrictEqual(
      requests.map(() => ({ status: 403, text: "Not a member of this group" }))
    );
  });

  it("takes only reads and uploads of photos, once the user may reach them", async () => {
    const member = await memberOf("routes-photos");
    const requests = [
      `/v1/groups/routes-photos/photos/${PHOTO_ID}`,
      `/v1/me/photos/${PHOTO_ID}`,
      `/v1/support/photos/${PHOTO_ID}`,
    ].map((path) => [path, "DELETE", member] as const);
    await expect(answersOf(requests)).resolves.toStrictEqual(
      requests.map(() => ({ status: 405, text: "Method not allowed" }))
    );
  });

  it("refuses an upload whose id, decoded from its path, holds a slash", async () => {
    const member = await memberOf("routes-slash");
    // A JPEG's first bytes, so only the id is wrong.
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const answers = await Promise.all(
      [
        `/v1/groups/routes-slash/photos/${PHOTO_ID}%2Fsmall`,
        `/v1/me/photos/${PHOTO_ID}%2Fsmall`,
        `/v1/support/photos/${PHOTO_ID}%2Fsmall`,
      ].map(async (path) => {
        const response = await exports.default.fetch(`${ORIGIN}${path}`, {
          body: jpeg,
          headers: { Authorization: `Bearer ${member}` },
          method: "PUT",
        });
        return { status: response.status, text: await response.text() };
      })
    );
    expect(answers).toStrictEqual(
      answers.map(() => ({ status: 400, text: "Not a photo id" }))
    );
  });

  it("answers HEAD as it answers GET, without the body", async () => {
    const member = await memberOf("routes-head");
    await expect(
      answersOf([
        [`/v1/groups/routes-head/photos/${PHOTO_ID}`, "GET", member],
        [`/v1/groups/routes-head/photos/${PHOTO_ID}`, "HEAD", member],
      ])
    ).resolves.toStrictEqual([
      { status: 404, text: "No such photo" },
      { status: 404, text: "" },
    ]);
  });

  it("shows a group's mark to anyone, signed in or not", async () => {
    await expect(
      answerOf(`/v1/invites/no-such-code/mark/${PHOTO_ID}`)
    ).resolves.toStrictEqual({ status: 404, text: "No such photo" });
  });
});
