/**
 * Whether the user's own DO lists the group: asked before anything of the
 * group's, so an id that is not theirs never wakes or creates a Group DO.
 */
export const listsGroup = async (
  env: Env,
  userId: string,
  groupId: string
): Promise<boolean> => await env.USERS.getByName(userId).isMember(groupId);

/**
 * Whether the user is in the group (spec/sync-protocol.md, Groups): their
 * own DO is asked first (listsGroup), and then the group, which decides.
 */
export const isMemberOf = async (
  env: Env,
  userId: string,
  groupId: string
): Promise<boolean> =>
  (await listsGroup(env, userId, groupId)) &&
  (await env.GROUPS.getByName(groupId).isMember(userId));
