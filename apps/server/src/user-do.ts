import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { chatRules } from "@pochical/design/chat";
import { isId } from "@pochical/design/values";
import { DurableObject } from "cloudflare:workers";
import {
  and,
  count as rowCount,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  min,
  ne,
  sql,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";

import type { OwnNumbers } from "./admin-numbers";
import { Alarm } from "./alarm";
import { deleteOrphans } from "./bucket-audit";
import type { Orphan, OwnerCleanup } from "./bucket-audit";
import {
  clearPassed,
  hasCalendarRoom,
  keepPassed,
  notePassed,
  passedIdOf,
  passRefusal,
  untoldPasses,
} from "./calendar-passing";
import type {
  Joinings,
  PassedCalendar,
  PassRefusal,
  PassResult,
} from "./calendar-passing";
import {
  applyCalendarShares,
  dropCalendarShares,
  editorMayEdit,
  shareIn,
  shownTo,
} from "./calendar-shares";
import { SHARED_DAY_FIELDS } from "./day-values";
import { applyEditorEdits } from "./editor-edits";
import {
  ChangesSchema,
  DayField,
  EditorEditsSchema,
} from "./gen/pochical/v1/sync_pb";
import type {
  CalendarEdits,
  Change,
  CoworkerEdits,
  DayEdits,
  EntryFinishedEdit,
  Hlc,
  PatternEdits,
  PreferenceEdits,
  RepeatOrdersEdits,
} from "./gen/pochical/v1/sync_pb";
import type { GroupProfile } from "./group-do";
import { markColumns } from "./group-marks";
import { errorFields } from "./log";
import { takeDay, takeFinish, takeOrders, takePattern } from "./own-edits";
import {
  deleteBatchesOf,
  deletePhotosUnder,
  personPhotoKey,
  sharePersonPhoto,
  uploadedPhotoKey,
} from "./photos";
import { sendPush } from "./push";
import type { Alert, Push } from "./push";
import { devicesOf, dropPushToken } from "./push-tokens";
import type { Device } from "./push-tokens";
import {
  bucketRetryWait,
  countFailure,
  jittered,
  retryWait,
} from "./retry-wait";
import { supportPlace } from "./support-lines";
import {
  acceptSyncSocket,
  answerKeepalive,
  broadcastChanges,
  byCursor,
  closeSessionSockets,
  handleSyncMessage,
  refusesEdits,
  send,
  welcome,
} from "./sync-socket";
import {
  applyCalendar,
  applyCalendarOrder,
  applyCoworker,
  applyCoworkerOrder,
  applyHiddenCalendars,
  applyPreference,
} from "./user-do-edits";
import migrations from "./user-do-migrations/migrations.js";
import {
  calendarOrder,
  calendarPushes,
  calendars,
  calendarShares,
  coworkerOrder,
  coworkers,
  dayFields,
  goingPhotos,
  hiddenCalendars,
  groupRequests,
  knownGroups,
  logHead,
  memberships,
  patternOrder,
  patterns,
  preferences,
  repeatOrders,
  blocks,
  calendarPasses,
  chatMutes,
  chatNotified,
  chatSettings,
  entryFinished,
  profile,
  pushRetries,
  unreadCounts,
} from "./user-do-schema";
import {
  calendarChange,
  calendarOrderChange,
  calendarSharesChange,
  coworkerChange,
  coworkerOrderChange,
  dayChange,
  hiddenCalendarsChange,
  hiddenOfRow,
  membershipChange,
  orderChange,
  patternChange,
  preferenceChange,
  repeatOrdersChange,
  sharedCalendarChange,
  sharedDayChange,
  blockChange,
  chatMuteChange,
  chatSettingsChange,
  entryFinishedChange,
  notifyingCount,
  ordersOfRow,
  profileChange,
  unreadCountChange,
} from "./user-do-values";

/**
 * A day of any calendar with a shift entered: not one cleared, or with
 * only times or a memo.
 */
const SHIFT_ENTERED = and(
  eq(dayFields.field, DayField.PATTERN),
  isNotNull(dayFields.value),
  ne(dayFields.value, "")
);

/** The count a `select({ n: rowCount() })` gives. */
const counted = (rows: { n: number }[]): number => rows[0]?.n ?? 0;

// Values in one push to a group.
const VALUES_PER_PUSH = 500;
// After a push to a group fails, the alarm comes back for it after this
// long, twice as long each time it fails in a row, up to the most…
export const PUSH_RETRY_FIRST_MS = 10_000;
const PUSH_RETRY_MOST_MS = 3_600_000;
// …and stops coming back after this many in a row, about a day: the
// user's next change tries it again.
const PUSH_RETRIES_MOST = 30;

// A push to a device its service refused for a while is tried again after
// this long, twice as long each time, up to the most, jittered, or after
// the service's Retry-After when longer…
const DEVICE_RETRY_FIRST_MS = 10_000;
const DEVICE_RETRY_MOST_MS = 300_000;
// …in as many tries in all, over about five minutes: a notification later
// than that tells little the app does not show by then.
const DEVICE_TRIES_MOST = 6;

// How many pushes to the group have failed in a row, in the DO's storage.
const pushFailuresKey = (groupId: string): string => `pushFailures:${groupId}`;

// How many deletes of the user's photos going have failed at storage in a
// row, in the DO's storage; the alarm comes back after bucketRetryWait.
const PHOTOS_FAILURES = "photoDeleteFailures";

// How many times in a row telling the new owner of a calendar passed on has
// failed, in the DO's storage.
const PASS_FAILURES = "passFailures";

// Set in the DO's storage once the account is deleted, so news a group was
// still telling it writes nothing.
const ERASED_KEY = "erased";

/**
 * What a group tells a user's DO of their place in it (membership_outbox
 * in the Group DO): in it, with the group's name and mark, or out of it
 * (null), as of the group's `cursor`.
 */
export type MembershipNews = {
  cursor: number;
  group: GroupProfile | null;
};

/**
 * A chat's unread lines for the user, how many mention them, and how many
 * are a member's shifts changed.
 */
export type Unread = { count: number; mentions: number; shifts: number };

/**
 * One kind of value the user owns, as UserDO.logs lists them: its rows
 * changed after a cursor, every one for the user's devices, or only what
 * groups see of one calendar, `shownOf`.
 */
type SyncedLog = {
  after: (cursor: number, shownOf?: string) => Change[];
  // What of it groups see: each calendar's they are shown, the whole of
  // it, as it is the account's, or nothing.
  shared: "calendar" | "account" | "none";
};

/**
 * What a push brings a group: its changes in order, and the calendars it
 * brings all of, as it was not shown them before.
 */
type GroupPush = { changes: Change[]; whole: string[] };

/**
 * One Durable Object per signed-in user, named by their better-auth user
 * id. It owns their days, patterns, repeating orders and coworkers, synced between their own
 * devices over their socket (spec/sync-protocol.md, Shifts), and knows
 * which groups they are in.
 */
export class UserDO extends DurableObject<Env> {
  private readonly db: DrizzleSqliteDODatabase;
  private readonly alarms: Alarm;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = drizzle(ctx.storage);
    this.alarms = new Alarm(ctx.storage);
    answerKeepalive(ctx);
    // Nothing reaches the user before their tables are up to date.
    void ctx.blockConcurrencyWhile(async () => {
      await migrate(this.db, migrations);
    });
  }

  /**
   * Closes the sockets the session opened, here, in the user's groups and
   * in their chat with Pochical's people, once it has ended.
   */
  async endSession(sessionId: string): Promise<void> {
    closeSessionSockets(this.ctx, sessionId);
    const userId = this.ctx.id.name;
    const places = this.db
      .select({ groupId: memberships.groupId })
      .from(memberships)
      .where(isNull(memberships.leftAt))
      .all()
      .map(({ groupId }) => groupId);
    if (userId !== undefined) {
      places.push(supportPlace(userId));
    }
    await Promise.all(
      places.map(async (placeId) => {
        await this.env.GROUPS.getByName(placeId).endSession(sessionId);
      })
    );
  }

  /** The group the user's request made, or null for a new request. */
  groupOf(requestId: string): string | null {
    return (
      this.db
        .select({ groupId: groupRequests.groupId })
        .from(groupRequests)
        .where(eq(groupRequests.requestId, requestId))
        .get()?.groupId ?? null
    );
  }

  /**
   * The id of the group the user's request makes: a new one the first
   * time the request id comes, the same one each time after, so a
   * repeated CreateGroup sets up the same group. The object takes one call
   * at a time, so two tries at once get the same id. Known from then on
   * (`noteGroup`).
   */
  groupIdFor(requestId: string): string {
    const made = this.groupOf(requestId);
    if (made !== null) {
      return made;
    }
    const groupId = crypto.randomUUID();
    this.ctx.storage.transactionSync(() => {
      this.db.insert(groupRequests).values({ groupId, requestId }).run();
      this.noteGroup(groupId);
    });
    return groupId;
  }

  /**
   * Notes a group the user is about to join, before the group hears of
   * them, so deleting the account reaches it whatever happens after
   * (`groupsEver`).
   */
  noteGroup(groupId: string): void {
    this.db.insert(knownGroups).values({ groupId }).onConflictDoNothing().run();
  }

  /**
   * Whether the user's chats are kept in the place: one of their groups,
   * or their chat with Pochical's people (chatRules.supportPlace), which
   * every user has.
   */
  private hasPlace(placeId: string): boolean {
    return placeId === chatRules.supportPlace || this.isMember(placeId);
  }

  /** Whether the user is in the group. */
  isMember(groupId: string): boolean {
    return (
      this.db
        .select({ groupId: memberships.groupId })
        .from(memberships)
        .where(
          and(eq(memberships.groupId, groupId), isNull(memberships.leftAt))
        )
        .get() !== undefined
    );
  }

  /**
   * What a group tells of the user's place in it, the group deciding: in
   * it, with its name and mark for their devices' list of groups, or out
   * of it. Their devices hear of it at once, and joining starts their
   * shared days and patterns on their way to the group, which also learns
   * whom they have blocked. News no newer than the latest taken from the
   * group, by its cursor, changes nothing, so it may come twice or late;
   * a deleted account takes none.
   */
  takeMembership(groupId: string, news: MembershipNews): void {
    if (this.ctx.storage.kv.get(ERASED_KEY) === true) {
      return;
    }
    const taken = this.ctx.storage.transactionSync(() => {
      const known = this.db
        .select({ newsCursor: knownGroups.newsCursor })
        .from(knownGroups)
        .where(eq(knownGroups.groupId, groupId))
        .get();
      if (known !== undefined && known.newsCursor >= news.cursor) {
        return undefined;
      }
      this.db
        .insert(knownGroups)
        .values({ groupId, newsCursor: news.cursor })
        .onConflictDoUpdate({
          set: { newsCursor: news.cursor },
          target: knownGroups.groupId,
        })
        .run();
      return news.group === null
        ? this.leaveGroup(groupId)
        : this.enterGroup(groupId, news.group);
    });
    if (taken === undefined) {
      return;
    }
    broadcastChanges(this.ctx, taken.changes);
    if (taken.joined) {
      this.ctx.waitUntil(this.tellGroup(groupId));
      this.schedulePush();
    }
  }

  /**
   * The user in the group with its name and mark as told, at the next
   * cursor: a group left before starts again, its values pushed whole.
   */
  private enterGroup(
    groupId: string,
    group: GroupProfile
  ): { changes: Change[]; joined: boolean } {
    const joined = !this.isMember(groupId);
    const set = {
      cursor: this.nextCursor(),
      ...markColumns(group.mark),
      name: group.name,
      ...(joined
        ? { joinedAt: new Date(), leftAt: null, pushedCursor: 0 }
        : {}),
    };
    const row = this.db
      .insert(memberships)
      .values({ groupId, joinedAt: new Date(), ...set })
      .onConflictDoUpdate({ set, target: memberships.groupId })
      .returning()
      .get();
    return { changes: [membershipChange(row)], joined };
  }

  /**
   * Blocks someone in every group the two share, or unblocks them
   * (spec/chat.md, Reporting and blocking): kept, sent to the user's
   * devices, and told to each of the user's groups. Setting it as it is
   * changes nothing.
   */
  async setBlocked(blockedId: string, on: boolean): Promise<void> {
    const changed = this.ctx.storage.transactionSync(() => {
      const kept = this.db
        .select()
        .from(blocks)
        .where(eq(blocks.userId, blockedId))
        .get();
      if ((kept?.blocked ?? false) === on) {
        return undefined;
      }
      const row = { blocked: on, cursor: this.nextCursor(), userId: blockedId };
      return this.db
        .insert(blocks)
        .values(row)
        .onConflictDoUpdate({ set: row, target: blocks.userId })
        .returning()
        .get();
    });
    if (changed === undefined) {
      return;
    }
    broadcastChanges(this.ctx, [blockChange(changed)]);
    const groups = this.db
      .select({ groupId: memberships.groupId })
      .from(memberships)
      .where(isNull(memberships.leftAt))
      .all();
    // Told before answering, so the block holds once the call returns.
    await Promise.allSettled(
      groups.map(async ({ groupId }) => {
        await this.tellGroup(groupId);
      })
    );
  }

  /** Whom the user has blocked now. */
  private blockedIds(): string[] {
    return this.db
      .select({ userId: blocks.userId })
      .from(blocks)
      .where(eq(blocks.blocked, true))
      .all()
      .map(({ userId }) => userId);
  }

  /**
   * Tells a group whom the user has blocked, all of them, so one that
   * fails is put right with the next block, or when the user joins again.
   */
  private async tellGroup(groupId: string): Promise<void> {
    const userId = this.ctx.id.name;
    if (userId === undefined) {
      return;
    }
    await this.env.GROUPS.getByName(groupId).setBlocks(
      userId,
      this.blockedIds()
    );
  }

  /**
   * What the user holds that the person entered (spec/sync-protocol.md,
   * Switching to an account in use): days with a shift, whether a
   * repeating order is set, coworkers, and the groups they are in.
   */
  holdings(): {
    shiftDays: number;
    repeating: boolean;
    coworkers: number;
    groups: number;
  } {
    const shiftDays = counted(
      this.db
        .select({ n: rowCount() })
        .from(dayFields)
        .where(SHIFT_ENTERED)
        .all()
    );
    const named = counted(
      this.db
        .select({ n: rowCount() })
        .from(coworkers)
        .where(isNotNull(coworkers.name))
        .all()
    );
    const groups = counted(
      this.db
        .select({ n: rowCount() })
        .from(memberships)
        .where(isNull(memberships.leftAt))
        .all()
    );
    // Set when any calendar's timeline holds an order at all.
    const repeating = this.db
      .select()
      .from(repeatOrders)
      .all()
      .some((order) => /\[\s*\{/u.test(order.data));
    return { coworkers: named, groups, repeating, shiftDays };
  }

  /**
   * Every group the user ever asked to make or join, or was told of: the
   * groups deleting the account goes through. Each of the three keeps
   * some: a group noted or told of (known_groups), one listed
   * (memberships, kept from before known_groups too), and one asked to be
   * made (group_requests).
   */
  groupsEver(): string[] {
    const ids = [
      ...this.db.select({ id: knownGroups.groupId }).from(knownGroups).all(),
      ...this.db.select({ id: memberships.groupId }).from(memberships).all(),
      ...this.db
        .select({ id: groupRequests.groupId })
        .from(groupRequests)
        .all(),
    ].map(({ id }) => id);
    return [...new Set(ids)];
  }

  /** Whether the user ever asked to make or join the group (`groupsEver`). */
  knowsGroup(groupId: string): boolean {
    return this.groupsEver().includes(groupId);
  }

  /**
   * The user's account deleted (spec/sync-protocol.md, Deleting an
   * account): every socket closed, and everything kept here gone, their
   * days, patterns, coworkers, groups and push tokens with it; news a
   * group still tells of them is taken no more. Nothing reaches it until
   * its tables are back. A calendar passed on reaches its new owner first:
   * while it cannot, this fails, to be run again.
   */
  async erase(): Promise<void> {
    await this.tellPassed();
    if (this.db.select().from(calendarPasses).all().length > 0) {
      throw new Error("A calendar passed on has not reached its new owner");
    }
    await this.ctx.blockConcurrencyWhile(async () => {
      for (const socket of this.ctx.getWebSockets()) {
        socket.close(1000, "The account is deleted");
      }
      // Their own photos first, while the notes of them stay: in the same
      // turn as every write of one (setProfile), so none lands after.
      const userId = this.ctx.id.name ?? "";
      await deletePhotosUnder(this.env, `people/${userId}/`);
      await deletePhotosUnder(this.env, uploadedPhotoKey(userId, ""));
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      // Empty, not broken: its tables again, for whatever still asks.
      await migrate(this.db, migrations);
      this.ctx.storage.kv.put(ERASED_KEY, true);
    });
  }

  /**
   * Why one of the user's calendars cannot change its owner in a group
   * (passRefusal), for a proposal of it.
   */
  refusesPass(groupId: string, calendarId: string): PassRefusal | null {
    return this.isMember(groupId)
      ? (passRefusal(this.db, groupId, calendarId) ?? null)
      : "gone";
  }

  /** Whether the user can be given a calendar more; a deleted account cannot. */
  hasCalendarRoom(): boolean {
    return (
      this.ctx.storage.kv.get(ERASED_KEY) !== true && hasCalendarRoom(this.db)
    );
  }

  /**
   * One of the user's calendars passed on to `to`, as a group they are both
   * in has it confirmed (spec/sync-protocol.md, Passing a calendar on);
   * with `toEditor`, only to someone who may edit it there. Asks first
   * what the others' DOs know, then notes it passed in one transaction,
   * which nothing undoes: their DO is told until it has it. Passed to them
   * already, it answers as it did then.
   */
  async passCalendar(
    groupId: string,
    calendarId: string,
    to: string,
    toEditor: boolean
  ): Promise<PassResult> {
    const from = this.ctx.id.name ?? "";
    const before = passedIdOf(this.db, calendarId, to);
    if (before !== undefined) {
      await this.tellPassed();
      return { calendarId: before, isNew: false };
    }
    const early = this.refusesPass(groupId, calendarId);
    if (early !== null) {
      return { refused: early };
    }
    const groups = this.db
      .select({ groupId: memberships.groupId })
      .from(memberships)
      .where(isNull(memberships.leftAt))
      .all()
      .filter((group) => shareIn(this.db, group.groupId, calendarId));
    const [hasRoom, ...asked] = await Promise.all([
      this.env.USERS.getByName(to).hasCalendarRoom(),
      ...groups.map(async (group): Promise<[string, Joinings]> => [
        group.groupId,
        await this.env.GROUPS.getByName(group.groupId).joinings([from, to]),
      ]),
    ]);
    const joinings = new Map(asked);
    const joinedAtMs = joinings.get(groupId)?.[to];
    const taken = this.ctx.storage.transactionSync((): Change | PassRefusal => {
      // Anything may have changed while the others were asked.
      const late = this.refusesPass(groupId, calendarId);
      if (late !== null || joinedAtMs === undefined) {
        return late ?? "gone";
      }
      if (
        toEditor &&
        !editorMayEdit(this.db, groupId, calendarId, {
          joinedAtMs,
          userId: to,
        })
      ) {
        return "denied";
      }
      return hasRoom
        ? notePassed(
            this.db,
            calendarId,
            { from, joinings, to },
            this.nextCursor()
          )
        : "full";
    });
    if (typeof taken === "string") {
      return { refused: taken };
    }
    broadcastChanges(this.ctx, [taken]);
    // The alarm says it to the groups, and to the new owner should this
    // end before they have it.
    this.schedulePush();
    await this.tellPassed();
    const passed = passedIdOf(this.db, calendarId, to);
    return passed === undefined
      ? { refused: "gone" }
      : { calendarId: passed, isNew: true };
  }

  /**
   * Tells the new owner's DO of each calendar passed on that it has not
   * said it has, and clears what is left of it here once it does. How long
   * to wait before telling it again when one failed, for as long as it
   * takes: the calendar is in no one's hands until then.
   */
  private async tellPassed(): Promise<number | undefined> {
    const from = this.ctx.id.name ?? "";
    let failed = false;
    for (const { calendarId, passed, to } of untoldPasses(this.db, from)) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- one at a time
        await this.env.USERS.getByName(to).takeCalendar(passed);
      } catch (error) {
        console.error({
          calendarId,
          error: errorFields(error),
          message: "Telling a calendar's new owner failed",
          userId: from,
        });
        failed = true;
        continue;
      }
      const cleared = this.ctx.storage.transactionSync(() =>
        clearPassed(this.db, calendarId, () => this.nextCursor())
      );
      broadcastChanges(this.ctx, cleared);
    }
    const { kv } = this.ctx.storage;
    if (!failed) {
      kv.delete(PASS_FAILURES);
      return undefined;
    }
    return bucketRetryWait(countFailure(kv, PASS_FAILURES));
  }

  /**
   * A calendar passed on to the user, kept, sent to their devices and
   * pushed to the groups it stays shown to. Told twice, it changes
   * nothing; a deleted account keeps none.
   */
  takeCalendar(passed: PassedCalendar): void {
    const userId = this.ctx.id.name;
    if (userId === undefined || this.ctx.storage.kv.get(ERASED_KEY) === true) {
      return;
    }
    const before = this.head();
    const kept = this.ctx.storage.transactionSync(() =>
      keepPassed(
        this.db,
        userId,
        passed,
        () => this.nextCursor(),
        (groupId) => this.isMember(groupId)
      )
    );
    if (kept) {
      broadcastChanges(this.ctx, this.changesAfter(before));
      this.schedulePush();
    }
  }

  /**
   * The user out of the group: it stays as left, at the next cursor, so
   * their devices catching up hear of it, and nothing more is pushed to
   * it. Its unread counts go, and which calendars it was shown. None when
   * they were not in it.
   */
  private leaveGroup(
    groupId: string
  ): { changes: Change[]; joined: false } | undefined {
    if (!this.isMember(groupId)) {
      return undefined;
    }
    // Its counts go with it: devices drop them as they hear of the
    // leaving, and joining again starts at the chats' end.
    this.db.delete(unreadCounts).where(eq(unreadCounts.groupId, groupId)).run();
    this.db.delete(chatNotified).where(eq(chatNotified.groupId, groupId)).run();
    const row = this.db
      .update(memberships)
      .set({ cursor: this.nextCursor(), leftAt: new Date() })
      .where(eq(memberships.groupId, groupId))
      .returning()
      .get();
    return row === undefined
      ? undefined
      : {
          changes: [
            membershipChange(row),
            dropCalendarShares(this.db, groupId, () => this.nextCursor()),
          ],
          joined: false,
        };
  }

  /**
   * How many lines of a chat in one of the user's groups they have not
   * read, as the group counted them at its cursor `groupCursor`, for their
   * devices' badges, sent to them when it changed. One counted no later
   * than the count kept, or for a group they are not in, changes nothing.
   * Done once the pushes it sets off are, which the group waits on; one
   * that fails is logged, a chat line's notification being sent once and
   * no more. One the group owes (`owed`, that it ends soon) is thrown
   * instead when it could neither be handed to each device's push service
   * nor kept to try again (push_retries), so the group, which keeps it
   * until this answers, tells it again; past that the tries are this
   * object's own (deliver). Whether the user's own DO has them in the place:
   * false, having kept and sent nothing, while the news of their joining
   * is still on its way to it, for a group that owes them the word to
   * keep owing it.
   */
  async setUnread(
    groupId: string,
    threadId: string,
    unread: Unread,
    groupCursor: number,
    // A new line to tell the user's devices of, with the count, whether
    // it mentions the user or is a member's shifts changed, and whether
    // the group owes it until taken.
    line?: {
      alert: Alert;
      mentioned: boolean;
      shifts?: boolean;
      // The calendar of shifts changed, `ownerId` empty for the user's own.
      calendar?: { calendarId: string; ownerId: string };
      owed?: boolean;
    },
    // Where the user's read mark in the chat is, when they read.
    read?: number
  ): Promise<boolean> {
    if (!this.hasPlace(groupId)) {
      return false;
    }
    this.storeUnread(groupId, threadId, unread, groupCursor);
    const pushes = await Promise.allSettled([
      line !== undefined && this.notifies(groupId, threadId, line)
        ? this.notify(line.alert)
        : undefined,
      read === undefined ? undefined : this.withdraw(groupId, threadId, read),
    ]);
    for (const pushed of pushes) {
      if (pushed.status === "rejected") {
        console.error({
          error: errorFields(pushed.reason),
          groupId,
          message: "Telling the user's devices of a chat failed",
          threadId,
        });
      }
    }
    const [notified] = pushes;
    if (line?.owed === true && notified.status === "rejected") {
      throw notified.reason;
    }
    return true;
  }

  /**
   * Keeps that the user's devices were told of a chat's line `seq`, for a
   * read reaching it to take the notification back.
   */
  private keepNotified(groupId: string, threadId: string, seq: number): void {
    this.db
      .insert(chatNotified)
      .values({ firstSeq: seq, groupId, lastSeq: seq, threadId })
      .onConflictDoUpdate({
        set: {
          firstSeq: sql`min(${chatNotified.firstSeq}, ${seq})`,
          lastSeq: sql`max(${chatNotified.lastSeq}, ${seq})`,
        },
        target: [chatNotified.groupId, chatNotified.threadId],
      })
      .run();
  }

  /**
   * The user read a chat up to `readTo`: when that reaches lines their
   * devices were notified of, each device is told to take those back
   * (spec/chat.md, Notifications), once; lines notified after it wait for
   * a later read.
   */
  private async withdraw(
    groupId: string,
    threadId: string,
    readTo: number
  ): Promise<void> {
    const chat = and(
      eq(chatNotified.groupId, groupId),
      eq(chatNotified.threadId, threadId)
    );
    const notified = this.db.select().from(chatNotified).where(chat).get();
    if (notified === undefined || readTo < notified.firstSeq) {
      return;
    }
    if (readTo >= notified.lastSeq) {
      this.db.delete(chatNotified).where(chat).run();
    } else {
      this.db
        .update(chatNotified)
        .set({ firstSeq: readTo + 1 })
        .where(chat)
        .run();
    }
    await this.toDevices(() => ({
      kind: "withdrawal",
      withdrawal: { groupId, readTo, threadId },
    }));
  }

  /**
   * Whether a new line in a chat notifies (spec/chat.md, Notifications):
   * in a group the user is in, a chat that is on, or one turned off when
   * the line mentions them and mentions notify, or is a member's shifts
   * changed and those notify; but none of shifts changed in a calendar the
   * user keeps off their home (spec/calendar.md, Calendars).
   */
  private notifies(
    groupId: string,
    threadId: string,
    {
      calendar,
      mentioned,
      shifts = false,
    }: {
      calendar?: { calendarId: string; ownerId: string };
      mentioned: boolean;
      shifts?: boolean;
    }
  ): boolean {
    // Any of the user's places: their groups, and their chat with
    // Pochical's people, whose answers notify as any line does.
    if (
      !this.hasPlace(groupId) ||
      (calendar !== undefined && this.hides(calendar))
    ) {
      return false;
    }
    return (
      notifyingCount(
        { count: 1, mentions: mentioned ? 1 : 0, shifts: shifts ? 1 : 0 },
        this.isMuted(groupId, threadId),
        this.whenMuted()
      ) > 0
    );
  }

  /** Whether the user keeps the calendar off their home. */
  private hides(calendar: { calendarId: string; ownerId: string }): boolean {
    const row = this.db.select().from(hiddenCalendars).get();
    return (
      row !== undefined &&
      hiddenOfRow(row).some(
        ({ calendarId, ownerId }) =>
          calendarId === calendar.calendarId && ownerId === calendar.ownerId
      )
    );
  }

  private isMuted(groupId: string, threadId: string): boolean {
    return (
      this.db
        .select({ muted: chatMutes.muted })
        .from(chatMutes)
        .where(
          and(eq(chatMutes.groupId, groupId), eq(chatMutes.threadId, threadId))
        )
        .get()?.muted ?? false
    );
  }

  /**
   * What notifies in a chat turned off: メンションはいつも通知 and
   * シフトの変更はいつも通知, each on until the user turns it off.
   */
  private whenMuted(): { mentions: boolean; shifts: boolean } {
    const set = this.db.select().from(chatSettings).get();
    return {
      mentions: set?.mentionsWhenMuted ?? true,
      shifts: set?.shiftsWhenMuted ?? true,
    };
  }

  /**
   * Turns a chat's notifications off, or on again (spec/chat.md,
   * Notifications): kept and sent to the user's devices. Setting it as it
   * is changes nothing; false for a group the user is not in.
   */
  setChatMuted(groupId: string, threadId: string, muted: boolean): boolean {
    if (!this.hasPlace(groupId)) {
      return false;
    }
    const changed = this.ctx.storage.transactionSync(() => {
      if (this.isMuted(groupId, threadId) === muted) {
        return undefined;
      }
      const row = { cursor: this.nextCursor(), groupId, muted, threadId };
      return this.db
        .insert(chatMutes)
        .values(row)
        .onConflictDoUpdate({
          set: { cursor: row.cursor, muted },
          target: [chatMutes.groupId, chatMutes.threadId],
        })
        .returning()
        .get();
    });
    if (changed !== undefined) {
      broadcastChanges(this.ctx, [chatMuteChange(changed)]);
    }
    return true;
  }

  /**
   * Sets メンションはいつも通知 and シフトの変更はいつも通知, sent to the
   * user's devices; the latter left as it is when not given, as an app
   * that does not know it sets the former.
   */
  setChatNotifications(
    mentionsWhenMuted: boolean,
    shiftsWhenMuted?: boolean
  ): void {
    const changed = this.ctx.storage.transactionSync(() => {
      const row = {
        cursor: this.nextCursor(),
        id: 1,
        mentionsWhenMuted,
        shiftsWhenMuted,
      };
      return this.db
        .insert(chatSettings)
        .values(row)
        .onConflictDoUpdate({
          set: { cursor: row.cursor, mentionsWhenMuted, shiftsWhenMuted },
          target: chatSettings.id,
        })
        .returning()
        .get();
    });
    broadcastChanges(this.ctx, [chatSettingsChange(changed)]);
  }

  /**
   * The user's name and the groups they are in or have left, the latest
   * joined first, as the admin site's page of them shows them
   * (spec/admin.md, ユーザー).
   */
  adminView(): {
    name: string;
    groups: {
      groupId: string;
      name: string;
      joinedAtMs: number;
      leftAtMs: number | null;
    }[];
  } {
    const groups = this.db
      .select()
      .from(memberships)
      .orderBy(desc(memberships.joinedAt))
      .all()
      .map((row) => ({
        groupId: row.groupId,
        joinedAtMs: row.joinedAt.getTime(),
        leftAtMs: row.leftAt?.getTime() ?? null,
        name: row.name,
      }));
    return { groups, name: this.profileOf().name };
  }

  /**
   * What the admin site's 数字 counts of the user (spec/admin.md, 数字):
   * the groups they are in now, the months a day of theirs has a shift
   * entered in, and the days their repeating orders give shifts on, of
   * every calendar of theirs.
   */
  adminNumbers(): OwnNumbers {
    const groupIds = this.db
      .select({ groupId: memberships.groupId })
      .from(memberships)
      .where(isNull(memberships.leftAt))
      .all()
      .map((row) => row.groupId);
    const months = this.db
      .selectDistinct({ month: sql<string>`substr(${dayFields.date}, 1, 7)` })
      .from(dayFields)
      .where(SHIFT_ENTERED)
      .all()
      .map((row) => row.month);
    // Each calendar's orders: each runs up to the start of the one after
    // it; one with an empty sequence ends the repeating, and gives no
    // shifts.
    const repeats = this.db
      .select()
      .from(repeatOrders)
      .all()
      .flatMap((row) => {
        const { orders } = ordersOfRow(row);
        return orders.flatMap(({ sequence, start }, index) =>
          sequence.length === 0
            ? []
            : [{ before: orders[index + 1]?.start ?? null, from: start }]
        );
      });
    return { groupIds, months, repeats };
  }

  /** The usual name and photo, each empty before the user sets them. */
  profileOf(): { name: string; photoId: string } {
    const row = this.db.select().from(profile).get();
    return { name: row?.name ?? "", photoId: row?.photoId ?? "" };
  }

  /** What the user's DO names in the photos bucket, for its audit. */
  bucketReferences(): { photoId: string; going: string[] } {
    return { going: this.goingPhotoIds(), photoId: this.profileOf().photoId };
  }

  private goingPhotoIds(): string[] {
    return this.db
      .select({ photoId: goingPhotos.photoId })
      .from(goingPhotos)
      .all()
      .map(({ photoId }) => photoId);
  }

  /**
   * The orphans the audit found among the user's own photos deleted from
   * the photos bucket, but the usual photo, should it be one now, skipped.
   * Nothing else reaches the user meanwhile, so the usual photo cannot
   * change to one as R2 deletes it.
   */
  async deleteOrphanPhotos(orphans: Orphan[]): Promise<OwnerCleanup> {
    return await this.ctx.blockConcurrencyWhile(async () => {
      const usual = personPhotoKey(
        this.ctx.id.name ?? "",
        this.profileOf().photoId
      );
      return await deleteOrphans(
        this.env.PHOTOS,
        orphans.filter(({ key }) => key !== usual),
        orphans.filter(({ key }) => key === usual)
      );
    });
  }

  /**
   * Sets the usual name and photo, each empty for none and either left as
   * it was when not given, sent to the user's devices and pushed to their
   * groups. A new photo is copied from the
   * user's upload of it to where the usual photo is kept, noted as going
   * before it is stored, and let off in the transaction that names it, so
   * one stored and never named is deleted. The photo it replaces is noted
   * as going in that transaction, and the alarm deletes it. False, setting
   * nothing, for a new photo the user has not uploaded. Nothing else
   * reaches the user meanwhile, so the alarm's delete never takes the
   * photo as it is set.
   */
  async setProfile(
    given: string | undefined,
    givenPhotoId: string | undefined
  ): Promise<boolean> {
    return await this.ctx.blockConcurrencyWhile(async () => {
      const userId = this.ctx.id.name ?? "";
      const now = this.profileOf();
      const before = now.photoId;
      const name = given ?? now.name;
      const photoId = givenPhotoId ?? before;
      if (this.ctx.storage.kv.get(ERASED_KEY) === true) {
        return false;
      }
      if (
        photoId !== before &&
        photoId !== "" &&
        !(await this.keepUpload(userId, photoId))
      ) {
        return false;
      }
      const changed = this.ctx.storage.transactionSync(() => {
        this.db
          .delete(goingPhotos)
          .where(eq(goingPhotos.photoId, photoId))
          .run();
        if (before !== "" && before !== photoId) {
          this.db
            .insert(goingPhotos)
            .values({ photoId: before })
            .onConflictDoNothing()
            .run();
        }
        const row = { cursor: this.nextCursor(), id: 1, name, photoId };
        return this.db
          .insert(profile)
          .values(row)
          .onConflictDoUpdate({
            set: { cursor: row.cursor, name, photoId },
            target: profile.id,
          })
          .returning()
          .get();
      });
      broadcastChanges(this.ctx, [profileChange(changed)]);
      // The alarm pushes the profile to the groups and deletes what goes.
      this.schedulePush();
      return true;
    });
  }

  /**
   * The user's upload of a photo copied to where the usual photo is kept,
   * noted as going first, for SetProfile to let off as it names it:
   * whether it is kept there now, false when they have no such upload.
   */
  private async keepUpload(userId: string, photoId: string): Promise<boolean> {
    if (!isId(photoId)) {
      return false;
    }
    const key = personPhotoKey(userId, photoId);
    if ((await this.env.PHOTOS.head(key)) !== null) {
      return true;
    }
    const upload = await this.env.PHOTOS.get(uploadedPhotoKey(userId, photoId));
    if (upload === null) {
      return false;
    }
    // Noted with the alarm that deletes it, should SetProfile stop before
    // it names the photo.
    this.db.insert(goingPhotos).values({ photoId }).onConflictDoNothing().run();
    this.alarms.set(Date.now());
    // Read whole first: a body streamed to R2 inside blockConcurrencyWhile
    // stalls until the call is cancelled.
    await this.env.PHOTOS.put(key, await upload.arrayBuffer(), {
      httpMetadata: { contentType: "image/jpeg" },
    });
    return true;
  }

  /**
   * The user's own photos noted as going deleted from the bucket, then
   * their notes; nothing else reaches the user meanwhile, so none is set
   * as the usual photo as R2 deletes it. When to try again should storage
   * fail, if it did.
   */
  private async deleteGoingPhotos(userId: string): Promise<number | undefined> {
    return await this.ctx.blockConcurrencyWhile(async () => {
      const going = this.goingPhotoIds();
      if (going.length === 0) {
        return undefined;
      }
      const { kv } = this.ctx.storage;
      try {
        await Promise.all(
          deleteBatchesOf(going.map((id) => personPhotoKey(userId, id))).map(
            async (batch) => {
              await this.env.PHOTOS.delete(batch);
            }
          )
        );
      } catch (error) {
        console.error({
          error: errorFields(error),
          message: "Deleting a user's photos failed",
          userId,
        });
        return bucketRetryWait(countFailure(kv, PHOTOS_FAILURES));
      }
      kv.delete(PHOTOS_FAILURES);
      this.db
        .delete(goingPhotos)
        .where(inArray(goingPhotos.photoId, going))
        .run();
      return undefined;
    });
  }

  /**
   * Sets the shape the user's marks are drawn in, sent to their devices
   * and pushed to their groups as the profile is; the same again changes
   * nothing.
   */
  setMarkLook(style: string, fill: boolean): void {
    const known = this.db.select().from(profile).get();
    if (known?.markStyle === style && known.markFill === fill) {
      return;
    }
    const changed = this.ctx.storage.transactionSync(() => {
      const cursor = this.nextCursor();
      return this.db
        .insert(profile)
        .values({ cursor, id: 1, markFill: fill, markStyle: style, name: "" })
        .onConflictDoUpdate({
          set: { cursor, markFill: fill, markStyle: style },
          target: profile.id,
        })
        .returning()
        .get();
    });
    broadcastChanges(this.ctx, [profileChange(changed)]);
    this.schedulePush();
  }

  /**
   * Tells each of the user's devices of `alert`, the app icon's badge at
   * the user's unread lines in every group, keeping a chat's line as
   * notified for a read to take back.
   */
  private async notify(alert: Alert): Promise<void> {
    if (alert.line !== undefined) {
      this.keepNotified(alert.groupId, alert.threadId, alert.line.seq);
    }
    const badge = this.badge();
    // The same on each try, for a device to show it once.
    const id = crypto.randomUUID();
    await this.toDevices((recipientId) => ({
      alert,
      id,
      kind: "alert",
      recipient: { badge, recipientId },
    }));
  }

  /** Sends to each of the user's devices, those of their sessions now. */
  private async toDevices(pushFor: (userId: string) => Push): Promise<void> {
    const userId = this.ctx.id.name;
    if (userId === undefined) {
      return;
    }
    const push = pushFor(userId);
    const devices = await devicesOf(this.env.DB, userId);
    await Promise.all(
      devices.map(async (device) => {
        await this.deliver(device, push, 1);
      })
    );
  }

  /**
   * Sends `push` to `device`, its `tries`th try (spec/sync-protocol.md,
   * Push). A token its push service says is gone is dropped. A push it
   * refused for a while, or did not answer, is kept for the alarm to try
   * again: after twice as long as the wait before, jittered so the devices
   * of a service's outage do not all come back at once, or after the
   * service's Retry-After when that is longer; at most DEVICE_TRIES_MOST
   * tries in all, and none asked to wait past DEVICE_RETRY_MOST_MS, by
   * when it would come too late.
   */
  private async deliver(
    device: Device,
    push: Push,
    tries: number
  ): Promise<void> {
    const outcome = await sendPush(this.env, device, push);
    if (outcome.sent === "gone") {
      await dropPushToken(this.env.DB, device.token);
      return;
    }
    if (outcome.sent !== "later") {
      return;
    }
    const wait = Math.max(
      jittered(retryWait(tries, DEVICE_RETRY_FIRST_MS, DEVICE_RETRY_MOST_MS)),
      outcome.retryAfterMs ?? 0
    );
    if (tries >= DEVICE_TRIES_MOST || wait > DEVICE_RETRY_MOST_MS) {
      console.warn({
        message: "Push given up",
        push: { kind: push.kind, platform: device.platform, tries },
      });
      return;
    }
    const dueAt = Date.now() + wait;
    this.db
      .insert(pushRetries)
      .values({
        dueAt: new Date(dueAt),
        platform: device.platform,
        push,
        sandbox: device.platform === "apns" && device.sandbox,
        token: device.token,
        tries,
      })
      .run();
    await this.alarms.setBy(dueAt);
  }

  /**
   * Tries again each push to a device that is due (deliver), to a device
   * of the user's still, and a notification only while the user has not
   * read its line, as a read takes it back, with the badge as it is now.
   * Each row is taken before its try, which leaves a new one should it be
   * refused again: a try lost with the object is lost, as a first one is,
   * rather than kept twice. When the next left is due.
   */
  private async retryPushes(userId: string): Promise<Date | undefined> {
    const due = this.db
      .delete(pushRetries)
      .where(lte(pushRetries.dueAt, new Date()))
      .returning()
      .all();
    if (due.length > 0) {
      const devices = await devicesOf(this.env.DB, userId);
      const tokens = new Set(devices.map(({ token }) => token));
      await Promise.all(
        due.map(async ({ platform, push, sandbox, token, tries }) => {
          if (!(tokens.has(token) && this.owed(push))) {
            return;
          }
          const device: Device =
            platform === "apns"
              ? { platform, sandbox, token }
              : { platform, token };
          const now =
            push.kind === "alert"
              ? {
                  ...push,
                  recipient: { ...push.recipient, badge: this.badge() },
                }
              : push;
          await this.deliver(device, now, tries + 1);
        })
      );
    }
    const next = this.db
      .select({ at: min(pushRetries.dueAt) })
      .from(pushRetries)
      .get();
    return next?.at ?? undefined;
  }

  /**
   * Whether a push is still owed to the user's devices: a chat line's
   * notification only while the line is among those notified and not yet
   * read (chat_notified).
   */
  private owed(push: Push): boolean {
    if (push.kind !== "alert" || push.alert.line === undefined) {
      return true;
    }
    const { groupId, line, threadId } = push.alert;
    const notified = this.db
      .select({ firstSeq: chatNotified.firstSeq })
      .from(chatNotified)
      .where(
        and(
          eq(chatNotified.groupId, groupId),
          eq(chatNotified.threadId, threadId)
        )
      )
      .get();
    return notified !== undefined && notified.firstSeq <= line.seq;
  }

  /**
   * The app icon's badge: the unread lines that count in every chat of
   * every group, as what notifies (spec/chat.md, Unread lines).
   */
  private badge(): number {
    const muted = new Set(
      this.db
        .select({ groupId: chatMutes.groupId, threadId: chatMutes.threadId })
        .from(chatMutes)
        .where(eq(chatMutes.muted, true))
        .all()
        .map(({ groupId, threadId }) => `${groupId}\n${threadId}`)
    );
    const whenMuted = this.whenMuted();
    let total = 0;
    for (const row of this.db.select().from(unreadCounts).all()) {
      total += notifyingCount(
        row,
        muted.has(`${row.groupId}\n${row.threadId}`),
        whenMuted
      );
    }
    return total;
  }

  private storeUnread(
    groupId: string,
    threadId: string,
    { count, mentions, shifts }: Unread,
    groupCursor: number
  ): void {
    const changed = this.ctx.storage.transactionSync(() => {
      if (!this.hasPlace(groupId)) {
        return undefined;
      }
      const stored = this.db
        .select({
          count: unreadCounts.count,
          groupCursor: unreadCounts.groupCursor,
          mentions: unreadCounts.mentions,
          shifts: unreadCounts.shifts,
        })
        .from(unreadCounts)
        .where(
          and(
            eq(unreadCounts.groupId, groupId),
            eq(unreadCounts.threadId, threadId)
          )
        )
        .get();
      // One counted no later than the count kept says nothing new.
      if (stored !== undefined && stored.groupCursor >= groupCursor) {
        return undefined;
      }
      // The same count, newer: kept as newer, so an older one arriving
      // after it changes nothing, but the devices hear nothing.
      if (
        stored?.count === count &&
        stored.mentions === mentions &&
        stored.shifts === shifts
      ) {
        this.db
          .update(unreadCounts)
          .set({ groupCursor })
          .where(
            and(
              eq(unreadCounts.groupId, groupId),
              eq(unreadCounts.threadId, threadId)
            )
          )
          .run();
        return undefined;
      }
      const row = {
        count,
        cursor: this.nextCursor(),
        groupCursor,
        groupId,
        mentions,
        shifts,
        threadId,
      };
      return this.db
        .insert(unreadCounts)
        .values(row)
        .onConflictDoUpdate({
          set: { count, cursor: row.cursor, groupCursor, mentions, shifts },
          target: [unreadCounts.groupId, unreadCounts.threadId],
        })
        .returning()
        .get();
    });
    if (changed !== undefined) {
      broadcastChanges(this.ctx, [unreadCountChange(changed)]);
    }
  }

  /**
   * Pushes each of the user's groups what changed for it since it last
   * took a push. Run by the DO's alarm. A group that could not be reached
   * keeps its cursor and gets the values on a later round, without holding
   * back the groups after it; they carry their clocks, so one taken twice
   * changes nothing.
   *
   * The runtime's own retries of an alarm that throws stop after a few,
   * which would leave the values waiting for the user's next change, so
   * the alarm comes back for a failed group itself, each group waiting by
   * its own failures. A change made while it runs has set the next alarm
   * already, which is kept when earlier. The user's own photos noted as
   * going are deleted first, and come back so should storage fail; then
   * the calendars passed on go to their new owners (tellPassed); the
   * pushes to their devices that are due are tried again last, and it
   * comes back for those left.
   */
  async alarm(run: AlarmInvocationInfo): Promise<void> {
    await this.alarms.begin(run);
    const userId = this.ctx.id.name;
    if (userId === undefined) {
      return;
    }
    const retries: number[] = [];
    const photosWait = await this.deleteGoingPhotos(userId);
    if (photosWait !== undefined) {
      retries.push(photosWait);
    }
    const passesWait = await this.tellPassed();
    if (passesWait !== undefined) {
      retries.push(passesWait);
    }
    const head = this.head();
    const groups = this.db
      .select()
      .from(memberships)
      .where(isNull(memberships.leftAt))
      .all();
    for (const { groupId, joinedAt, pushedCursor } of groups) {
      let whole: string[] = [];
      try {
        const push = this.pushAfter(groupId, pushedCursor);
        ({ whole } = push);
        // oxlint-disable-next-line no-await-in-loop -- one group at a time
        await this.pushTo(groupId, userId, push);
      } catch (error) {
        console.error({
          error: errorFields(error),
          groupId,
          message: "Pushing to a group failed",
          userId,
        });
        const wait = this.pushFailed(groupId);
        if (wait !== undefined) {
          retries.push(wait);
        }
        continue;
      }
      this.pushSucceeded(groupId);
      this.ctx.storage.transactionSync(() => {
        // Only as of the joining it was pushed for: one since, as it went,
        // starts again.
        this.db
          .update(memberships)
          .set({ pushedCursor: head })
          .where(
            and(
              eq(memberships.groupId, groupId),
              eq(memberships.joinedAt, joinedAt)
            )
          )
          .run();
        // A calendar shown since it went is still to go.
        this.db
          .delete(calendarPushes)
          .where(
            and(
              eq(calendarPushes.groupId, groupId),
              inArray(calendarPushes.calendarId, whole)
            )
          )
          .run();
      });
    }
    // After the groups, which a push service slow to answer would hold up.
    const pushesDue = await this.retryPushes(userId);
    if (pushesDue !== undefined) {
      retries.push(pushesDue.getTime() - Date.now());
    }
    if (retries.length > 0) {
      await this.alarms.setBy(Date.now() + Math.min(...retries));
    }
  }

  /**
   * Counts a failed push to the group: how long to wait before trying it
   * again, or undefined once it has failed too many times in a row.
   */
  private pushFailed(groupId: string): number | undefined {
    const failures = countFailure(
      this.ctx.storage.kv,
      pushFailuresKey(groupId)
    );
    if (failures > PUSH_RETRIES_MOST) {
      return undefined;
    }
    return retryWait(failures, PUSH_RETRY_FIRST_MS, PUSH_RETRY_MOST_MS);
  }

  private pushSucceeded(groupId: string): void {
    const { kv } = this.ctx.storage;
    if (kv.get(pushFailuresKey(groupId)) !== undefined) {
      kv.delete(pushFailuresKey(groupId));
    }
  }

  private schedulePush(): void {
    this.alarms.set(Date.now());
  }

  /**
   * Every kind of value the user owns, in one list so catch-up and the
   * pushes to groups cover the same ones. Groups see the value, days,
   * patterns, their order and orders of the calendars they are shown, and no others'
   * (spec/sync-protocol.md, Group projection).
   */
  private logs(): SyncedLog[] {
    const { db } = this;
    return [
      {
        after: (cursor, shownOf) =>
          db
            .select()
            .from(dayFields)
            .where(
              and(
                gt(dayFields.cursor, cursor),
                // Only the fields groups see, named there; memos and
                // people, and any field not named, stay with their owner.
                shownOf === undefined
                  ? undefined
                  : and(
                      eq(dayFields.calendarId, shownOf),
                      inArray(dayFields.field, SHARED_DAY_FIELDS)
                    )
              )
            )
            .all()
            .map(shownOf === undefined ? dayChange : sharedDayChange),
        shared: "calendar",
      },
      {
        after: (cursor, shownOf) =>
          db
            .select()
            .from(patterns)
            .where(
              and(
                gt(patterns.cursor, cursor),
                shownOf === undefined
                  ? undefined
                  : eq(patterns.calendarId, shownOf)
              )
            )
            .all()
            .map(patternChange),
        shared: "calendar",
      },
      {
        after: (cursor, shownOf) =>
          db
            .select()
            .from(patternOrder)
            .where(
              and(
                gt(patternOrder.cursor, cursor),
                shownOf === undefined
                  ? undefined
                  : eq(patternOrder.calendarId, shownOf)
              )
            )
            .all()
            .map(orderChange),
        shared: "calendar",
      },
      {
        after: (cursor, shownOf) =>
          db
            .select()
            .from(repeatOrders)
            .where(
              and(
                gt(repeatOrders.cursor, cursor),
                shownOf === undefined
                  ? undefined
                  : eq(repeatOrders.calendarId, shownOf)
              )
            )
            .all()
            .map(repeatOrdersChange),
        shared: "calendar",
      },
      {
        after: (cursor, shownOf) =>
          db
            .select()
            .from(calendars)
            .where(
              and(
                gt(calendars.cursor, cursor),
                shownOf === undefined ? undefined : eq(calendars.id, shownOf)
              )
            )
            .all()
            .map(shownOf === undefined ? calendarChange : sharedCalendarChange),
        shared: "calendar",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(calendarOrder)
            .where(gt(calendarOrder.cursor, cursor))
            .all()
            .map(calendarOrderChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(calendarShares)
            .where(gt(calendarShares.cursor, cursor))
            .all()
            .map(calendarSharesChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(hiddenCalendars)
            .where(gt(hiddenCalendars.cursor, cursor))
            .all()
            .map(hiddenCalendarsChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(coworkers)
            .where(gt(coworkers.cursor, cursor))
            .all()
            .map(coworkerChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(coworkerOrder)
            .where(gt(coworkerOrder.cursor, cursor))
            .all()
            .map(coworkerOrderChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(preferences)
            .where(gt(preferences.cursor, cursor))
            .all()
            .map(preferenceChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(memberships)
            .where(gt(memberships.cursor, cursor))
            .all()
            .map(membershipChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(unreadCounts)
            .where(gt(unreadCounts.cursor, cursor))
            .all()
            .map(unreadCountChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(blocks)
            .where(gt(blocks.cursor, cursor))
            .all()
            .map(blockChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(chatMutes)
            .where(gt(chatMutes.cursor, cursor))
            .all()
            .map(chatMuteChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(chatSettings)
            .where(gt(chatSettings.cursor, cursor))
            .all()
            .map(chatSettingsChange),
        shared: "none",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(profile)
            .where(gt(profile.cursor, cursor))
            .all()
            .map(profileChange),
        // The groups show it unless the user gave one a name of its own.
        shared: "account",
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(entryFinished)
            .where(gt(entryFinished.cursor, cursor))
            .all()
            .map(entryFinishedChange),
        // The groups say what the days before it changed.
        shared: "account",
      },
    ];
  }

  /**
   * The newest cursor the user's log has given out, 0 before any: kept in
   * a row of its own, not read off the values, which leaving a group takes
   * some of away.
   */
  private head(): number {
    return (
      this.db.select({ cursor: logHead.cursor }).from(logHead).get()?.cursor ??
      0
    );
  }

  /**
   * Gives out the cursor after the newest, for a value written now, in
   * the write's transaction: the only way to a new cursor. One a write
   * then does not use is a gap, which devices, taking the newest, pass.
   */
  private nextCursor(): number {
    const cursor = this.head() + 1;
    this.db
      .insert(logHead)
      .values({ cursor, id: 1 })
      .onConflictDoUpdate({ set: { cursor }, target: logHead.id })
      .run();
    return cursor;
  }

  /** Every value changed after `cursor`, in cursor order. */
  private changesAfter(cursor: number): Change[] {
    return byCursor(this.logs().flatMap(({ after }) => after(cursor)));
  }

  /**
   * What a group that took everything up to `pushedCursor` is to be
   * pushed (spec/sync-protocol.md, Group projection): where the calendars
   * passed on since went, which calendars it
   * is shown, then what changed since of them, and of the account's
   * profile and finish of entering, in cursor order. Of a calendar it was
   * not shown before, and of each on joining, all there is. Nothing when
   * nothing of it changed.
   */
  private pushAfter(groupId: string, pushedCursor: number): GroupPush {
    const { calendarIds, change } = shownTo(this.db, groupId);
    const unpushed = new Set(
      this.db
        .select({ calendarId: calendarPushes.calendarId })
        .from(calendarPushes)
        .where(eq(calendarPushes.groupId, groupId))
        .all()
        .map(({ calendarId }) => calendarId)
    );
    const whole =
      pushedCursor === 0
        ? calendarIds
        : calendarIds.filter((id) => unpushed.has(id));
    const values = this.logs().flatMap(({ after, shared }) => {
      if (shared === "calendar") {
        return calendarIds.flatMap((id) =>
          after(whole.includes(id) ? 0 : pushedCursor, id)
        );
      }
      return shared === "account" ? after(pushedCursor) : [];
    });
    // Those passed on go first, while the group still shows them, for it to
    // keep where they went; a group joined since never had them.
    const passed =
      pushedCursor === 0
        ? []
        : this.db
            .select()
            .from(calendars)
            .where(
              and(
                gt(calendars.cursor, pushedCursor),
                isNotNull(calendars.movedToUser)
              )
            )
            .all()
            .map(calendarChange);
    const changes =
      values.length === 0 && change.cursor <= BigInt(pushedCursor)
        ? []
        : [...passed, change, ...byCursor(values)];
    return { changes, whole };
  }

  /**
   * The push's changes sent to the group in order, with the calendars it
   * brings whole, whose values the group takes as what the user has rather
   * than what they changed (spec/chat.md, Shifts changed).
   */
  private async pushTo(
    groupId: string,
    userId: string,
    { changes, whole }: GroupPush
  ): Promise<void> {
    const group = this.env.GROUPS.getByName(groupId);
    // The usual photo goes into the group's photos before the group hears
    // of it, so its members can read it at once.
    for (const { kind } of changes) {
      if (kind.case === "profile" && kind.value.photoId !== "") {
        // oxlint-disable-next-line no-await-in-loop -- one at most a push
        await sharePersonPhoto(this.env, userId, kind.value.photoId, groupId);
      }
    }
    for (let at = 0; at < changes.length; at += VALUES_PER_PUSH) {
      const pushed = toBinary(
        ChangesSchema,
        create(ChangesSchema, {
          changes: changes.slice(at, at + VALUES_PER_PUSH),
        })
      );
      // oxlint-disable-next-line no-await-in-loop -- in order, to one group
      await group.takeMemberShifts(userId, pushed, whole);
    }
  }

  /** The user's own socket, forwarded once the Worker has checked them. */
  fetch(request: Request): Response {
    return acceptSyncSocket(this.ctx, request);
  }

  webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): void {
    handleSyncMessage(ws, message, {
      calendarEdits: (socket, edits) => {
        this.takeCalendarEdits(socket, edits);
      },
      coworkerEdits: (socket, edits) => {
        this.takeCoworkerEdits(socket, edits);
      },
      dayEdits: (socket, edits) => {
        this.takeDayEdits(socket, edits);
      },
      entryFinished: (socket, edit) => {
        this.takeEntryFinished(socket, edit);
      },
      patternEdits: (socket, edits) => {
        this.takePatternEdits(socket, edits);
      },
      preferenceEdits: (socket, edits) => {
        this.takePreferenceEdits(socket, edits);
      },
      repeatOrdersEdits: (socket, edits) => {
        this.takeRepeatOrdersEdits(socket, edits);
      },
      welcome: (socket, hello) => {
        welcome(socket, hello, this.head(), (after) =>
          this.changesAfter(after)
        );
      },
    });
  }

  /**
   * Takes a frame of edits in one transaction, each change given the next
   * cursor; sends what changed to every device of the user, then
   * acknowledges every edit to the sender. An edit may change nothing, one value, or several
   * (an order and the days it takes back), each taking its cursor from
   * `nextCursor`. A frame with a clock too far past the server's time is
   * refused whole, so the device corrects its clock and sends the edits
   * again.
   */
  private takeEdits<Edit extends { opId: string }>(
    ws: WebSocket,
    edits: Edit[],
    clockOf: (edit: Edit) => Hlc | undefined,
    apply: (
      edit: Edit,
      nextCursor: () => number
    ) => Change | Change[] | undefined
  ): void {
    if (refusesEdits(ws, edits.length, edits.map(clockOf))) {
      return;
    }
    const changed = this.ctx.storage.transactionSync(() => {
      const changes: Change[] = [];
      for (const edit of edits) {
        changes.push(...[apply(edit, () => this.nextCursor()) ?? []].flat());
      }
      return changes;
    });
    if (changed.length > 0) {
      this.schedulePush();
    }
    broadcastChanges(this.ctx, changed);
    // After the changes, so the sender has the server's value by the time
    // its edits leave the outbox (spec/sync-protocol.md, Outbox).
    send(ws, {
      case: "acked",
      value: { opIds: edits.map(({ opId }) => opId) },
    });
  }

  /** The owner's day edits (takeDay). */
  private takeDayEdits(ws: WebSocket, { edits }: DayEdits): void {
    this.takeEdits(ws, edits, ({ value }) => value?.hlc, takeDay(this.db));
  }

  /** The owner's pattern edits, taken as their days are. */
  private takePatternEdits(ws: WebSocket, { edits }: PatternEdits): void {
    this.takeEdits(
      ws,
      edits,
      ({ kind }) => kind.value?.hlc,
      takePattern(this.db)
    );
  }

  /** The owner's repeating orders, each edit one whole timeline. */
  private takeRepeatOrdersEdits(
    ws: WebSocket,
    { edits }: RepeatOrdersEdits
  ): void {
    this.takeEdits(ws, edits, ({ orders }) => orders?.hlc, takeOrders(this.db));
  }

  /**
   * An editor's edits of one of the user's calendars, as `groupId`, where
   * they are `editor`, passes them on (spec/sync-protocol.md, Editors):
   * taken as the user's own, sent to their devices and pushed to their
   * groups alike. What they changed as that group is pushed it,
   * pochical.v1.Changes' bytes, for it to show before its push comes; null
   * when they may not edit it there.
   */
  takeEditorEdits(
    groupId: string,
    editor: { joinedAtMs: number; userId: string },
    sent: Uint8Array
  ): Uint8Array | null {
    const edits = fromBinary(EditorEditsSchema, sent);
    const { calendarId } = edits;
    if (!(
      this.isMember(groupId) &&
      editorMayEdit(this.db, groupId, calendarId, editor)
    )) {
      return null;
    }
    const before = this.head();
    this.ctx.storage.transactionSync(() => {
      applyEditorEdits(this.db, editor.userId, edits, () => this.nextCursor());
    });
    const changed = this.changesAfter(before);
    if (changed.length > 0) {
      this.schedulePush();
    }
    broadcastChanges(this.ctx, changed);
    const changes = byCursor(
      this.logs().flatMap(({ after, shared }) =>
        shared === "calendar" ? after(before, calendarId) : []
      )
    );
    return toBinary(ChangesSchema, create(ChangesSchema, { changes }));
  }

  /**
   * The owner's calendars, each taken as a pattern is, their order, those
   * kept off their home, and which a group is shown; of a group the user is not in, the last is
   * only acknowledged (spec/sync-protocol.md, Calendars).
   */
  private takeCalendarEdits(ws: WebSocket, { edits }: CalendarEdits): void {
    this.takeEdits(
      ws,
      edits,
      ({ kind }) => kind.value?.hlc,
      ({ kind }, nextCursor) => {
        if (kind.case === "calendar") {
          return applyCalendar(this.db, kind.value, nextCursor);
        }
        if (kind.case === "order") {
          return applyCalendarOrder(this.db, kind.value, nextCursor);
        }
        if (kind.case === "shares" && this.isMember(kind.value.groupId)) {
          return applyCalendarShares(this.db, kind.value, nextCursor);
        }
        if (kind.case === "hidden") {
          return applyHiddenCalendars(this.db, kind.value, nextCursor);
        }
        return undefined;
      }
    );
  }

  /** The owner's coworker edits, taken as their patterns are. */
  private takeCoworkerEdits(ws: WebSocket, { edits }: CoworkerEdits): void {
    this.takeEdits(
      ws,
      edits,
      ({ kind }) => kind.value?.hlc,
      ({ kind }, nextCursor) => {
        if (kind.case === "coworker") {
          return applyCoworker(this.db, kind.value, nextCursor);
        }
        if (kind.case === "order") {
          return applyCoworkerOrder(this.db, kind.value, nextCursor);
        }
        return undefined;
      }
    );
  }

  /** The owner finished entering their days (takeFinish). */
  private takeEntryFinished(ws: WebSocket, edit: EntryFinishedEdit): void {
    this.takeEdits(ws, [edit], () => undefined, takeFinish(this.db));
  }

  /** The owner's preferences, taken as their coworkers are. */
  private takePreferenceEdits(ws: WebSocket, { edits }: PreferenceEdits): void {
    this.takeEdits(
      ws,
      edits,
      ({ value }) => value?.hlc,
      ({ value }, nextCursor) =>
        value === undefined
          ? undefined
          : applyPreference(this.db, value, nextCursor)
    );
  }
}
