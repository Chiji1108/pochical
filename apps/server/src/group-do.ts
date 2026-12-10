import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { chatPlaces, chatRules } from "@pochical/design/chat";
import type { ChatPlaceKind, ChatPlaceRules } from "@pochical/design/chat";
import { GROUP_MAX_MEMBERS, syncLimits } from "@pochical/design/limits";
import { DurableObject } from "cloudflare:workers";
import { and, asc, count, eq, gt, isNull, lte, min } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";

import { Alarm } from "./alarm";
import { deleteGroupOrphans, groupReferences } from "./bucket-audit";
import type { GroupReferences, Orphan, OwnerCleanup } from "./bucket-audit";
import type { Joinings, PassRefusal } from "./calendar-passing";
import { calendarName, calendarOf, mayEdit } from "./calendars";
import type { Notice } from "./chat-content";
import { mentions } from "./chat-links";
import { clocksOf, opIdsOf } from "./editor-edits";
import {
  CalendarEditorsSchema,
  ChangeSchema,
  ChangesSchema,
  EditorEditsSchema,
  RefusedSend_Reason,
  ServerError_Code,
  TypingSchema,
} from "./gen/pochical/v1/sync_pb";
import type {
  CalendarShare,
  Change,
  ChatEdit,
  ChatEdits,
  ChatLine,
  EditorEdits,
  Profile as UsualProfile,
  RefusedSendSchema,
} from "./gen/pochical/v1/sync_pb";
import {
  addPreview,
  answeredChanges,
  atLine,
  chatChangesAfter,
  chatHead,
  chatPage,
  shiftsPage,
  endAlertOf,
  alertOf,
  eraseMemberChat,
  GROUP_THREAD,
  blockersOf,
  latestPageAfter,
  mayRead,
  moveReadMark,
  NO_AUTHOR,
  otherIn,
  ownerChangeAlertOf,
  pageToRead,
  photosPage,
  seenBy,
  takeChatEdit,
  readMarkOf,
  unreadCount,
  reportContext,
  wordsOf,
  setMemberBlocks,
  readerView,
  writeNotice,
} from "./group-chat";
import migrations from "./group-do-migrations/migrations.js";
import {
  chatLines,
  chatRecalls,
  endNoticeOutbox,
  logHead,
  memberCalendars,
  memberDays,
  memberPatternOrders,
  memberPatterns,
  memberRepeatOrders,
  members,
  membershipOutbox,
  profile,
  supportSlackLines,
} from "./group-do-schema";
import type { ShownCalendar, ShownEditors } from "./group-do-schema";
import { endNoticeAt, isToldAnew } from "./group-end";
import { markColumns, markOfRow, sameMark } from "./group-marks";
import type { MarkValue } from "./group-marks";
import {
  forgetUnshown,
  markStalePhotos,
  notePhoto,
  noteSharedPhoto,
  oldestStalePhoto,
  photosTakingBack,
  settleSwept,
  settleTakenBack,
  showOwnPhoto,
} from "./group-photos";
import type { PhotoNote } from "./group-photos";
import {
  hideMemberCalendar,
  memberCalendarChange,
  memberCalendarOf,
  memberDayChange,
  memberPatternChange,
  memberPatternOrderChange,
  memberRepeatOrdersChange,
  passMemberCalendar,
  shownBy,
  takeMemberCalendar,
  takeMemberDay,
  takeMemberPattern,
  takeMemberPatternOrder,
  takeMemberRepeatOrders,
} from "./group-shifts";
import { dropInviteCode } from "./invite-codes";
import { linkPreview } from "./link-preview";
import { errorFields } from "./log";
import {
  cancelCard,
  cancelCardsOf,
  cardAt,
  eraseCardNames,
  sayChanged,
  settleChanged,
  writeProposal,
} from "./owner-changes";
import {
  copyPersonPhoto,
  CREATE_ONLY,
  deleteGroupPhotos,
  deletePhotosUnder,
  photoKey,
  smallKey,
} from "./photos";
import type { Alert } from "./push";
import { overLimit } from "./rate-limits";
import { bucketRetryWait, countFailure, retryWait } from "./retry-wait";
import {
  forgetKept,
  keepBefore,
  shiftsDue,
  writeSettledLines,
  writeShiftsLines,
} from "./shift-changes";
import { supportPlace } from "./support-lines";
import { relaySupport, supportPage } from "./support-place";
import {
  acceptSyncSocket,
  answerKeepalive,
  broadcastChanges,
  rejectAndClose,
  send,
  byCursor,
  closeSessionSockets,
  closeToRetry,
  closeUserSockets,
  handleSyncMessage,
  refusesEdits,
  relayTyping,
  welcome,
} from "./sync-socket";
import type { MembershipNews } from "./user-do";

/** What the group shows of itself to members and to invite links. */
export type GroupProfile = {
  name: string;
  mark: MarkValue;
};

/**
 * Someone joining the group: their usual name, and a name of their own for
 * it if they gave one (spec/sync-protocol.md, Profile).
 */
export type NewMember = {
  userId: string;
  usualName: string;
  ownName: string | null;
  // Their usual photo, already in the group's photos; empty for none.
  usualPhoto: string;
};

/** The app's words for the chat with Pochical's people, as a title. */
const SUPPORT_TITLE = "SUPPORT_TITLE";

/** The name Pochical's people answer under, as the app's own. */
const POCHICAL_NAME = "ポチカル";

/** How a member appears: their own name for the group, else their usual one. */
const shownName = (ownName: string | null, usualName: string, before = "") =>
  ownName ?? (usualName === "" ? before : usualName);

/** A member in one of the place's chats, as who is told what is kept by. */
const readerKey = (threadId: string, userId: string): string =>
  `${threadId}\n${userId}`;

// After telling a user's DO of their membership fails, the alarm tells it
// again after this long, twice as long each time it fails in a row, up to
// the most; it never stops, as the two must come to agree.
export const NEWS_RETRY_FIRST_MS = 10_000;
const NEWS_RETRY_MOST_MS = 3_600_000;

// How many sweeps of the photos have failed at storage in a row, in the
// DO's storage; the alarm sweeps again after bucketRetryWait.
const SWEEP_FAILURES = "photoSweepFailures";

// How many times the group's ending has failed in a row, kept the same
// way; the alarm ends it again after bucketRetryWait.
const END_FAILURES = "endFailures";

/**
 * How a join went: in now, in already, kept out of a full group, or of
 * one not set up (gone as its last member's account was).
 */
type JoinResult = "added" | "already" | "full" | "gone";

/**
 * A reader's notification of a new line, and whether it mentions them or
 * is a member's shifts changed, which a chat turned off may give too.
 */
type LineAlert = {
  alert: Alert;
  mentioned: boolean;
  shifts?: boolean;
  // Of shifts changed, the calendar, `ownerId` empty for the reader's own.
  calendar?: { calendarId: string; ownerId: string };
};

type ProfileRow = typeof profile.$inferSelect;
type MemberRow = typeof members.$inferSelect;

const profileChange = (row: ProfileRow): Change =>
  create(ChangeSchema, {
    cursor: BigInt(row.cursor),
    kind: {
      case: "groupProfile",
      value: {
        endsAtMs: BigInt(row.endsAt?.getTime() ?? 0),
        mark: markOfRow(row),
        name: row.name,
      },
    },
  });

/** What a member out of the group leaves of what they showed it. */
const NOTHING_SHOWN = {
  ownPhoto: null,
  shownCalendars: null,
  shownCursor: 0,
  usualPhoto: "",
};

/** Of the calendars a member shows, what their Member says, to compare. */
const saidOf = (calendars: ShownCalendar[]): string =>
  JSON.stringify(calendars.map(({ editors, id }) => ({ editors, id })));

/** A calendar's editors as a Member says them. */
const editorsOf = ({ everyone, people }: ShownEditors) =>
  create(CalendarEditorsSchema, {
    everyone,
    people: people.map(({ joinedAt, userId }) => ({
      joinedAtMs: BigInt(joinedAt),
      userId,
    })),
  });

const memberChange = ({
  cursor,
  deleted,
  displayName,
  joinedAt,
  leftAt,
  markFill,
  markStyle,
  ownName,
  ownPhoto,
  removedBy,
  shownCalendars,
  userId,
  usualPhoto,
}: MemberRow): Change =>
  create(ChangeSchema, {
    cursor: BigInt(cursor),
    kind: {
      case: "member",
      value: {
        deleted,
        displayName,
        joinedAtMs: BigInt(joinedAt.getTime()),
        left: leftAt !== null,
        markLook:
          markStyle === "" ? undefined : { fill: markFill, style: markStyle },
        ownName: ownName !== null,
        ownPhoto: ownPhoto !== null,
        photoId: ownPhoto ?? usualPhoto,
        removedBy: removedBy ?? "",
        shownCalendars:
          shownCalendars === null
            ? undefined
            : { ids: shownCalendars.map(({ id }) => id) },
        editedCalendars: (shownCalendars ?? []).flatMap(({ editors, id }) =>
          editors === undefined
            ? []
            : [{ calendarId: id, editors: editorsOf(editors) }]
        ),
        userId,
      },
    },
  });

/** Someone in the group now: their row, not left. */
const inGroup = (userId?: string) =>
  and(
    isNull(members.leftAt),
    userId === undefined ? undefined : eq(members.userId, userId)
  );

/** One kind of value the group keeps, as GroupDO.logs lists them. */
type MemberLog = {
  after: (cursor: number) => Change[];
};

/** One Durable Object per group, named by the group's id. */
type RefusedSendInit = MessageInitShape<typeof RefusedSendSchema>;

/** Who took a member out: themselves, another member, or Pochical. */
type Leaving = { self: true } | { member: string } | { pochical: true };

/** The group's line saying how a member came to leave it. */
const noticeOf = (userId: string, by: Leaving): Notice => {
  if ("member" in by) {
    return { kind: "removed", subjectId: userId };
  }
  return "pochical" in by ? { kind: "removedByPochical" } : { kind: "left" };
};

export class GroupDO extends DurableObject<Env> {
  private readonly db: DrizzleSqliteDODatabase;
  private readonly alarms: Alarm;
  // The writes to R2 of photos noted and not stored yet: the sweep waits
  // on those running as it marks photos going before it deletes them, so
  // none lands after the delete. Each is added in the turn its note is
  // written.
  private readonly storing = new Set<Promise<unknown>>();
  /** Each socket's editor's edits being passed on, the last of them. */
  private readonly passing = new WeakMap<WebSocket, Promise<void>>();
  /** The last of the changes of owner asked for, each taken in its turn. */
  private ownerChanges: Promise<unknown> = Promise.resolve();
  // Set while the group is erased: no photo is noted meanwhile, so none is
  // stored after its photos are deleted.
  private erasing = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = drizzle(ctx.storage);
    this.alarms = new Alarm(ctx.storage);
    answerKeepalive(ctx);
    // Nothing reaches the group before its tables are up to date.
    void ctx.blockConcurrencyWhile(async () => {
      await migrate(this.db, migrations);
    });
  }

  /** What the group names in the photos bucket, for its audit. */
  bucketReferences(): GroupReferences {
    return groupReferences(this.db);
  }

  /**
   * The orphans the audit found under the group deleted from the photos
   * bucket, each judged again first (deleteGroupOrphans). Nothing else
   * reaches the group meanwhile: an upload or a copy of one of their ids
   * would find it still stored, store nothing, and lose it as R2 deletes.
   */
  async deleteOrphanPhotos(orphans: Orphan[]): Promise<OwnerCleanup> {
    return await this.ctx.blockConcurrencyWhile(async () => {
      const cleanup = await deleteGroupOrphans(
        this.db,
        this.env.PHOTOS,
        this.ctx.id.name ?? "",
        orphans
      );
      // The sweep notes taken back the sent ones it took, or deletes them
      // again should R2 have refused.
      this.sweepIf(photosTakingBack(this.db).length > 0);
      return cleanup;
    });
  }

  /** The group's name and mark, or null before the group is set up. */
  getProfile(): GroupProfile | null {
    const row = this.db.select().from(profile).get();
    return row === undefined ? null : { mark: markOfRow(row), name: row.name };
  }

  /** When the group ends, in ms since the epoch, or null for no end. */
  endsAt(): number | null {
    return (
      this.db
        .select({ endsAt: profile.endsAt })
        .from(profile)
        .get()
        ?.endsAt?.getTime() ?? null
    );
  }

  /**
   * Whether the group's end has come: from that moment it is gone to
   * everyone, whether or not its alarm has ended it yet, so nothing joins
   * or changes it while it goes (spec/sync-protocol.md, A group's end).
   */
  private hasEnded(): boolean {
    const endsAt = this.endsAt();
    return endsAt !== null && endsAt <= Date.now();
  }

  /**
   * What an invitation to the group shows `userId` before joining: its
   * name, mark and end, who is in it, and whether they are already, read
   * as one. Null for no group to join: not set up, or ended.
   */
  invitation(userId: string): {
    profile: GroupProfile;
    endsAt: number | null;
    members: { displayName: string; photoId: string }[];
    alreadyMember: boolean;
  } | null {
    const shown = this.getProfile();
    if (shown === null || this.hasEnded()) {
      return null;
    }
    return {
      alreadyMember: this.isMember(userId),
      endsAt: this.endsAt(),
      members: this.memberList(),
      profile: shown,
    };
  }

  /**
   * Sets the group up with its first member, and with its end if it is
   * made with one, said in the chat as setting it later is; and tells
   * their DO. False when it already is, so a group id is never set up
   * twice; what is still to be told is told again, and the alarm its end
   * needs set again.
   */
  async create(
    group: GroupProfile,
    creator: NewMember,
    endsAt: number | null = null
  ): Promise<boolean> {
    const made = this.getProfile() === null;
    if (made) {
      this.ctx.storage.transactionSync(() => {
        this.writeProfile(group);
        this.writeMember(creator);
        if (endsAt !== null) {
          this.writeEnd(endsAt, creator.userId);
        }
        this.queueNews(creator.userId, true);
      });
    }
    await this.setEndAlarm();
    await this.tellMemberships(creator.userId);
    return made;
  }

  /**
   * The group's end set, changed or taken away (null) by a member, said
   * in the chat. The same end again changes nothing. False, changing
   * nothing, for someone not in the group now, or a group whose end has
   * come: it is gone to them, however far its ending has got.
   */
  async setEnd(endsAt: number | null, by: string): Promise<boolean> {
    if (this.placeKind() !== "group" || !this.isMember(by)) {
      return false;
    }
    if (this.endsAt() !== endsAt) {
      const changes = this.ctx.storage.transactionSync(() =>
        this.writeEnd(endsAt, by)
      );
      broadcastChanges(this.ctx, changes);
    }
    await this.setEndAlarm();
    return true;
  }

  /**
   * The group's end at the next cursor, with when its chat is to say it
   * ends soon, and the chat's line of who set it: both, as changes.
   */
  private writeEnd(endsAt: number | null, by: string): Change[] {
    const noticeAt = endsAt === null ? null : endNoticeAt(endsAt, Date.now());
    // What is still owed of the end before goes: the new one is said anew.
    this.db.delete(endNoticeOutbox).run();
    const row = this.db
      .update(profile)
      .set({
        cursor: this.nextCursor(),
        endNoticeAt: noticeAt === null ? null : new Date(noticeAt),
        endsAt: endsAt === null ? null : new Date(endsAt),
      })
      .returning()
      .get();
    const notice = writeNotice(
      this.db,
      by,
      endsAt === null ? { kind: "endCleared" } : { endsAt, kind: "endSet" },
      this.nextCursor()
    );
    return row === undefined ? [notice] : [profileChange(row), notice];
  }

  /**
   * When the alarm is next due for the group's end, if it has one: for
   * its line before, the notifications of it still owed, or the end.
   */
  private endDue(): number | undefined {
    const row = this.db
      .select({ endNoticeAt: profile.endNoticeAt, endsAt: profile.endsAt })
      .from(profile)
      .get();
    const owed = this.db
      .select({ dueAt: min(endNoticeOutbox.dueAt) })
      .from(endNoticeOutbox)
      .get()?.dueAt;
    const dues = [row?.endNoticeAt ?? row?.endsAt, owed].flatMap((due) =>
      due === null || due === undefined ? [] : [due.getTime()]
    );
    return dues.length === 0 ? undefined : Math.min(...dues);
  }

  /** The alarm set to come by the group's end, or its notice before. */
  private async setEndAlarm(): Promise<void> {
    const due = this.endDue();
    if (due !== undefined) {
      await this.alarms.setBy(due);
    }
  }

  /**
   * What the group's end asks for by now: its chat's line that it ends
   * soon, once for each end set, with its notification to every member
   * not told already of an end no later (`isToldAnew`), or the end
   * itself (spec/sync-protocol.md, A group's end).
   * When the alarm is to come back for it: for what is still ahead, or
   * after `bucketRetryWait` for an ending that failed, which is then run
   * again whole.
   */
  private async takeEnd(): Promise<number | undefined> {
    const row = this.db.select().from(profile).get();
    if (row?.endsAt === null || row?.endsAt === undefined) {
      return undefined;
    }
    const endsAt = row.endsAt.getTime();
    if (endsAt <= Date.now()) {
      try {
        await this.end();
      } catch (error) {
        console.error({
          error: errorFields(error),
          groupId: this.ctx.id.name,
          message: "Ending a group failed",
        });
        return (
          Date.now() +
          bucketRetryWait(countFailure(this.ctx.storage.kv, END_FAILURES))
        );
      }
      return undefined;
    }
    if (row.endNoticeAt !== null && row.endNoticeAt.getTime() <= Date.now()) {
      const notice = this.ctx.storage.transactionSync(() => {
        this.db.update(profile).set({ endNoticeAt: null }).run();
        // Owed to each member not told of it already, from the line's own
        // transaction, so none is lost between the line and its telling.
        const now = Date.now();
        const owed = this.db
          .select({ toldEndsAt: members.toldEndsAt, userId: members.userId })
          .from(members)
          .where(inGroup())
          .all()
          .filter(({ toldEndsAt }) =>
            isToldAnew(endsAt, toldEndsAt?.getTime() ?? null, now)
          )
          .map(({ userId }) => ({
            dueAt: new Date(now),
            endsAt: new Date(endsAt),
            userId,
          }));
        if (owed.length > 0) {
          this.db.insert(endNoticeOutbox).values(owed).run();
        }
        return writeNotice(
          this.db,
          NO_AUTHOR,
          { endsAt, kind: "endsSoon" },
          this.nextCursor()
        );
      });
      broadcastChanges(this.ctx, [notice]);
    }
    await this.notifyEnd();
    return this.endDue();
  }

  /**
   * Notifies each member still owed it that the group ends soon, the one
   * notice that does: what it tells cannot be undone, and a member who
   * never opens the group would learn nothing. Told as a line that
   * mentions them is, so a chat turned off hears it too while mentions
   * notify; their count goes with it as it is, a notice being no line to
   * read. Owed until their DO has taken it: handed it to the push service
   * of each of their devices, or kept it to try again itself, or found
   * nothing to send (no device, or a chat off with mentions not
   * notifying). One not taken, by a DO that does not list the group yet
   * or could not read their devices or keep a try, is told again as
   * membership news is (`tellOwed`).
   */
  private async notifyEnd(): Promise<void> {
    const groupId = this.placeId();
    const owed = this.db
      .select()
      .from(endNoticeOutbox)
      .where(lte(endNoticeOutbox.dueAt, new Date()))
      .all();
    if (groupId === undefined || owed.length === 0) {
      return;
    }
    const group = { id: groupId, name: this.getProfile()?.name ?? "" };
    const cursor = this.head();
    await this.tellOwed(
      owed,
      async ({ userId, endsAt }) => {
        const taken = await this.env.USERS.getByName(userId).setUnread(
          groupId,
          GROUP_THREAD,
          unreadCount(this.db, userId, GROUP_THREAD),
          cursor,
          {
            alert: endAlertOf(group, endsAt.getTime()),
            mentioned: true,
            owed: true,
          }
        );
        // Their DO does not list the group yet, the news of their joining
        // still owed it: not taken, whichever of the two is told first.
        if (!taken) {
          throw new Error("Their own DO does not have them in the group yet");
        }
      },
      ({ userId, endsAt }, again) => {
        const told = and(
          eq(endNoticeOutbox.userId, userId),
          eq(endNoticeOutbox.endsAt, endsAt)
        );
        if (again === undefined) {
          this.ctx.storage.transactionSync(() => {
            // Told of it while it was still owed: not once a new end, or
            // their leaving, took it away as it went.
            const taken = this.db
              .delete(endNoticeOutbox)
              .where(told)
              .returning()
              .get();
            if (taken !== undefined) {
              this.db
                .update(members)
                .set({ toldEndsAt: endsAt })
                .where(eq(members.userId, userId))
                .run();
            }
          });
        } else {
          this.db.update(endNoticeOutbox).set(again).where(told).run();
        }
      },
      "Telling a member their group ends soon failed"
    );
  }

  /**
   * Tells each user's DO what the group owes it, `owed`, with `tell`,
   * and settles each row with `settle`: taken, or to be told `again`,
   * due twice as long after each time it fails in a row (retryWait), for
   * as long as it takes.
   */
  private async tellOwed<Owed extends { userId: string; failures: number }>(
    owed: Owed[],
    tell: (row: Owed) => Promise<void>,
    settle: (row: Owed, again?: { dueAt: Date; failures: number }) => void,
    message: string
  ): Promise<void> {
    await Promise.all(
      owed.map(async (row) => {
        try {
          await tell(row);
        } catch (error) {
          console.error({
            error: errorFields(error),
            groupId: this.ctx.id.name,
            message,
            userId: row.userId,
          });
          const failures = row.failures + 1;
          const wait = retryWait(
            failures,
            NEWS_RETRY_FIRST_MS,
            NEWS_RETRY_MOST_MS
          );
          settle(row, { dueAt: new Date(Date.now() + wait), failures });
          return;
        }
        settle(row);
      })
    );
  }

  /**
   * The group ended for everyone: each member's DO is to hear they are
   * out of it, as on leaving, so their devices drop it with what they
   * hold of it; its invitation goes, and the group goes whole (`erase`,
   * which keeps that news and goes on telling it). Each step can be run
   * again.
   */
  private async end(): Promise<void> {
    const groupId = this.ctx.id.name;
    if (groupId === undefined) {
      return;
    }
    this.ctx.storage.transactionSync(() => {
      // A cursor of its own, so the news is newer than any told before.
      this.nextCursor();
      for (const { userId } of this.memberList()) {
        this.queueNews(userId, false);
      }
    });
    await dropInviteCode(this.env.DB, groupId);
    await this.erase();
  }

  /**
   * Adds a member unless they are in already or the group is full, and
   * tells their DO. The object takes one call at a time, so two joins
   * cannot both take the last place.
   */
  async addMember(member: NewMember): Promise<JoinResult> {
    const result = this.admit(member);
    await this.tellMemberships(member.userId);
    return result;
  }

  private admit(member: NewMember): JoinResult {
    const { userId } = member;
    if (this.placeKind() !== "group" || this.hasEnded()) {
      return "gone";
    }
    if (this.isMember(userId)) {
      return "already";
    }
    if (this.memberCount() >= GROUP_MAX_MEMBERS) {
      return "full";
    }
    const joined = this.ctx.storage.transactionSync(() => {
      const written = this.writeMember(member);
      const notice = writeNotice(
        this.db,
        userId,
        { kind: "joined" },
        this.nextCursor()
      );
      // Lines from before they joined are not unread to them.
      const head = chatHead(this.db, GROUP_THREAD);
      const mark = moveReadMark(
        this.db,
        userId,
        GROUP_THREAD,
        head,
        this.nextCursor()
      );
      this.queueNews(userId, true);
      return mark ? [written, notice, mark] : [written, notice];
    });
    broadcastChanges(this.ctx, joined);
    return "added";
  }

  /** Everyone in the group as they appear in it, in the order they joined. */
  memberList(): { displayName: string; userId: string; photoId: string }[] {
    return this.db
      .select()
      .from(members)
      .where(inGroup())
      .orderBy(asc(members.joinedAt))
      .all()
      .map(({ displayName, userId, ownPhoto, usualPhoto }) => ({
        displayName,
        photoId: ownPhoto ?? usualPhoto,
        userId,
      }));
  }

  /**
   * Whether the photo is one the group shows to whoever holds its link:
   * its mark, or someone in it now.
   */
  showsPhoto(photoId: string): boolean {
    return (
      this.getProfile()?.mark.photoId === photoId ||
      this.memberList().some((member) => member.photoId === photoId)
    );
  }

  /**
   * The member's own name for the group from now on, or none to follow
   * their usual one again; false when they are not in it.
   */
  setDisplayName(userId: string, ownName: string | null): boolean {
    const changed = this.ctx.storage.transactionSync(() => {
      const known = this.db.select().from(members).where(inGroup(userId)).get();
      if (known === undefined) {
        return undefined;
      }
      return this.db
        .update(members)
        .set({
          cursor: this.nextCursor(),
          displayName: shownName(ownName, known.usualName, known.displayName),
          ownName,
        })
        .where(eq(members.userId, userId))
        .returning()
        .get();
    });
    if (changed === undefined) {
      return false;
    }
    broadcastChanges(this.ctx, [memberChange(changed)]);
    return true;
  }

  /**
   * The member's photo in the group from now on: their usual one, one of
   * the group's photos they uploaded and have not sent, or none (empty);
   * false when they are not in it or the photo is not theirs. The one it
   * replaces goes, unless something else in the group shows it.
   */
  setGroupPhoto(
    userId: string,
    photo: { usual: boolean; photoId: string }
  ): boolean {
    const ownPhoto = photo.usual ? null : photo.photoId;
    const changed = this.ctx.storage.transactionSync(() => {
      const known = this.db.select().from(members).where(inGroup(userId)).get();
      if (known === undefined) {
        return undefined;
      }
      if (
        ownPhoto !== null &&
        ownPhoto !== "" &&
        !showOwnPhoto(this.db, ownPhoto, userId)
      ) {
        return undefined;
      }
      const row = this.db
        .update(members)
        .set({ cursor: this.nextCursor(), ownPhoto })
        .where(eq(members.userId, userId))
        .returning()
        .get();
      return { gone: forgetUnshown(this.db, [known.ownPhoto]), row };
    });
    if (changed?.row === undefined) {
      return false;
    }
    this.sweepIf(changed.gone);
    broadcastChanges(this.ctx, [memberChange(changed.row)]);
    return true;
  }

  /**
   * Takes the member out: their row stays as left, at the next cursor, so
   * devices catching up hear of it, and their shifts go, and the photos the
   * group showed of them, as it hears of them no more. Their sockets here
   * close, and their DO is told. Leaving when not in it changes nothing
   * but telling what is still to be told. `by` is the member who took
   * them out, none when they left themselves.
   */
  async removeMember(userId: string, by?: string): Promise<void> {
    await this.ownerChangeInTurn(() =>
      this.takeOut(userId, by === undefined ? { self: true } : { member: by })
    );
    await this.tellMemberships(userId);
  }

  /**
   * Takes the member out as Pochical's people (spec/admin.md, ユーザー),
   * as a member takes another out, the group's line saying
   * 〇〇がグループから外されました. False, changing nothing, for someone not
   * in the group now.
   */
  async removeByPochical(userId: string): Promise<boolean> {
    const taken = await this.ownerChangeInTurn(() =>
      this.takeOut(userId, { pochical: true })
    );
    await this.tellMemberships(userId);
    return taken;
  }

  /**
   * A member's projected shifts gone as they leave, with the days kept
   * for their line of shifts changed, which is never written now.
   */
  private forgetShifts(userId: string): void {
    this.db.delete(memberDays).where(eq(memberDays.userId, userId)).run();
    this.db
      .delete(memberPatterns)
      .where(eq(memberPatterns.userId, userId))
      .run();
    this.db
      .delete(memberPatternOrders)
      .where(eq(memberPatternOrders.userId, userId))
      .run();
    this.db
      .delete(memberRepeatOrders)
      .where(eq(memberRepeatOrders.userId, userId))
      .run();
    // Where one passed on went stays, for who had it on their screens.
    this.db
      .delete(memberCalendars)
      .where(
        and(
          eq(memberCalendars.userId, userId),
          isNull(memberCalendars.movedToUser)
        )
      )
      .run();
    forgetKept(this.db, userId);
  }

  private takeOut(userId: string, by: Leaving): boolean {
    const left = this.ctx.storage.transactionSync(() => {
      const known = this.db.select().from(members).where(inGroup(userId)).get();
      if (known === undefined) {
        return undefined;
      }
      this.forgetShifts(userId);
      // Their sends are taken no more, so none is to be kept from coming.
      this.db.delete(chatRecalls).where(eq(chatRecalls.userId, userId)).run();
      // Nor are they owed word of an end that is theirs no more.
      this.db
        .delete(endNoticeOutbox)
        .where(eq(endNoticeOutbox.userId, userId))
        .run();
      const row = this.db
        .update(members)
        .set({
          cursor: this.nextCursor(),
          leftAt: new Date(),
          ...NOTHING_SHOWN,
          removedBy: "member" in by ? by.member : null,
        })
        .where(eq(members.userId, userId))
        .returning()
        .get();
      const notice = writeNotice(
        this.db,
        "member" in by ? by.member : userId,
        noticeOf(userId, by),
        this.nextCursor()
      );
      // The photos the group showed of them, unless it shows them still.
      const gone = forgetUnshown(this.db, [known.usualPhoto, known.ownPhoto]);
      this.queueNews(userId, false);
      const cards = cancelCardsOf(this.db, userId, () => this.nextCursor());
      return row === undefined ? undefined : { cards, gone, notice, row };
    });
    if (left === undefined) {
      return false;
    }
    this.sweepIf(left.gone);
    closeUserSockets(this.ctx, userId);
    broadcastChanges(this.ctx, [
      memberChange(left.row),
      left.notice,
      ...left.cards,
    ]);
    return true;
  }

  /** When each of `userIds` in the group joined it (Member.joined_at_ms). */
  joinings(userIds: string[]): Joinings {
    const here = this.hasEnded()
      ? []
      : this.db.select().from(members).where(inGroup()).all();
    return Object.fromEntries(
      here
        .filter(({ userId }) => userIds.includes(userId))
        .map(({ joinedAt, userId }) => [userId, joinedAt.getTime()])
    );
  }

  /**
   * Proposals, answers, leavings' passes and members going, each taken once
   * the one before has ended: a calendar on its way waits for its owner's
   * User DO, and nothing calls off its card, or forgets its owner,
   * meanwhile.
   */
  private async ownerChangeInTurn<T>(change: () => Promise<T> | T): Promise<T> {
    const before = this.ownerChanges;
    const taken = (async () => {
      await before;
      return await change();
    })();
    this.ownerChanges = Promise.allSettled([taken]);
    return await taken;
  }

  /**
   * A member's proposal that a calendar shown here changes its owner, its
   * card put in the chat and its confirmer notified; why not, when it
   * cannot (GroupService.ProposeOwnerChange).
   */
  async proposeOwnerChange(
    by: string,
    proposed: { calendarId: string; from: string; to: string }
  ): Promise<PassRefusal | null> {
    return await this.ownerChangeInTurn(
      async () => await this.takeProposal(by, proposed)
    );
  }

  private async takeProposal(
    by: string,
    proposed: { calendarId: string; from: string; to: string }
  ): Promise<PassRefusal | null> {
    const { calendarId, from, to } = proposed;
    if (from === to || (by !== from && by !== to)) {
      return "denied";
    }
    const isHere = () => this.isMember(from) && this.isMember(to);
    const groupId = this.ctx.id.name;
    if (groupId === undefined || !isHere()) {
      return "gone";
    }
    const refused = await this.env.USERS.getByName(from).refusesPass(
      groupId,
      calendarId
    );
    if (refused !== null) {
      return refused;
    }
    const asked = by === to;
    const name = calendarName(memberCalendarOf(this.db, from, calendarId));
    const said = this.ctx.storage.transactionSync(() =>
      isHere()
        ? writeProposal(
            this.db,
            { asked, calendarId, calendarName: name, from, to },
            () => this.nextCursor()
          )
        : undefined
    );
    if (said === undefined) {
      return "gone";
    }
    broadcastChanges(this.ctx, said);
    if (said.length > 0) {
      this.ctx.waitUntil(
        this.tellOwnerChange(
          asked ? from : to,
          by,
          asked ? "OWNER_ASKED" : "OWNER_OFFERED",
          [this.nameOf(by), name]
        )
      );
    }
    return null;
  }

  /**
   * A member's answer to a change of owner's card: confirmed by the one it
   * waits for, its calendar then passed on, or called off by either of the
   * two; why not, when it cannot (GroupService.AnswerOwnerChange).
   */
  async answerOwnerChange(
    by: string,
    seq: number,
    confirmed: boolean
  ): Promise<PassRefusal | "settled" | null> {
    return await this.ownerChangeInTurn(
      async () => await this.takeAnswer(by, seq, confirmed)
    );
  }

  private async takeAnswer(
    by: string,
    seq: number,
    confirmed: boolean
  ): Promise<PassRefusal | "settled" | null> {
    const card = cardAt(this.db, seq);
    if (card === undefined) {
      return "gone";
    }
    const { asked, calendarId, from, state, to } = card;
    const confirmer = asked ? from : to;
    if (confirmed ? by !== confirmer : by !== from && by !== to) {
      return "denied";
    }
    if (state !== "waiting") {
      return state === (confirmed ? "done" : "cancelled") ? null : "settled";
    }
    const refused = confirmed
      ? await this.passCalendar({ by, calendarId, from, to })
      : null;
    if (!confirmed || refused === "gone") {
      broadcastChanges(
        this.ctx,
        this.ctx.storage.transactionSync(() =>
          cancelCard(this.db, seq, () => this.nextCursor())
        )
      );
    }
    return refused;
  }

  /**
   * A calendar of a member's leaving passed on at once to someone who may
   * edit it here (GroupService.LeaveGroup); why not, when it cannot.
   */
  async passAsLeaving(
    from: string,
    calendarId: string,
    to: string
  ): Promise<PassRefusal | null> {
    return from === to
      ? "denied"
      : await this.ownerChangeInTurn(
          async () =>
            await this.passCalendar({
              by: from,
              calendarId,
              from,
              to,
              toEditor: true,
            })
        );
  }

  /**
   * A calendar shown here passed on by its owner's User DO, which holds it
   * and decides, then said in the chat and no longer shown as theirs; the
   * new owner is notified unless they are who made it so, `by`.
   */
  private async passCalendar({
    by,
    calendarId,
    from,
    to,
    toEditor = false,
  }: {
    by: string;
    calendarId: string;
    from: string;
    to: string;
    toEditor?: boolean;
  }): Promise<PassRefusal | null> {
    const groupId = this.ctx.id.name;
    if (groupId === undefined) {
      return "gone";
    }
    // Read first, as the owner's next push takes it away.
    const name = calendarName(memberCalendarOf(this.db, from, calendarId));
    const passed = await this.env.USERS.getByName(from).passCalendar(
      groupId,
      calendarId,
      to,
      toEditor
    );
    if ("refused" in passed) {
      return passed.refused;
    }
    const nextCursor = () => this.nextCursor();
    const changes = this.ctx.storage.transactionSync(() => [
      ...this.takePassedOn(from, calendarId, {
        calendarId: passed.calendarId,
        userId: to,
      }),
      ...sayChanged(
        this.db,
        { calendarId, calendarName: name, from, to },
        nextCursor
      ),
    ]);
    broadcastChanges(this.ctx, changes);
    if (passed.isNew && by !== to) {
      this.ctx.waitUntil(this.tellOwnerChange(to, by, "OWNER_CHANGED", [name]));
    }
    return null;
  }

  /**
   * A member's calendar the group was shown passed on to `to`, as its
   * owner's User DO answers or pushes it, whichever comes first: no longer
   * shown as theirs, where it went kept while its new owner is here too
   * (passMemberCalendar), and its cards settled. Heard again, it changes
   * nothing.
   */
  private takePassedOn(
    from: string,
    calendarId: string,
    to: { calendarId: string; userId: string }
  ): Change[] {
    const nextCursor = () => this.nextCursor();
    const cards = settleChanged(
      this.db,
      { calendarId, from, to: to.userId },
      nextCursor
    );
    const known = this.db
      .select({ movedToUser: memberCalendars.movedToUser })
      .from(memberCalendars)
      .where(
        and(
          eq(memberCalendars.userId, from),
          eq(memberCalendars.calendarId, calendarId)
        )
      )
      .get();
    const shown = shownBy(this.db, from);
    const left = shown.filter(({ id }) => id !== calendarId);
    const isShown = left.length < shown.length;
    if (
      !this.isMember(to.userId) ||
      (known === undefined ? !isShown : known.movedToUser !== null)
    ) {
      return cards;
    }
    const row = isShown
      ? this.db
          .update(members)
          .set({ cursor: nextCursor(), shownCalendars: left })
          .where(inGroup(from))
          .returning()
          .get()
      : undefined;
    return [
      ...cards,
      ...(row === undefined ? [] : [memberChange(row)]),
      ...passMemberCalendar(
        this.db,
        { calendarId, userId: from },
        to,
        nextCursor
      ),
    ];
  }

  /** A member's name here, as a notification says it. */
  private nameOf(userId: string): string {
    const name = this.db
      .select({ name: members.displayName })
      .from(members)
      .where(eq(members.userId, userId))
      .get()?.name;
    return name === undefined || name === "" ? "メンバー" : name;
  }

  /**
   * Notifies `reader` alone of a calendar's change of owner, unless they
   * blocked who made it, `by`: what waits for them is told as a mention is,
   * so a chat turned off tells it while mentions notify.
   */
  private async tellOwnerChange(
    reader: string,
    by: string,
    key: Parameters<typeof ownerChangeAlertOf>[1],
    args: string[]
  ): Promise<void> {
    if (blockersOf(this.db, by).has(reader)) {
      return;
    }
    const group = {
      id: this.placeId() ?? "",
      name: this.getProfile()?.name ?? "",
    };
    await this.tellUnread(
      new Map([[GROUP_THREAD, new Set([reader])]]),
      new Map([
        [
          readerKey(GROUP_THREAD, reader),
          { alert: ownerChangeAlertOf(group, key, args), mentioned: true },
        ],
      ])
    );
  }

  /**
   * A member's account deleted (spec/sync-protocol.md, Deleting an
   * account): out of the group as on leaving, with no name, every line
   * they wrote taken back and their photos deleted, their reactions and
   * votes taken off. Whether no one is left in the group, which then goes
   * whole (`erase`).
   */
  async deleteMember(userId: string): Promise<boolean> {
    return await this.ownerChangeInTurn(() => this.eraseMember(userId));
  }

  private eraseMember(userId: string): boolean {
    const taken = this.ctx.storage.transactionSync(() => {
      const known = this.db
        .select()
        .from(members)
        .where(eq(members.userId, userId))
        .get();
      if (known === undefined || known.deleted) {
        return undefined;
      }
      this.forgetShifts(userId);
      // Their DO goes with the account: nothing is to be told it.
      this.db
        .delete(membershipOutbox)
        .where(eq(membershipOutbox.userId, userId))
        .run();
      this.db
        .delete(endNoticeOutbox)
        .where(eq(endNoticeOutbox.userId, userId))
        .run();
      const chat = eraseMemberChat(this.db, userId, () => this.nextCursor());
      chat.changes.push(
        ...cancelCardsOf(this.db, userId, () => this.nextCursor()),
        ...eraseCardNames(this.db, userId, () => this.nextCursor())
      );
      const row = this.db
        .update(members)
        .set({
          cursor: this.nextCursor(),
          deleted: true,
          displayName: "",
          leftAt: known.leftAt ?? new Date(),
          ownName: null,
          usualName: "",
          ...NOTHING_SHOWN,
        })
        .where(eq(members.userId, userId))
        .returning()
        .get();
      // Still in it, they leave as leaving says it.
      if (known.leftAt === null) {
        chat.changes.push(
          writeNotice(this.db, userId, { kind: "left" }, this.nextCursor())
        );
      }
      // Their lines' photos, and the photos the group showed of them
      // unless it shows them still.
      const unshown = forgetUnshown(this.db, [
        known.usualPhoto,
        known.ownPhoto,
      ]);
      return {
        ...chat,
        photosGoing: chat.photosGone.length > 0 || unshown,
        row,
      };
    });
    if (taken !== undefined) {
      this.sweepIf(taken.photosGoing);
      closeUserSockets(this.ctx, userId);
      broadcastChanges(
        this.ctx,
        taken.changes,
        seenBy,
        readerView(this.db, taken.changes)
      );
      if (taken.row !== undefined) {
        broadcastChanges(this.ctx, [memberChange(taken.row)]);
      }
    }
    return this.memberList().length === 0;
  }

  /**
   * Everything the group holds gone, as its last member's account is, but
   * what those who left before are still to be told of it, which the
   * alarm goes on telling. Nothing reaches it until its tables are back.
   */
  async erase(): Promise<void> {
    // No photo is noted or written from here; those on their way land.
    this.erasing = true;
    try {
      await Promise.allSettled(this.storing);
      // Its photos first, while its notes of them stay: cut off part way,
      // the erase is run again, and R2 never keeps what nothing notes.
      await deletePhotosUnder(this.env, `groups/${this.ctx.id.name ?? ""}/`);
      await this.ctx.blockConcurrencyWhile(async () => {
        closeUserSockets(this.ctx);
        const untold = this.db.select().from(membershipOutbox).all();
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        // Empty, not broken: its tables again, for whatever still asks.
        await migrate(this.db, migrations);
        if (untold.length > 0) {
          this.db.insert(membershipOutbox).values(untold).run();
          await this.alarms.setBy(Date.now());
        }
      });
    } finally {
      this.erasing = false;
    }
  }

  /** Closes a member's sockets opened with a session that has ended. */
  endSession(sessionId: string): void {
    closeSessionSockets(this.ctx, sessionId);
  }

  /**
   * Sets the place up as a user's chat with Pochical's people (spec/chat.md,
   * The chat with Pochical's people): a chat of two, the user and
   * Pochical's people (chatRules.pochicalMember), kept as a group's chat
   * is and doing what chatPlaces.support lets it. Setting it up again
   * changes nothing; only the place named for the user (supportPlace) is
   * made one, never a group.
   */
  setUpSupport(userId: string): boolean {
    if (this.ctx.id.name !== supportPlace(userId)) {
      return false;
    }
    const kind = this.placeKind();
    if (kind !== undefined) {
      return kind === "support" && this.isMember(userId);
    }
    this.ctx.storage.transactionSync(() => {
      this.db
        .insert(profile)
        .values({
          cursor: this.nextCursor(),
          id: 1,
          kind: "support",
          name: POCHICAL_NAME,
        })
        .run();
      // Neither's joining is said in the chat, nor read up to.
      this.writeMember({
        ownName: null,
        userId,
        usualName: "",
        usualPhoto: "",
      });
      this.writeMember({
        ownName: null,
        userId: chatRules.pochicalMember,
        usualName: POCHICAL_NAME,
        usualPhoto: "",
      });
    });
    return true;
  }

  /** What the place's chats can do (design/src/chat.ts, chatPlaces). */
  private placeRules(): ChatPlaceRules {
    return chatPlaces[this.placeKind() ?? "group"];
  }

  /**
   * The place's id as its members' User DOs and devices keep it: the
   * group's, or chatRules.supportPlace for the chat with Pochical's people.
   */
  private placeId(): string | undefined {
    return this.placeKind() === "support"
      ? chatRules.supportPlace
      : this.ctx.id.name;
  }

  /** What the place is, or undefined before it is set up. */
  private placeKind(): ChatPlaceKind | undefined {
    return this.db.select({ kind: profile.kind }).from(profile).get()?.kind;
  }

  /**
   * Whether the user is in the group; no one is once its end has come
   * (`hasEnded`), so its calls and its socket refuse them from then.
   */
  isMember(userId: string): boolean {
    return (
      !this.hasEnded() &&
      this.db
        .select({ userId: members.userId })
        .from(members)
        .where(inGroup(userId))
        .get() !== undefined
    );
  }

  /** How many are in the group. */
  memberCount(): number {
    return (
      this.db.select({ n: count() }).from(members).where(inGroup()).get()?.n ??
      0
    );
  }

  /**
   * The group's new name and mark, told to each member's DO for their
   * list of groups. A photo mark it replaces goes, unless someone in the
   * group shows it.
   */
  async setProfile(group: GroupProfile, by: string): Promise<void> {
    const known = this.getProfile();
    const nameChanged = known?.name !== group.name;
    const markChanged = !sameMark(known?.mark, group.mark);
    const { changes, gone } = this.ctx.storage.transactionSync(() => {
      const written = this.writeProfile(group);
      for (const { userId } of this.memberList()) {
        this.queueNews(userId, true);
      }
      const unshown = forgetUnshown(this.db, [known?.mark.photoId ?? null]);
      // A new name or icon is said in the chat, as LINE's groups say it.
      if (!(nameChanged || markChanged)) {
        return { changes: [written], gone: unshown };
      }
      const notice = writeNotice(
        this.db,
        by,
        {
          kind: "profileChanged",
          markChanged,
          name: nameChanged ? group.name : undefined,
        },
        this.nextCursor()
      );
      return { changes: [written, notice], gone: unshown };
    });
    broadcastChanges(this.ctx, changes);
    this.sweepIf(gone);
    // The renamer waits on their own list; the others' come by the alarm.
    await this.tellMemberships(by);
  }

  /**
   * Notes what the user's DO is to hear of their place in the group, in
   * the transaction that changed it: in it, or out of it, as of the
   * group's head. It replaces any news of them not yet told.
   */
  private queueNews(userId: string, member: boolean): void {
    const row = {
      cursor: this.head(),
      dueAt: new Date(),
      failures: 0,
      inGroup: member,
    };
    this.db
      .insert(membershipOutbox)
      .values({ userId, ...row })
      .onConflictDoUpdate({ set: row, target: membershipOutbox.userId })
      .run();
  }

  /**
   * Tells the user's DO the news of their place in the group still to
   * tell them, at once, as they wait on it, whenever it was due; then has
   * the alarm come for the rest when due, at once for news just queued.
   * Others' news waits for the alarm, so a call for one user neither
   * repeats theirs before its time nor waits on it.
   */
  private async tellMemberships(userId: string): Promise<void> {
    await this.deliverNews(eq(membershipOutbox.userId, userId));
    const due = this.newsDue();
    if (due !== undefined) {
      await this.alarms.setBy(due);
    }
  }

  /**
   * Tells each user's DO the news of their place in the group in `which`
   * of the news still to tell, the group's name and mark with it while
   * they are in it (takeMembership). News taken goes, unless newer came
   * meanwhile; news not taken is due again twice as long after each time
   * it fails in a row.
   */
  private async deliverNews(which: SQL): Promise<void> {
    const groupId = this.ctx.id.name;
    const untold = this.db.select().from(membershipOutbox).where(which).all();
    if (groupId === undefined || untold.length === 0) {
      return;
    }
    const group = this.getProfile();
    await this.tellOwed(
      untold,
      async ({ userId, cursor, inGroup: member }) => {
        const news: MembershipNews = { cursor, group: member ? group : null };
        await this.env.USERS.getByName(userId).takeMembership(groupId, news);
      },
      ({ userId, cursor }, again) => {
        const sent = and(
          eq(membershipOutbox.userId, userId),
          eq(membershipOutbox.cursor, cursor)
        );
        if (again === undefined) {
          this.db.delete(membershipOutbox).where(sent).run();
        } else {
          this.db.update(membershipOutbox).set(again).where(sent).run();
        }
      },
      "Telling a member of their group failed"
    );
  }

  /** When the next news of a membership is due, if any is still to tell. */
  private newsDue(): number | undefined {
    return this.db
      .select({ dueAt: min(membershipOutbox.dueAt) })
      .from(membershipOutbox)
      .get()
      ?.dueAt?.getTime();
  }

  /**
   * Says in the chat that `by` remade the invite link, so whoever sent the
   * old one knows it stopped working and to send the new one.
   */
  noteInviteRemade(by: string): void {
    if (!this.isMember(by)) {
      return;
    }
    const notice = this.ctx.storage.transactionSync(() =>
      writeNotice(this.db, by, { kind: "inviteRemade" }, this.nextCursor())
    );
    broadcastChanges(this.ctx, [notice]);
  }

  /** The group's name and mark at the next cursor, as a change. */
  private writeProfile({ name, mark }: GroupProfile): Change {
    const row = { cursor: this.nextCursor(), name, ...markColumns(mark) };
    return profileChange(
      this.db
        .insert(profile)
        .values({ id: 1, ...row })
        .onConflictDoUpdate({ set: row, target: profile.id })
        .returning()
        .get()
    );
  }

  /**
   * A member's usual name and photo as their User DO pushes them, at the
   * next cursor: shown unless they gave the group their own. Nothing when
   * they are the ones known. A usual photo replaced goes from the group's
   * photos, unless the group shows it still: whether it does.
   */
  private takeUsualProfile(
    userId: string,
    { name, photoId, markLook }: UsualProfile
  ): { change?: Change; photosGoing: boolean } {
    const known = this.db.select().from(members).where(inGroup(userId)).get();
    // A profile from before the look was sent keeps the one known.
    const markStyle = markLook?.style ?? known?.markStyle ?? "";
    const markFill = markLook?.fill ?? known?.markFill ?? true;
    if (
      known === undefined ||
      (known.usualName === name &&
        known.usualPhoto === photoId &&
        known.markStyle === markStyle &&
        known.markFill === markFill)
    ) {
      return { photosGoing: false };
    }
    const row = this.db
      .update(members)
      .set({
        cursor: this.nextCursor(),
        displayName: shownName(known.ownName, name, known.displayName),
        markFill,
        markStyle,
        usualName: name,
        usualPhoto: photoId,
      })
      .where(eq(members.userId, userId))
      .returning()
      .get();
    return {
      change: row === undefined ? undefined : memberChange(row),
      photosGoing: forgetUnshown(this.db, [known.usualPhoto]),
    };
  }

  /**
   * The sweep set for now when the change just written let photos go:
   * called in the same turn as its transaction, so the alarm is written
   * with it (the storage's writes in one turn are kept together).
   */
  private sweepIf(photosGoing: boolean): void {
    if (photosGoing) {
      this.alarms.set(Date.now());
    }
  }

  /** A new member at the next cursor, or one who left coming back, as a change. */
  private writeMember({
    userId,
    usualName,
    ownName,
    usualPhoto,
  }: NewMember): Change {
    const row = {
      cursor: this.nextCursor(),
      deleted: false,
      displayName: shownName(ownName, usualName),
      joinedAt: new Date(),
      leftAt: null,
      ownName,
      ownPhoto: null,
      // Back in by a live link: no longer taken out.
      removedBy: null,
      // Told of the group's end anew, as one who was never in it.
      toldEndsAt: null,
      userId,
      usualName,
      usualPhoto,
    };
    // Their look stays as last pushed; it comes with their profile.
    const written = this.db
      .insert(members)
      .values(row)
      .onConflictDoUpdate({ set: row, target: members.userId })
      .returning()
      .get();
    return memberChange(written);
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

  /**
   * How new lines' notifications word them, the names and the group read
   * once for them all.
   */
  private alerts(): (line: ChatLine) => Alert {
    // Everyone who was ever in it, for a name in the words.
    const names = new Map(
      this.db
        .select({ displayName: members.displayName, userId: members.userId })
        .from(members)
        .all()
        .map((member) => [member.userId, member.displayName])
    );
    const support = this.placeKind() === "support";
    const group = {
      id: this.placeId() ?? "",
      name: this.getProfile()?.name ?? "",
    };
    return (line) => {
      const alert = alertOf(
        line,
        group,
        (id) => names.get(id) ?? "メンバー",
        // The chat with Pochical's people is a chat of two, worded as one.
        support || line.threadId !== GROUP_THREAD
      );
      // Only Pochical's people notify in the chat with them: it is titled
      // with the chat, as 設定's row names it, with no writer of its own
      // (spec/chat.md, The chat with Pochical's people).
      return support
        ? { ...alert, title: { args: [], key: SUPPORT_TITLE } }
        : alert;
    };
  }

  /**
   * Whom a member has blocked, all of them, as their User DO says it
   * (spec/chat.md, Reporting and blocking): kept so a one-to-one chat's
   * line from them is not delivered.
   */
  setBlocks(userId: string, blockedIds: string[]): void {
    this.ctx.storage.transactionSync(() => {
      setMemberBlocks(this.db, userId, blockedIds);
    });
  }

  /**
   * What a member's report of a line or a member is kept with: the line
   * and the few around it as they are, or the member's name; null when the
   * reporter is not in the group, cannot read the line, or reports
   * themselves.
   */
  reportContext(
    reporterId: string,
    target: { threadId: string; seq: number } | { userId: string }
  ): {
    targetId: string;
    targetName: string;
    context: string;
    groupName: string;
    reporterName: string;
  } | null {
    if (!(this.placeRules().reports && this.isMember(reporterId))) {
      return null;
    }
    const everyone = this.memberList();
    const memberOf = (id: string) =>
      everyone.find((member) => member.userId === id);
    const found = reportContext(this.db, reporterId, target, memberOf);
    return found === null
      ? null
      : {
          ...found,
          groupName: this.getProfile()?.name ?? "",
          reporterName: memberOf(reporterId)?.displayName ?? "メンバー",
        };
  }

  /**
   * `write` to R2 counted as running until it settles, for the sweep and
   * the erase to wait on (`storing`).
   */
  private async stores<T>(write: Promise<T>): Promise<T> {
    this.storing.add(write);
    try {
      return await write;
    } finally {
      this.storing.delete(write);
    }
  }

  /**
   * A member's upload of a photo (or its small version) noted
   * (group-photos.ts, notePhoto), and stored when the note lets it be,
   * by the group itself, so the sweep knows of it as it runs; refused
   * when the user is not in the group.
   */
  async storePhoto(
    photoId: string,
    userId: string,
    bytes: ArrayBuffer | Uint8Array,
    { small, contentType }: { small: boolean; contentType: string }
  ): Promise<PhotoNote> {
    if (this.erasing || !this.isMember(userId)) {
      return "refused";
    }
    const note = notePhoto(this.db, photoId, userId);
    if (note !== "noted") {
      return note;
    }
    const key = photoKey(this.ctx.id.name ?? "", photoId);
    const stored = this.stores(
      this.env.PHOTOS.put(small ? smallKey(key) : key, bytes, {
        customMetadata: { userId },
        httpMetadata: { contentType },
        onlyIf: CREATE_ONLY,
      })
    );
    await this.alarms.setBy(Date.now() + chatRules.unsentAfterMs);
    await stored;
    return note;
  }

  /**
   * Someone's own photo (their usual one, or a group mark they picked)
   * copied into the group's photos before the group shows it as their face
   * or its mark, noted first (group-photos.ts, noteSharedPhoto) and copied
   * by the group itself, as an upload is stored. Nothing when the id is
   * an upload's. False when the user has no such photo, so nothing comes
   * to name it; a note made of it goes as an upload not sent does.
   */
  async sharePhoto(photoId: string, userId: string): Promise<boolean> {
    if (this.erasing || !noteSharedPhoto(this.db, photoId, userId)) {
      return true;
    }
    const copied = this.stores(
      copyPersonPhoto(this.env, userId, photoId, this.ctx.id.name ?? "")
    );
    await this.alarms.setBy(Date.now() + chatRules.unsentAfterMs);
    return await copied;
  }

  /**
   * The photos nothing holds any more deleted from storage (spec/sync-
   * protocol.md, Chat): those let go (a line taken back, a face or mark
   * no longer shown, a recalled send's), and, chatRules.unsentAfterMs
   * after they were last noted, uploads not sent and copies of someone's
   * photo the group never came to name. Nothing else reaches the group
   * meanwhile, as in deleteOrphanPhotos: an upload or a copy of one of
   * them would find it still stored, store nothing, and lose it as
   * storage deletes it. The writes of photos already running are waited
   * on first, so none lands after the delete. Marked as going, so a sweep
   * cut short is finished by the next, which comes after `retryWait`
   * should storage fail. When the next are due, if any.
   */
  private async sweepPhotos(): Promise<number | undefined> {
    const groupId = this.ctx.id.name;
    if (groupId === undefined) {
      return undefined;
    }
    // Writes already on their way land first: their ends could not come in
    // while the group is held.
    while (this.storing.size > 0) {
      // oxlint-disable-next-line no-await-in-loop -- one may start meanwhile
      await Promise.allSettled(this.storing);
    }
    return await this.ctx.blockConcurrencyWhile(async () => {
      const going = markStalePhotos(
        this.db,
        new Date(Date.now() - chatRules.unsentAfterMs)
      );
      const takingBack = photosTakingBack(this.db);
      if (going.length > 0 || takingBack.length > 0) {
        try {
          await deleteGroupPhotos(this.env, groupId, [...going, ...takingBack]);
        } catch (error) {
          console.error({
            error: errorFields(error),
            groupId,
            message: "Sweeping a group's photos failed",
          });
          return (
            Date.now() +
            bucketRetryWait(countFailure(this.ctx.storage.kv, SWEEP_FAILURES))
          );
        }
        // An erase deletes them all, and the notes with them.
        if (this.erasing) {
          return undefined;
        }
        this.ctx.storage.kv.delete(SWEEP_FAILURES);
        settleSwept(this.db, going);
        settleTakenBack(this.db, takingBack);
      }
      const oldest = oldestStalePhoto(this.db);
      return oldest === undefined
        ? undefined
        : oldest.getTime() + chatRules.unsentAfterMs;
    });
  }

  /**
   * A member's socket, forwarded by the Worker once their own DO lists the
   * group; the group decides, and lets in members alone, as it accepts it
   * and at each frame after. Taking someone out closes theirs.
   */
  fetch(request: Request): Response {
    return acceptSyncSocket(this.ctx, request, (userId) =>
      this.isMember(userId)
    );
  }

  webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): void {
    handleSyncMessage(ws, message, {
      admits: (userId) => this.isMember(userId),
      chatEdits: (socket, userId, edits) => {
        this.takeChatEdits(socket, userId, edits);
      },
      chatPageRequest: (socket, userId, { threadId, beforeSeq }) => {
        send(socket, {
          case: "chatPage",
          value: {
            beforeSeq,
            threadId,
            ...chatPage(this.db, userId, threadId, beforeSeq),
          },
        });
      },
      chatPhotosRequest: (socket, userId, { after, seq, threadId }) => {
        send(socket, {
          case: "chatPhotos",
          value: {
            after,
            // The head the page counts every change up to, for the device
            // to drop a page older than a change it has taken.
            cursor: BigInt(this.head()),
            seq,
            threadId,
            ...photosPage(this.db, userId, threadId, seq, after),
          },
        });
      },
      chatShiftsRequest: (socket, userId, { beforeSeq }) => {
        send(socket, {
          case: "chatShifts",
          value: { beforeSeq, ...shiftsPage(this.db, userId, beforeSeq) },
        });
      },
      editorEdits: (socket, userId, edits) => {
        // One after another, so a finish never passes the days before it.
        const passed = this.passing.get(socket);
        const passing = (async () => {
          await passed;
          await this.passEditorEdits(socket, userId, edits);
        })();
        this.passing.set(socket, passing);
        this.ctx.waitUntil(passing);
      },
      typing: (_socket, userId, { threadId, on }) => {
        // Only writing in a chat they may write in is relayed.
        if (mayRead(threadId, userId)) {
          relayTyping(
            this.ctx,
            create(TypingSchema, { on, threadId, userId }),
            mayRead
          );
        }
      },
      welcome: (socket, hello, userId) => {
        welcome(socket, hello, this.head(), (after) =>
          this.changesAfter(after, userId)
        );
      },
    });
  }

  /**
   * Which calendars a member shows the group from now on, as of `asOf` in
   * their User DO's log: their Member with them, and everything of one
   * shown no more cleared (hideMemberCalendar). What was kept of
   * one whose changes are told here no more goes, the others' staying.
   * One as of no later than what the group has, a push come twice or late,
   * changes nothing.
   */
  private takeShown(
    userId: string,
    asOf: number,
    shares: CalendarShare[]
  ): Change[] {
    const known = this.db.select().from(members).where(inGroup(userId)).get();
    if (known === undefined || asOf <= known.shownCursor) {
      return [];
    }
    const last = shownBy(this.db, userId);
    const before = last.map(({ id }) => id);
    const shown = shares.map(
      ({ calendarId, editors, notifyChanges }): ShownCalendar => ({
        ...(editors !== undefined && {
          editors: {
            everyone: editors.everyone,
            people: editors.people.map((person) => ({
              joinedAt: Number(person.joinedAtMs),
              userId: person.userId,
            })),
          },
        }),
        id: calendarId,
        notify: notifyChanges ?? false,
      })
    );
    const ids = new Set(shown.map(({ id }) => id));
    const told = shown.filter(({ notify }) => notify).map(({ id }) => id);
    forgetKept(this.db, userId, told);
    const changed = saidOf(shown) !== saidOf(last);
    const row = this.db
      .update(members)
      .set({
        cursor: changed ? this.nextCursor() : known.cursor,
        shownCalendars: shown,
        shownCursor: asOf,
      })
      .where(eq(members.userId, userId))
      .returning()
      .get();
    return changed && row !== undefined
      ? [
          memberChange(row),
          ...before
            .filter((id) => !ids.has(id))
            .flatMap((id) =>
              hideMemberCalendar(this.db, userId, id, () => this.nextCursor())
            ),
        ]
      : [];
  }

  /**
   * What a member shows the group, pushed by their User DO as
   * pochical.v1.Changes' bytes: which calendars first, then of each its
   * value, days, patterns and orders, each kept when newer, at the group's
   * own cursor, and sent to everyone with the group open. Pushes from
   * someone no longer in the group are dropped, and so is anything of a
   * calendar they do not show. What it changes of a calendar whose changes
   * are told here is kept as it was first (shift-changes.ts), each before
   * it is taken, unless the push brings the calendar `whole`, as on joining
   * or as it is first shown, which is what they have; and its finish of
   * entering writes what changed as their lines in 全体チャット, one a
   * calendar, the alarm coming in its place should none come.
   */
  async takeMemberShifts(
    userId: string,
    pushed: Uint8Array,
    whole: string[] = []
  ): Promise<void> {
    if (!this.isMember(userId)) {
      return undefined;
    }
    const { changes } = fromBinary(ChangesSchema, pushed);
    const nextCursor = () => this.nextCursor();
    let photosGoing = false;
    const taken = this.ctx.storage.transactionSync(() => {
      const kept: Change[] = [];
      const said: Change[] = [];
      let shown = shownBy(this.db, userId);
      for (const { cursor, kind } of changes) {
        if (kind.case === "calendarShares") {
          kept.push(
            ...this.takeShown(userId, Number(cursor), kind.value.calendars)
          );
          shown = shownBy(this.db, userId);
          continue;
        }
        if (kind.case === "calendar" && kind.value.movedToUser !== "") {
          const { id, movedToCalendar, movedToUser } = kind.value;
          kept.push(
            ...this.takePassedOn(userId, id, {
              calendarId: movedToCalendar,
              userId: movedToUser,
            })
          );
          shown = shownBy(this.db, userId);
          continue;
        }
        const calendarId = calendarOf(kind);
        const share = shown.find(({ id }) => id === calendarId);
        if (calendarId !== undefined && share === undefined) {
          continue;
        }
        if (share?.notify === true && !whole.includes(share.id)) {
          keepBefore(this.db, userId, kind, new Date());
        }
        let change: Change | undefined;
        if (kind.case === "day") {
          change = takeMemberDay(this.db, userId, kind.value, nextCursor);
        } else if (kind.case === "pattern") {
          change = takeMemberPattern(this.db, userId, kind.value, nextCursor);
        } else if (kind.case === "patternOrder") {
          change = takeMemberPatternOrder(
            this.db,
            userId,
            kind.value,
            nextCursor
          );
        } else if (kind.case === "repeatOrders") {
          change = takeMemberRepeatOrders(
            this.db,
            userId,
            kind.value,
            nextCursor
          );
        } else if (kind.case === "calendar") {
          change = takeMemberCalendar(this.db, userId, kind.value, nextCursor);
        } else if (kind.case === "profile") {
          const usual = this.takeUsualProfile(userId, kind.value);
          ({ change } = usual);
          photosGoing ||= usual.photosGoing;
        } else if (kind.case === "entryFinished") {
          const lines = writeShiftsLines(
            this.db,
            userId,
            kind.value.today,
            nextCursor
          );
          kept.push(...lines);
          said.push(...lines);
        }
        if (change) {
          kept.push(change);
        }
      }
      return { kept, said };
    });
    this.sweepIf(photosGoing);
    broadcastChanges(this.ctx, taken.kept);
    this.ctx.waitUntil(this.tellShiftsSaid(taken.said));
    const due = shiftsDue(this.db);
    if (due !== undefined) {
      await this.alarms.setBy(due);
    }
  }

  /**
   * A member's edits of another's calendar (spec/sync-protocol.md,
   * Editors), asked of its owner's User DO, which says whether they may and
   * keeps them: what it changed is taken as a push of the owner's is, so
   * everyone here sees it, the editor with them, before the edits are
   * acknowledged. Refused, they are acknowledged as such, and the device
   * shows what the group has. With the owner's DO not reached nothing is
   * answered and the socket closes, for the device to send them again.
   */
  private async passEditorEdits(
    ws: WebSocket,
    userId: string,
    edits: EditorEdits
  ): Promise<void> {
    // Closed for the device to send again all it has had no answer to.
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const opIds = opIdsOf(edits);
    if (refusesEdits(ws, opIds.length, clocksOf(edits))) {
      return;
    }
    const { ownerId } = edits;
    const groupId = this.placeId();
    const editor = this.db.select().from(members).where(inGroup(userId)).get();
    let changed: Uint8Array | null = null;
    if (
      groupId !== undefined &&
      editor !== undefined &&
      ownerId !== userId &&
      this.isMember(ownerId)
    ) {
      try {
        changed = await this.env.USERS.getByName(ownerId).takeEditorEdits(
          groupId,
          { joinedAtMs: editor.joinedAt.getTime(), userId },
          toBinary(EditorEditsSchema, edits)
        );
      } catch (error) {
        console.error({
          error: errorFields(error),
          groupId,
          message: "Passing an editor's edits on failed",
          userId: ownerId,
        });
        closeToRetry(ws);
        return;
      }
    }
    if (changed !== null) {
      await this.takeMemberShifts(ownerId, changed);
    }
    send(ws, {
      case: "acked",
      value: {
        opIds,
        refused:
          changed === null
            ? opIds.map((opId) => ({
                opId,
                reason: RefusedSend_Reason.NOT_AN_EDITOR,
              }))
            : [],
      },
    });
  }

  /**
   * Members' lines of shifts changed, just written, told to the others as
   * any new line is: their counts, and a notification to each who has not
   * blocked the writer, one a line as each says days of its own, which a
   * chat turned off gives too while shifts changed notify there.
   */
  private async tellShiftsSaid(said: Change[]): Promise<void> {
    const lines = said.flatMap(({ kind }) =>
      kind.case === "chatLine" ? [kind.value] : []
    );
    if (lines.length === 0) {
      return;
    }
    const alertOfLine = this.alerts();
    const readers = this.memberList().map((member) => member.userId);
    const joined = new Map(
      this.db
        .select({ joinedAt: members.joinedAt, userId: members.userId })
        .from(members)
        .where(inGroup())
        .all()
        .map(({ joinedAt, userId }) => [userId, joinedAt.getTime()])
    );
    for (const line of lines) {
      const blockers = blockersOf(this.db, line.authorId);
      const { kind } = line.content ?? {};
      const of = kind?.case === "shifts" ? kind.value : undefined;
      const ownerId =
        of === undefined || of.ownerId === "" ? line.authorId : of.ownerId;
      const calendarId = of?.calendarId ?? "";
      const shown = shownBy(this.db, ownerId).find(
        ({ id }) => id === calendarId
      );
      const editors = shown?.editors && editorsOf(shown.editors);
      const alert = alertOfLine(line);
      const toldTo = (reader: string): LineAlert => ({
        alert,
        // Only of a calendar they can have on their home, their own or one
        // they may edit, can they have kept it off it.
        calendar:
          ownerId === reader ||
          mayEdit(editors, {
            joinedAtMs: joined.get(reader) ?? 0,
            userId: reader,
          })
            ? { calendarId, ownerId: ownerId === reader ? "" : ownerId }
            : undefined,
        mentioned: false,
        shifts: true,
      });
      const alerts = new Map<string, LineAlert>(
        readers
          .filter((reader) => reader !== line.authorId && !blockers.has(reader))
          .map((reader) => [readerKey(GROUP_THREAD, reader), toldTo(reader)])
      );
      // oxlint-disable-next-line no-await-in-loop -- in the lines' order
      await this.tellUnread(
        new Map([[GROUP_THREAD, new Set(readers)]]),
        alerts
      );
    }
  }

  /**
   * A member's chat edits in one transaction, each change at the next
   * cursor; sends what changed to everyone with the group open, the lines
   * a refused edit concerned back to the sender, then acknowledges every
   * edit to the sender, as the User DO does its owner's (spec/sync-protocol.md,
   * Outbox), with the sends not taken and why. Someone not in the group
   * never gets this far (`admits`).
   */
  private takeChatEdits(
    ws: WebSocket,
    userId: string,
    { edits }: ChatEdits
  ): void {
    if (edits.length > syncLimits.editsPerFrame) {
      rejectAndClose(
        ws,
        ServerError_Code.BAD_FRAME,
        `At most ${syncLimits.editsPerFrame} edits a frame`
      );
      return;
    }
    const { refused, refusedSends } = this.takeEdits(userId, edits);
    if (refused.length > 0) {
      send(ws, { case: "changes", value: { changes: refused } });
    }
    send(ws, {
      case: "acked",
      value: { opIds: edits.map(({ opId }) => opId), refused: refusedSends },
    });
  }

  /**
   * A member's chat edits taken, each change at the next cursor, and sent
   * to everyone with the place open; their counts and notifications told,
   * and in a support place, told outside (support-place.ts). The lines a
   * refused edit concerned and the sends refused, for the writer, and the
   * new lines.
   */
  private takeEdits(
    userId: string,
    edits: ChatEdit[]
  ): {
    refused: Change[];
    refusedSends: RefusedSendInit[];
    sent: ChatLine[];
  } {
    const refusedSends: RefusedSendInit[] = [];
    // Whose unread lines changed, by chat: everyone else's with a new
    // line, the reader's with a read.
    const counted = new Map<string, Set<string>>();
    // Who read, by chat, for their read mark to go with the count.
    const reads = new Set<string>();
    // Each reader's notification of a new line, the latest of a chat's,
    // and whether it mentions them.
    const alerts = new Map<string, LineAlert>();
    const recount = (threadId: string, userIds: string[]): void => {
      const users = counted.get(threadId) ?? new Set<string>();
      for (const id of userIds) {
        users.add(id);
      }
      counted.set(threadId, users);
    };
    // The other members, who blocked the writer, and how a line's
    // notification words it: read once for every send in the frame.
    let others: string[] | undefined;
    let blockers: Set<string> | undefined;
    let alertOfLine: ((line: ChatLine) => Alert) | undefined;
    const photosGone: string[] = [];
    // The new lines, whose answered lines go out with them.
    const sent: ChatLine[] = [];
    // Lines sent before their page came, whose page the server reads.
    const pages: {
      threadId: string;
      seq: number;
      link: string;
      userId: string;
    }[] = [];
    const rules = this.placeRules();
    const { changed, refused } = this.ctx.storage.transactionSync(() => {
      const made: Change[] = [];
      const back: Change[] = [];
      for (const edit of edits) {
        const taken = takeChatEdit(
          this.db,
          userId,
          edit,
          () => this.nextCursor(),
          (id) => this.isMember(id),
          rules
        );
        if (taken.refusal !== undefined) {
          refusedSends.push({ opId: edit.opId, reason: taken.refusal });
        }
        if (taken.change) {
          made.push(taken.change);
          if (taken.alsoChanged) {
            made.push(taken.alsoChanged);
          }
          if (edit.kind.case === "send") {
            const { threadId } = edit.kind.value;
            // A one-to-one chat's line is the other's alone to read.
            const other = otherIn(threadId, userId);
            others ??= this.memberList()
              .map((member) => member.userId)
              .filter((id) => id !== userId);
            const readers = other === undefined ? others : [other];
            recount(threadId, readers);
            if (taken.change.kind.case === "chatLine") {
              const line = taken.change.kind.value;
              sent.push(line);
              const link = pageToRead(edit.kind.value);
              if (link !== undefined) {
                pages.push({ link, seq: Number(line.seq), threadId, userId });
              }
              alertOfLine ??= this.alerts();
              blockers ??= blockersOf(this.db, userId);
              const alert = alertOfLine(line);
              for (const reader of readers) {
                if (!blockers.has(reader)) {
                  alerts.set(readerKey(threadId, reader), {
                    alert,
                    mentioned: mentions(wordsOf(line), reader),
                  });
                }
              }
            }
          } else if (edit.kind.case === "read") {
            recount(edit.kind.value.threadId, [userId]);
            reads.add(readerKey(edit.kind.value.threadId, userId));
          }
        }
        if (taken.refused) {
          back.push(taken.refused);
        }
        photosGone.push(...(taken.photosGone ?? []));
      }
      return { changed: made, refused: back };
    });
    // Photos taken back go from the place's photos for everyone.
    this.sweepIf(photosGone.length > 0);
    // A reply to a line before the chat's latest page, which every device
    // with the group open holds, goes after that line, so its quote reads
    // as the line (spec/sync-protocol.md, Chat).
    const farBack = sent.filter(
      ({ threadId, replyTo }) =>
        Number(replyTo) <= latestPageAfter(this.db, threadId)
    );
    const told = [...answeredChanges(this.db, farBack), ...changed];
    broadcastChanges(this.ctx, told, seenBy, readerView(this.db, told));
    this.ctx.waitUntil(this.tellUnread(counted, alerts, reads));
    for (const page of pages) {
      this.ctx.waitUntil(this.addPage(page));
    }
    if (changed.length > 0 && this.placeKind() === "support") {
      this.alarms.set(Date.now());
    }
    return { refused, refusedSends, sent };
  }

  /**
   * The chat with Pochical's people told outside as it changes: to D1's
   * index and its Slack thread (support-place.ts). A failure comes back
   * after the wait the relay gives, the relayed cursor kept; a change
   * made while it runs has set the next alarm already, which is kept when
   * earlier. The photos nothing carries are swept, and the alarm comes
   * back for the next (`sweepPhotos`). News of a membership due is told,
   * and the alarm comes back for any not taken, until it is. A group with
   * an end says it ends soon and then ends (`takeEnd`).
   */
  async alarm(run: AlarmInvocationInfo): Promise<void> {
    await this.alarms.begin(run);
    const userId = this.supportUser();
    const waitMs =
      userId === undefined
        ? null
        : await relaySupport(this.env, this.db, userId);
    const endDue = await this.takeEnd();
    const settledDue = await this.saySettledShifts();
    const photosDue = await this.sweepPhotos();
    await this.deliverNews(lte(membershipOutbox.dueAt, new Date()));
    const newsDue = this.newsDue();
    const dues = [
      ...(waitMs === null ? [] : [Date.now() + waitMs]),
      ...(endDue === undefined ? [] : [endDue]),
      ...(settledDue === undefined ? [] : [settledDue]),
      ...(photosDue === undefined ? [] : [photosDue]),
      ...(newsDue === undefined ? [] : [newsDue]),
    ];
    if (dues.length > 0) {
      await this.alarms.setBy(Math.min(...dues));
    }
  }

  /**
   * The lines of shifts changed of members who left their entering
   * unfinished SHIFT_CHANGE_SETTLE_MINUTES ago, written and told
   * (spec/chat.md, Shifts changed); when the alarm is to come back for the
   * next.
   */
  private async saySettledShifts(): Promise<number | undefined> {
    const said = this.ctx.storage.transactionSync(() =>
      writeSettledLines(this.db, Date.now(), () => this.nextCursor())
    );
    broadcastChanges(this.ctx, said);
    await this.tellShiftsSaid(said);
    return shiftsDue(this.db);
  }

  /** The user whose chat with Pochical's people this is, if it is one. */
  private supportUser(): string | undefined {
    if (this.placeKind() !== "support") {
      return undefined;
    }
    return this.memberList().find(
      ({ userId }) => userId !== chatRules.pochicalMember
    )?.userId;
  }

  /**
   * Pochical's people's edits of the chat with them, from the admin pages
   * or Slack, taken as a member's are (chatRules.pochicalMember): new
   * lines, reactions, lines taken back. A line written in Slack keeps its
   * message there (`slackTs`), so it is not posted again. The seqs of the
   * sends' lines, taken now or before by their op_id, so a send repeated
   * is one line and answers as the first did; none outside a support
   * place.
   */
  answerAsPochical(edits: ChatEdit[], slackTs?: string): number[] {
    if (this.placeKind() !== "support") {
      return [];
    }
    this.takeEdits(chatRules.pochicalMember, edits);
    const seqs = edits.flatMap(({ kind, opId }) => {
      const line =
        kind.case === "send"
          ? this.db
              .select({ seq: chatLines.seq })
              .from(chatLines)
              .where(
                and(
                  eq(chatLines.opId, opId),
                  eq(chatLines.authorId, chatRules.pochicalMember)
                )
              )
              .get()
          : undefined;
      return line === undefined ? [] : [line.seq];
    });
    if (slackTs !== undefined) {
      for (const seq of seqs) {
        this.db
          .insert(supportSlackLines)
          .values({ seq, slackTs })
          .onConflictDoNothing()
          .run();
      }
    }
    return seqs;
  }

  /** Whether the chat with Pochical's people's line `seq` is the user's. */
  isUsersLine(seq: number): boolean {
    const userId = this.supportUser();
    return (
      userId !== undefined &&
      this.db
        .select({ authorId: chatLines.authorId })
        .from(chatLines)
        .where(atLine(GROUP_THREAD, seq))
        .get()?.authorId === userId
    );
  }

  /** A page of the chat with Pochical's people, for the admin pages. */
  supportPage(beforeSeq: number): ReturnType<typeof supportPage> | null {
    const userId = this.supportUser();
    return userId === undefined
      ? null
      : supportPage(this.db, userId, beforeSeq);
  }

  /**
   * Reads the page of a line sent before its preview came and adds it to
   * the line for everyone, as the sender's app would have (spec/chat.md,
   * Previews). A line taken back or changed meanwhile keeps as it is. The
   * sender's reads count as GetLinkPreview's do, so sending is no way
   * round its limit.
   */
  private async addPage(page: {
    threadId: string;
    seq: number;
    link: string;
    userId: string;
  }): Promise<void> {
    if (await overLimit(this.env.LINK_PREVIEW_LIMIT, page.userId)) {
      return;
    }
    const preview = await linkPreview(this.env.PHOTOS, new URL(page.link));
    if (preview === null) {
      return;
    }
    const added = this.ctx.storage.transactionSync(() =>
      addPreview(this.db, page, preview, this.nextCursor())
    );
    if (added !== undefined) {
      broadcastChanges(this.ctx, [added], seenBy, readerView(this.db, [added]));
    }
  }

  /**
   * Gives each member's User DO their new count of a chat's unread lines,
   * with the cursor it was counted at, for their badges
   * (spec/sync-protocol.md, Unread summary), done once each has taken it
   * and sent the pushes it set off. One that fails is put right by the
   * member's next count.
   */
  private async tellUnread(
    counted: Map<string, Set<string>>,
    alerts = new Map<string, LineAlert>(),
    // Who read in which chat, by readerKey: their read mark goes
    // too, for their devices to take back what was notified.
    reads = new Set<string>()
  ): Promise<void> {
    const groupId = this.placeId();
    if (groupId === undefined || counted.size === 0) {
      return;
    }
    const cursor = this.head();
    const calls = [...counted].flatMap(([threadId, userIds]) =>
      // Pochical's people have no User DO: they read every chat with them
      // on the admin pages.
      [...userIds]
        .filter((userId) => userId !== chatRules.pochicalMember)
        .map(async (userId) => {
          await this.env.USERS.getByName(userId).setUnread(
            groupId,
            threadId,
            unreadCount(this.db, userId, threadId),
            cursor,
            alerts.get(readerKey(threadId, userId)),
            reads.has(readerKey(threadId, userId))
              ? readMarkOf(this.db, userId, threadId)
              : undefined
          );
        })
    );
    await Promise.allSettled(calls);
  }

  /**
   * Every kind of value the group keeps, of itself and its members, in
   * one list so catch-up covers them all.
   */
  private logs(): MemberLog[] {
    const { db } = this;
    return [
      {
        after: (cursor) =>
          db
            .select()
            .from(profile)
            .where(gt(profile.cursor, cursor))
            .all()
            .map(profileChange),
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(members)
            .where(gt(members.cursor, cursor))
            .all()
            .map(memberChange),
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(memberDays)
            .where(gt(memberDays.cursor, cursor))
            .all()
            .map(memberDayChange),
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(memberPatterns)
            .where(gt(memberPatterns.cursor, cursor))
            .all()
            .map(memberPatternChange),
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(memberPatternOrders)
            .where(gt(memberPatternOrders.cursor, cursor))
            .all()
            .map(memberPatternOrderChange),
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(memberRepeatOrders)
            .where(gt(memberRepeatOrders.cursor, cursor))
            .all()
            .map(memberRepeatOrdersChange),
      },
      {
        after: (cursor) =>
          db
            .select()
            .from(memberCalendars)
            .where(gt(memberCalendars.cursor, cursor))
            .all()
            .map(memberCalendarChange),
      },
    ];
  }

  /**
   * The newest cursor the group's log has given out, 0 before any: kept
   * in a row of its own, not read off the values, which leaving members
   * take away.
   */
  private head(): number {
    return (
      this.db.select({ cursor: logHead.cursor }).from(logHead).get()?.cursor ??
      0
    );
  }

  /**
   * Every value changed after `cursor` that the member may see, in cursor
   * order; of the chats' lines, those chatChangesAfter gives.
   */
  private changesAfter(cursor: number, userId: string): Change[] {
    return byCursor([
      ...this.logs().flatMap(({ after }) => after(cursor)),
      ...chatChangesAfter(this.db, userId, cursor),
    ]);
  }
}
