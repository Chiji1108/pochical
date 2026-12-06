import { useContext, useState } from "react";

import type { Schedule } from "../lib/design-days";
import {
  chatKey,
  chatTitle,
  groupChat,
  groupUnread,
  isMuted,
  meFrom,
  withMuted,
  withNotice,
} from "../lib/design-group-data";
import type { Chat, Group, Member, Profile } from "../lib/design-group-data";
import { sampleOthers } from "../lib/design-group-samples";
import type { Pattern } from "../lib/design-patterns";
import {
  changedAtText,
  changedDaysOf,
  changesOf,
  sampleSeenChanges,
  sampleShiftNotice,
} from "../lib/design-shift-notice";
import type { ShiftChangeBatch } from "../lib/design-shift-notice";
import { useUser } from "../lib/design-user-store";
import { endDay, endNotice, today } from "../lib/group-end";
import type { InviteLook } from "./design-chat-cards";
import type { PhotoFetch, PhotoSend } from "./design-chat-screen";
import { ChangesPage, RecentChanges } from "./design-group-changes";
import { GroupChatPage } from "./design-group-chat";
import { GroupHub, GroupRail, MemberSheet, NoGroups } from "./design-group-hub";
import {
  InvitePage,
  JoinScreen,
  ScanPage,
  invitedGroupId,
  sampleInvite,
  sampleInviteCode,
} from "./design-group-join";
import type { ScanResult } from "./design-group-join";
import { hub } from "./design-group-parts";
import {
  GroupSettingsPage,
  NewGroupPage,
  nextGroupColor,
  profileIn,
} from "./design-group-settings";
import type { GroupEdit } from "./design-group-settings";
import { ShiftsPage } from "./design-group-shifts";
import { marksUpTo } from "./design-group-shifts-days";
import type { Layout } from "./design-group-shifts-parts";
import { ReportSheet } from "./design-report";
import { TabBar } from "./design-tab-bar";
import type { Tab } from "./design-tab-bar";
import { ToastContext } from "./design-toast";
import { Screen, ScreenScroll, SettingsLists } from "./design-ui";

// The グループ tab: which of its screens shows and how one leads to the
// next. The screens have files of their own, as the native apps' views:
// the hub (design-group-hub), chats (-chat), everyone's shifts (-shifts),
// joining and inviting (-join) and a group's settings (-settings), with
// the pieces they share (-parts) and the data behind them (-data).

type Page =
  | { name: "hub" }
  // `from` is the chat that opened it, to go back there.
  // `person`, whom 1人ずつ opens on; `changed`, each member's days
  // changed and not seen before it opened, dotted (#1316).
  | {
      name: "shifts";
      month?: Date;
      day?: Date;
      from?: string;
      person?: string;
      changed?: Record<string, string[]>;
    }
  // Every change of the members' shifts, newest first.
  | { name: "changes" }
  // `from` is the chat whose member picture opened it, to go back there;
  // `attach` is days brought from the shift table to share, set above
  // the composer until sent.
  // `sharedFirst` opens it on its last shared day rather than its latest line.
  | {
      name: "chat";
      chatId: string;
      from?: string;
      attach?: Date[];
      sharedFirst?: boolean;
      // How many lines were unread as it opened, for ここから新着.
      unread?: number;
    }
  | { name: "invite" }
  | { name: "new" }
  // `from` is the chat whose title opened it, to go back there.
  | { name: "settings"; from?: string }
  // Reading a group's QR code to join it.
  | { name: "scan" }
  // And the invitation it read, to join, or one tapped in a chat; closing
  // it goes `back` there.
  | { name: "join"; back?: Page };

// `shiftChange` opens as a notification of the sample's shifts changing
// does (lib/design-shift-notice.ts).
export type GroupStart = "hub" | "shifts" | "chat" | "message" | "shiftChange";

export function DesignGroup({
  schedule,
  patterns,
  profile,
  onTab,
  initialGroupId = "family",
  initialPage = "hub",
  others,
  scanResult = "invite",
  photoSend = "ok",
  photoFetch = "ok",
}: {
  schedule: Schedule;
  patterns: Pattern[];
  profile: Profile;
  // The group to open on, like one just joined from a link.
  initialGroupId?: string;
  // Its hub, or straight on its shift table or its group chat, as the top
  // page shows them; message is the group chat at its latest line, as a
  // notification of it opens it.
  initialPage?: GroupStart;
  // How many of a group's other members are in it so far, in the samples'
  // order, where a page shows them joining one by one; everyone without.
  others?: number;
  // What the QR page finds, as 比べる案 sets it.
  scanResult?: ScanResult;
  // Whether a photo's upload goes through, as 比べる案 sets it.
  photoSend?: PhotoSend;
  // Whether others' photos come the first time, as 比べる案 sets it.
  photoFetch?: PhotoFetch;

  onTab: (tab: Tab) => void;
}) {
  const groups = useUser((state) => state.groups);
  const setGroups = useUser((state) => state.setGroups);
  const setProfile = useUser((state) => state.setProfile);
  const [groupId, setGroupId] = useState(initialGroupId);
  const chats = useUser((state) => state.chats);
  const setChats = useUser((state) => state.setChats);
  const mentionsWhenMuted = useUser((state) => state.mentionsWhenMuted);
  // The table layout each group was last seen in.
  const [layouts, setLayouts] = useState<Record<string, Layout>>(() =>
    initialPage === "shiftChange"
      ? { [sampleShiftNotice.groupId]: "person" }
      : {}
  );
  // The changes of the members' shifts already seen, as a chat's lines
  // read; the sample's notification opens its own as seen.
  const [seen, setSeen] = useState<string[]>(() =>
    initialPage === "shiftChange"
      ? [...sampleSeenChanges, sampleShiftNotice.id]
      : sampleSeenChanges
  );
  const [page, setPage] = useState<Page>(() => {
    if (initialPage === "chat") {
      return { chatId: groupChat, name: "chat", sharedFirst: true };
    }
    if (initialPage === "message") {
      return { chatId: groupChat, name: "chat" };
    }
    if (initialPage === "shiftChange") {
      const [first] = sampleShiftNotice.changes;
      return {
        changed: changedDaysOf([sampleShiftNotice]),
        month: new Date(first.date.getFullYear(), first.date.getMonth(), 1),
        name: "shifts",
        person: sampleShiftNotice.memberId,
      };
    }
    return { name: initialPage };
  });

  // The member whose profile sheet is open.
  const [profileOf, setProfileOf] = useState<Member>();
  // A member being reported from their profile, which closes for it.
  const [reportOf, setReportOf] = useState<Member>();
  // Members taken out of each group, by group id.
  const [removed, setRemoved] = useState<Record<string, string[]>>({});
  const toast = useContext(ToastContext);
  const meIn = (id: string) => {
    const found = groups.find((item) => item.id === id);
    const shown = found ? profileIn(found, profile) : profile;
    return meFrom(schedule, patterns, shown.photo, shown.name);
  };
  const membersOf = (id: string): Member[] => [
    meIn(id),
    ...sampleOthers(id).slice(0, others),
  ];
  const chatOf = (id: string, chatId: string): Chat =>
    chats[chatKey(id, chatId)] ?? { messages: [], unread: 0 };
  const addNotice = (id: string, notice: string) => {
    setChats((all) => withNotice(all, id, notice));
  };
  const scanPage = (
    <ScanPage
      onClose={() => {
        setPage({ name: "hub" });
      }}
      result={scanResult}
      onRead={() => {
        setPage({ name: "hub" });
        const invited = sampleInvite().group;
        if (groups.some((item) => item.id === invitedGroupId)) {
          setGroupId(invitedGroupId);
          toast(`「${invited}」にはもう参加しています`);
        } else {
          setPage({ name: "join" });
        }
      }}
    />
  );
  // It takes the scanner's place, as LINE goes on from a read code.
  const joinPage = (
    <SettingsLists>
      <JoinScreen
        onClose={() => {
          setPage((page.name === "join" && page.back) || { name: "hub" });
        }}
        onJoin={(joined) => {
          setGroups([...groups, joined]);
          setGroupId(joined.id);
          setPage({ name: "hub" });
          toast(`「${joined.name}」に参加しました`);
        }}
        profile={profile}
      />
    </SettingsLists>
  );
  const onScan = () => {
    setPage({ name: "scan" });
  };
  // What an invitation link in a chat opens, as the server would answer:
  // the sample invitation, or nothing for a link that no longer works.
  const inviteOf = (code: string): InviteLook | undefined => {
    if (code !== sampleInviteCode) {
      return;
    }
    const invite = sampleInvite();
    return {
      joined: groups.some((item) => item.id === invitedGroupId),
      mark: invite.mark,
      members: invite.members.length,
      name: invite.group,
    };
  };
  // An invitation tapped in a chat opens in the app, as a read QR code
  // does: its join screen, or the group once you are in it.
  const openInvite = (code: string) => {
    const invite = inviteOf(code);
    if (!invite) {
      toast("この招待リンクは使えません", "problem");
      return;
    }
    if (invite.joined) {
      setGroupId(invitedGroupId);
      setPage({ name: "hub" });
      return;
    }
    setPage({ back: page, name: "join" });
  };

  const newGroupPage = (
    <SettingsLists>
      <NewGroupPage
        onBack={() => {
          setPage({ name: "hub" });
        }}
        onCreate={({ mine: picked, ...created }) => {
          const id = `group-${groups.length}`;
          // With no usual name yet, the name and face become the usual
          // ones, which the group then shows as anyone's.
          const first = profile.name === "";
          if (first) {
            // A usual photo stays unless one was picked or it was taken off.
            setProfile(profileIn({ ...created, id, mine: picked }, profile));
          }
          const mine = first ? undefined : picked;
          setGroups([...groups, { ...created, id, mine }]);
          if (created.endsAt !== undefined) {
            const by = profileIn({ ...created, id, mine: picked }, profile);
            addNotice(id, endSetNotice(by.name, created.endsAt));
          }
          setGroupId(id);
          setPage({ name: "invite" });
        }}
        freeColor={nextGroupColor(groups.map((item) => item.mark))}
        profile={profile}
      />
    </SettingsLists>
  );

  // In no group yet, or none left: what sharing looks like, and the two
  // ways in.
  if (groups.length === 0) {
    if (page.name === "scan") {
      return scanPage;
    }
    if (page.name === "join") {
      return joinPage;
    }
    return (
      <Screen>
        <ScreenScroll>
          {page.name === "new" ? (
            newGroupPage
          ) : (
            <NoGroups
              onNew={() => {
                setPage({ name: "new" });
              }}
              onScan={onScan}
            />
          )}
        </ScreenScroll>
        {page.name !== "new" && <TabBar active="group" onSelect={onTab} />}
      </Screen>
    );
  }

  const summary = groups.find((item) => item.id === groupId) ?? groups[0];
  const group: Group = {
    ...summary,
    members: membersOf(summary.id).filter(
      (member) => !removed[summary.id]?.includes(member.id)
    ),
  };
  // Those taken out of it, whose lines and one-to-one chats stay.
  const formerMembers = membersOf(group.id).filter((member) =>
    removed[group.id]?.includes(member.id)
  );
  const gone = formerMembers.find(
    (member) => page.name === "chat" && member.id === page.chatId
  );
  // The members' shift changes, and the table opened on them: every one
  // not seen yet is dotted there, and seen once it is; a change picked
  // opens 1人ずつ on its member and month, dotted even if seen before.
  const changes = changesOf(group.id);
  const openShifts = (extra: { batch?: ShiftChangeBatch; day?: Date } = {}) => {
    const { batch, day } = extra;
    const shown = changes.filter(
      (item) => !seen.includes(item.id) || item.id === batch?.id
    );
    setSeen([...seen, ...shown.map((item) => item.id)]);
    const from = day ?? batch?.changes[0]?.date;
    if (batch) {
      setLayouts({ ...layouts, [group.id]: "person" });
    }
    setPage({
      changed: changedDaysOf(shown),
      day,
      month: from && new Date(from.getFullYear(), from.getMonth(), 1),
      name: "shifts",
      person: batch?.memberId,
    });
  };
  // Turns one of this group's chats' notifications off or back on.
  const setMuted = (chatId: string, muted: boolean) => {
    setGroups(
      groups.map((item) =>
        item.id === group.id ? withMuted(item, chatId, muted) : item
      )
    );
  };
  // A day shared from the shift table opens the group chat with the day
  // set above the composer, as sharing into a chat app does: nothing
  // reaches everyone until you send it, with a word if you like.
  const shareDay = (date: Date) => {
    const key = chatKey(group.id, groupChat);
    setChats({
      ...chats,
      [key]: { ...chatOf(group.id, groupChat), unread: 0 },
    });
    setPage({ attach: [date], chatId: groupChat, name: "chat" });
  };
  const removeMember = (member: Member) => {
    setProfileOf(undefined);
    setRemoved({
      ...removed,
      [group.id]: [...(removed[group.id] ?? []), member.id],
    });
    addNotice(
      group.id,
      `${profileIn(group, profile).name}が${member.name}をグループから外しました`
    );
    toast(`${member.name}を外しました`);
  };
  const openChat = (chatId: string, from?: string) => {
    setProfileOf(undefined);
    const chat = chatOf(group.id, chatId);
    setChats({
      ...chats,
      [chatKey(group.id, chatId)]: { ...chat, unread: 0 },
    });
    setPage({ chatId, from, name: "chat", unread: chat.unread });
  };
  // Tapping a member opens their profile, where a one-to-one chat starts.
  const onMember = (member: Member) => {
    if (!member.me) {
      setProfileOf(member);
    }
  };
  const memberSheet = (
    <>
      <ReportSheet
        member={reportOf}
        onClose={() => {
          setReportOf(undefined);
        }}
        sends={`${reportOf?.name ?? ""}の名前とアイコン`}
        what={reportOf?.name}
      />
      <MemberSheet
        group={group}
        member={profileOf}
        onClose={() => {
          setProfileOf(undefined);
        }}
        onRemove={page.name === "settings" ? removeMember : undefined}
        onReport={(member) => {
          setProfileOf(undefined);
          setReportOf(member);
        }}
        onMessage={
          // Already in the one-to-one chat with them: nothing to open.
          page.name === "chat" && page.chatId === profileOf?.id
            ? undefined
            : (member) => {
                openChat(
                  member.id,
                  page.name === "chat" ? page.chatId : undefined
                );
              }
        }
      />
    </>
  );

  const unreadOf = (id: string) => {
    const found = groups.find((item) => item.id === id);
    return found ? groupUnread(chats, found, mentionsWhenMuted) : 0;
  };

  if (page.name === "scan") {
    return scanPage;
  }

  if (page.name === "join") {
    return joinPage;
  }

  if (page.name === "chat") {
    const key = chatKey(group.id, page.chatId);
    return (
      <>
        <GroupChatPage
          inviteOf={inviteOf}
          onInvite={openInvite}
          attach={page.attach}
          photoFetch={photoFetch}
          photoSend={photoSend}
          sharedFirst={page.sharedFirst}
          unreadAtOpen={page.unread}
          backLabel={page.from ? chatTitle(group, page.from) : group.name}
          chat={chatOf(group.id, page.chatId)}
          formerMembers={formerMembers}
          gone={gone}
          group={group}
          onMember={onMember}
          onBack={() => {
            setPage(
              page.from ? { chatId: page.from, name: "chat" } : { name: "hub" }
            );
          }}
          onChange={(messages) => {
            setChats({ ...chats, [key]: { messages, unread: 0 } });
          }}
          onDraft={(draft) => {
            setChats((all) => ({
              ...all,
              [key]: {
                ...(key in all ? all[key] : { messages: [], unread: 0 }),
                draft,
              },
            }));
          }}
          onOpenDay={(date) => {
            setPage({
              from: page.chatId,
              month: new Date(date.getFullYear(), date.getMonth(), 1),
              name: "shifts",
            });
          }}
          people={
            page.chatId === groupChat
              ? group.members
              : [...group.members, ...formerMembers].filter(
                  (member) => member.me || member.id === page.chatId
                )
          }
          isGroup={page.chatId === groupChat}
          // The title opens who the chat is with: the group's settings
          // and members, or the other member's profile, where blocking
          // and reporting wait in ⋯ when a chat goes wrong.
          onTitle={() => {
            if (page.chatId === groupChat) {
              setPage({ from: page.chatId, name: "settings" });
              return;
            }
            const other = group.members.find(
              (member) => member.id === page.chatId
            );
            if (other) {
              onMember(other);
            }
          }}
          title={
            page.chatId === groupChat
              ? group.name
              : (gone?.name ?? chatTitle(group, page.chatId))
          }
          onShifts={
            page.chatId === groupChat
              ? () => {
                  setPage({ from: page.chatId, name: "shifts" });
                }
              : undefined
          }
          muted={isMuted(group, page.chatId)}
          onMuted={(muted) => {
            setMuted(page.chatId, muted);
            toast(muted ? "通知をオフにしました" : "通知をオンにしました");
          }}
        />
        {memberSheet}
      </>
    );
  }

  return (
    <Screen>
      {page.name === "hub" ? (
        <div className={hub.layout}>
          <GroupRail
            groups={groups}
            onNew={() => {
              setPage({ name: "new" });
            }}
            onScan={onScan}
            onSelect={setGroupId}
            selected={group.id}
            // As a chat turned off counts for nothing here, a group whose
            // shift changes are turned off is not dotted; inside it, they
            // show all the same.
            changedIn={(id) =>
              groups.find((item) => item.id === id)?.mutedShifts !== true &&
              changesOf(id).some((batch) => !seen.includes(batch.id))
            }
            unreadOf={unreadOf}
          />
          <ScreenScroll beside>
            <GroupHub
              chatOf={(chatId) => chatOf(group.id, chatId)}
              formerMembers={formerMembers}
              group={group}
              onChat={(chatId) => {
                openChat(chatId);
              }}
              onInvite={() => {
                setPage({ name: "invite" });
              }}
              onSettings={() => {
                setPage({ name: "settings" });
              }}
              onShifts={() => {
                openShifts();
              }}
              onShiftsDay={(date) => {
                openShifts({ day: date });
              }}
              latestChange={changes[0] && changedAtText(changes[0].at)}
              // While some are not seen, 最近の変更's すべて見る leads
              // there instead.
              onHistory={
                group.members.length > 1 &&
                changes.every((batch) => seen.includes(batch.id))
                  ? () => {
                      setPage({ name: "changes" });
                    }
                  : undefined
              }
              recent={
                <RecentChanges
                  changes={changes}
                  group={group}
                  onAll={() => {
                    setPage({ name: "changes" });
                  }}
                  onOpen={(batch) => {
                    openShifts({ batch });
                  }}
                  seen={seen}
                />
              }
            />
          </ScreenScroll>
        </div>
      ) : (
        <ScreenScroll>
          {page.name === "shifts" && (
            <ShiftsPage
              backLabel={page.from ? chatTitle(group, page.from) : group.name}
              changes={changes}
              group={{
                ...group,
                members: group.members.map((member) => ({
                  ...member,
                  changed: page.changed?.[member.id],
                })),
              }}
              person={page.person}
              layout={layouts[group.id] ?? defaultLayout(group.members.length)}
              day={page.day}
              month={page.month}
              onBack={() => {
                setPage(
                  page.from
                    ? { chatId: page.from, name: "chat" }
                    : { name: "hub" }
                );
              }}
              onLayout={(layout) => {
                setLayouts({ ...layouts, [group.id]: layout });
              }}
              onShareDay={shareDay}
            />
          )}
          {page.name === "changes" && (
            <ChangesPage
              changes={changes}
              group={group}
              onBack={() => {
                setPage({ name: "hub" });
              }}
              onOpen={(batch) => {
                openShifts({ batch });
              }}
              seen={seen}
            />
          )}
          {page.name === "settings" && (
            <SettingsLists>
              <GroupSettingsPage
                group={group}
                freeColor={nextGroupColor(
                  groups
                    .filter((item) => item.id !== group.id)
                    .map((item) => item.mark)
                )}
                onLeave={() => {
                  const rest = groups.filter((item) => item.id !== group.id);
                  setGroups(rest);
                  if (rest.length > 0) {
                    setGroupId(rest[0].id);
                  }
                  setPage({ name: "hub" });
                  toast(`「${group.name}」から抜けました`);
                }}
                onMember={onMember}
                onBack={() => {
                  setPage(
                    page.from
                      ? { chatId: page.from, name: "chat" }
                      : { name: "hub" }
                  );
                }}
                onChange={(mine) => {
                  setGroups(
                    groups.map((item) =>
                      item.id === group.id ? { ...item, mine } : item
                    )
                  );
                }}
                onEnd={(endsAt) => {
                  setGroups(
                    groups.map((item) =>
                      item.id === group.id ? { ...item, endsAt } : item
                    )
                  );
                  const by = profileIn(group, profile).name;
                  addNotice(
                    group.id,
                    endsAt === undefined
                      ? endNotice({ by, kind: "endCleared" }, today)
                      : endSetNotice(by, endsAt)
                  );
                }}
                onMuted={(muted) => {
                  setMuted(groupChat, muted);
                }}
                onShiftsMuted={(mutedShifts) => {
                  setGroups(
                    groups.map((item) =>
                      item.id === group.id ? { ...item, mutedShifts } : item
                    )
                  );
                }}
                onInvite={() => {
                  setPage({ name: "invite" });
                }}
                onEdit={(edit) => {
                  setGroups(
                    groups.map((item) =>
                      item.id === group.id ? { ...item, ...edit } : item
                    )
                  );
                  const notice = editNotice(
                    profileIn(group, profile).name,
                    group,
                    edit
                  );
                  addNotice(group.id, notice);
                }}
                profile={profile}
              />
            </SettingsLists>
          )}
          {page.name === "invite" && (
            <InvitePage
              group={group}
              onBack={() => {
                setPage({ name: "hub" });
              }}
              onRemake={() => {
                addNotice(
                  group.id,
                  `${profileIn(group, profile).name}が招待リンクを作り直しました`
                );
              }}
            />
          )}
          {page.name === "new" && newGroupPage}
        </ScreenScroll>
      )}
      {page.name === "hub" && <TabBar active="group" onSelect={onTab} />}
      {memberSheet}
    </Screen>
  );
}

function defaultLayout(count: number): Layout {
  return count <= marksUpTo ? "days" : "weeks";
}

// The line the group chat gets when someone sets or moves its end.
function endSetNotice(by: string, endsAt: number) {
  return endNotice({ by, day: endDay(endsAt), kind: "endSet" }, today);
}

// The line the group chat gets when someone saves a new name or icon.
function editNotice(by: string, before: GroupEdit, after: GroupEdit) {
  const renamed = before.name !== after.name;
  const remarked = JSON.stringify(before.mark) !== JSON.stringify(after.mark);
  if (renamed && remarked) {
    return `${by}がグループ名を「${after.name}」にして、アイコンを変更しました`;
  }
  if (renamed) {
    return `${by}がグループ名を「${after.name}」に変更しました`;
  }
  return `${by}がグループのアイコンを変更しました`;
}
