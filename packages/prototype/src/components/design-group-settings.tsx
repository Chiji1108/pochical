import editCalendarSymbol from "@iconify-icons/material-symbols/edit-calendar-outline-rounded";
import notificationsSymbol from "@iconify-icons/material-symbols/notifications-outline-rounded";
import paletteSymbol from "@iconify-icons/material-symbols/palette-outline-rounded";
import personAddSymbol from "@iconify-icons/material-symbols/person-add-outline-rounded";
import { iconNames } from "@pochical/design/mark-icon-names";
import {
  groupMarkEmojis,
  groupMarkFallbackLetter,
  groupMarkHints,
  groupMarkIcons,
} from "@pochical/design/patterns";
import { fitsGroupName } from "@pochical/design/values";
import { css } from "@pochical/styled-system/css";
import { UserPlus, X } from "lucide-react";
import { useContext, useState } from "react";

import { groupChat, isMuted } from "../lib/design-group-data";
import type {
  Group,
  GroupMark,
  GroupMarkKind,
  GroupProfile,
  GroupSummary,
  Member,
  Profile,
} from "../lib/design-group-data";
import { useUser } from "../lib/design-user-store";
import { drawings } from "../lib/drawings";
import {
  aMonthOn,
  endDay,
  endNote,
  endsAt,
  endWords,
  firstEndDay,
  today,
} from "../lib/group-end";
import { firstCharacter } from "../lib/text-limits";
import {
  Choice,
  ChoiceGrid,
  colorGrid,
  markGrid,
  Segment,
  SegmentedControl,
} from "./design-choices";
import { EmojiPickerSheet } from "./design-emoji-picker";
import {
  DayInput,
  LimitedInput,
  MarkLetterInput,
  markValue,
} from "./design-fields";
import {
  Avatar,
  GroupIcon,
  PhotoAvatar,
  PhotoEditor,
  PhotoPicker,
  hub,
  markFrame,
  markPart,
} from "./design-group-parts";
import { HeaderAction, PageHeader } from "./design-header";
import { IconPickerSheet } from "./design-icon-picker";
import { List, ListRow, SwitchRow } from "./design-list";
import { OtherChoicesButton, withPicked } from "./design-look-editor";
import { ConfirmDialog } from "./design-sheet";
import {
  DestructiveButton,
  fieldLabel,
  IconButton,
  Note,
  Section,
  SegmentedContext,
} from "./design-ui";
import { useMarkColors, nextColor } from "./shift-mark";

// A group's settings: its name and mark, your profile in it, and making
// a new group.

// The same rounded square as the rail, small, before a row's name.
const smallMarkFrame = css({
  bg: "background.card",
  borderRadius: "sm",
  display: "grid",
  height: "28px",
  overflow: "hidden",
  placeItems: "center",
  width: "28px",
});

// How you appear in one group, starting from your usual profile, and who
// else is in it.
export function GroupSettingsPage({
  group,
  freeColor,
  profile,
  onChange,
  onEdit,
  onEnd,
  onMuted,
  onShiftsMuted,
  onInvite,
  onBack,
  onMember,
  onLeave,
}: {
  group: Group;
  // The first color the user's other groups do not use, for its mark.
  freeColor: number;
  profile: Profile;
  onMuted: (muted: boolean) => void;
  onShiftsMuted: (muted: boolean) => void;
  onMember?: (member: Member) => void;
  onLeave: () => void;
  onChange: (mine: GroupProfile | undefined) => void;
  // The group's end set, changed or taken away (undefined).
  onEnd: (endsAt: number | undefined) => void;
  onEdit: (edit: GroupEdit) => void;
  onInvite: () => void;
  onBack: () => void;
}) {
  const [view, setView] = useState<"settings" | "edit" | "end" | "profile">(
    "settings"
  );
  const mentionsWhenMuted = useUser((state) => state.mentionsWhenMuted);
  const [leaving, setLeaving] = useState(false);
  const segmented = useContext(SegmentedContext);
  const shown = profileIn(group, profile);
  if (view === "edit") {
    return (
      <GroupEditPage
        group={group}
        freeColor={freeColor}
        onCancel={() => {
          setView("settings");
        }}
        onSave={(edit) => {
          onEdit(edit);
          setView("settings");
        }}
      />
    );
  }
  if (view === "end") {
    return (
      <GroupEndPage
        endsAt={group.endsAt}
        onCancel={() => {
          setView("settings");
        }}
        onSave={(end) => {
          onEnd(end);
          setView("settings");
        }}
      />
    );
  }
  if (view === "profile") {
    return (
      <GroupProfilePage
        back="グループの設定"
        group={group}
        onBack={() => {
          setView("settings");
        }}
        onChange={onChange}
        profile={profile}
      />
    );
  }
  return (
    <>
      <PageHeader back={group.name} onBack={onBack} title="グループの設定" />
      <Section title="グループ">
        <List>
          <ListRow
            onClick={() => {
              setView("edit");
            }}
            label={group.name}
            truncate
            value="編集"
            leading={
              <>
                <span className={smallMarkFrame}>
                  <GroupIcon mark={group.mark} size={16} />
                </span>
              </>
            }
          />
          <GroupEndRow
            endsAt={group.endsAt}
            onOpen={() => {
              setView("end");
            }}
          />
        </List>
        <Note>
          グループ名とアイコンは、メンバー全員に表示されます。
          {group.endsAt !== undefined && endNote}
        </Note>
      </Section>
      <Section title="このグループでのあなた">
        <List>
          <GroupProfileRow
            group={group}
            onOpen={() => {
              setView("profile");
            }}
            profile={profile}
          />
        </List>
      </Section>
      {/* The group chat's, as LINE keeps a room's 通知 in its settings;
          the same switch is in 設定's チャット with every group's. A
          one-to-one chat has its own, in its menu. Beside it, the members'
          shifts (#1316), which the server gathers into one notification a
          few minutes after someone stops entering. Each says under its
          switch what it leaves out or gathers, so a note under both does
          not seem to speak of the last. */}
      <Section title="通知">
        <List>
          <SwitchRow
            checked={!isMuted(group, groupChat)}
            detail={
              mentionsWhenMuted ? "オフでも、メンションは届きます" : undefined
            }
            label="全体チャットの通知"
            onChange={(on) => {
              onMuted(!on);
            }}
            symbol={notificationsSymbol}
          />
          <SwitchRow
            checked={group.mutedShifts !== true}
            detail="入力のあと数分でまとめてお知らせ"
            label="シフトの変更の通知"
            onChange={(on) => {
              onShiftsMuted(!on);
            }}
            symbol={editCalendarSymbol}
          />
        </List>
      </Section>
      <Section title="メンバー">
        <List>
          {group.members.map((member) => (
            <ListRow
              key={member.id}
              label={<>{member.me ? `${shown.name}（自分）` : member.name}</>}
              truncate
              onClick={
                onMember && !member.me
                  ? () => {
                      onMember(member);
                    }
                  : undefined
              }
              leading={
                <>
                  <Avatar member={member} />
                </>
              }
            />
          ))}
          <ListRow
            onClick={onInvite}
            label="メンバーを招待"
            leading={
              segmented ? undefined : (
                <UserPlus
                  aria-hidden="true"
                  className={hub.rowIcon}
                  size={18}
                />
              )
            }
            symbol={personAddSymbol}
          />
        </List>
      </Section>
      <DestructiveButton
        onClick={() => {
          setLeaving(true);
        }}
      >
        このグループから抜ける
      </DestructiveButton>
      {leaving && (
        <ConfirmDialog
          action="抜ける"
          message={`「${group.name}」のシフトとチャットが見られなくなります。もう一度入るには、招待してもらう必要があります。`}
          onCancel={() => {
            setLeaving(false);
          }}
          onConfirm={() => {
            setLeaving(false);
            onLeave();
          }}
          title="グループから抜けますか？"
        />
      )}
    </>
  );
}

export type GroupEdit = { name: string; mark: GroupMark };

// The group's end as a row, in its settings and where a group is made:
// the day it ends, or なし.
function GroupEndRow({
  endsAt: end,
  onOpen,
}: {
  endsAt: number | undefined;
  onOpen: () => void;
}) {
  return (
    <ListRow
      label="終了日"
      onClick={onOpen}
      value={end === undefined ? "なし" : endWords(endDay(end), today)}
    />
  );
}

// The group's end (spec/sync-protocol.md, A group's end): a draft until
// 保存, as its name and icon are, so a day tapped on the way reaches no
// one. Any member sets it, moves it or takes it away.
function GroupEndPage({
  endsAt: end,
  onCancel,
  onSave,
}: {
  endsAt: number | undefined;
  onCancel: () => void;
  onSave: (endsAt: number | undefined) => void;
}) {
  const [on, setOn] = useState(end !== undefined);
  const [day, setDay] = useState(end === undefined ? aMonthOn : endDay(end));
  const draft = on ? endsAt(day) : undefined;
  return (
    <>
      <PageHeader
        leading={
          <IconButton label="キャンセル" onClick={onCancel}>
            <X aria-hidden="true" size={22} />
          </IconButton>
        }
        trailing={
          <HeaderAction
            disabled={draft === end}
            prominent
            onClick={() => {
              onSave(draft);
            }}
          >
            保存
          </HeaderAction>
        }
        title="終了日"
      />
      <List>
        <SwitchRow checked={on} label="終了日をつける" onChange={setOn} />
        {on && (
          <ListRow
            label="日付"
            control={
              <>
                <DayInput
                  label="日付"
                  min={firstEndDay(today)}
                  onValueChange={setDay}
                  value={day}
                />
              </>
            }
          />
        )}
      </List>
      <Note>
        {endNote}
        チャット、写真、シフトの共有も消え、元に戻せません。終了日は、メンバーならだれでも変更できます。
      </Note>
    </>
  );
}

// The group's name and icon, which everyone in it sees: changes stay a
// draft until 保存, so picking a photo or an emoji on the way reaches no
// one.
function GroupEditPage({
  group,
  freeColor,
  onCancel,
  onSave,
}: {
  group: GroupEdit;
  freeColor: number;
  onCancel: () => void;
  onSave: (edit: GroupEdit) => void;
}) {
  const [name, setName] = useState(group.name);
  const [mark, setMark] = useState(group.mark);
  const [editingMark, setEditingMark] = useState(false);
  const draft = { mark, name: name.trim() };
  const changed =
    draft.name !== group.name ||
    JSON.stringify(mark) !== JSON.stringify(group.mark);
  const canSave = changed && fitsGroupName(draft.name);
  if (editingMark) {
    return (
      <GroupMarkPage
        back="グループを編集"
        mark={mark}
        name={name}
        freeColor={freeColor}
        onBack={() => {
          setEditingMark(false);
        }}
        onChange={setMark}
      />
    );
  }
  return (
    <>
      <PageHeader
        leading={
          <IconButton label="キャンセル" onClick={onCancel}>
            <X aria-hidden="true" size={22} />
          </IconButton>
        }
        trailing={
          <HeaderAction
            disabled={!canSave}
            prominent
            onClick={() => {
              onSave(draft);
            }}
          >
            保存
          </HeaderAction>
        }
        title="グループを編集"
      />
      <List>
        <ListRow
          label="グループ名"
          control={
            <>
              <LimitedInput
                align="end"
                look="inline"
                kind="groupName"
                onValueChange={setName}
                placeholder="例：家族"
                value={name}
              />
            </>
          }
        />
        <MarkRow
          mark={mark}
          onOpen={() => {
            setEditingMark(true);
          }}
        />
      </List>
    </>
  );
}

// How you appear in a group, as a row that opens GroupProfilePage: the
// same in the group's settings, on the invitation to join it and where
// one is made.
export function GroupProfileRow({
  group,
  profile,
  onOpen,
}: {
  group: GroupSummary;
  profile: Profile;
  onOpen: () => void;
}) {
  const shown = profileIn(group, profile);
  const sameOrOwn = group.mine ? "このグループだけ" : "いつもと同じ";
  return (
    <ListRow
      onClick={onOpen}
      label={shown.name || "名前を入れてください"}
      truncate
      // With no usual name yet there is no usual one to be the same as:
      // the row says nothing there.
      value={profile.name === "" ? undefined : sameOrOwn}
      leading={
        <>
          <PhotoAvatar name={shown.name} photo={shown.photo} size={28} />
        </>
      }
    />
  );
}

// How you appear in this group. It is yours, so changes apply at once. An
// empty name or no photo of its own means the usual ones from settings.
// Before joining a group or making one, it changes what going on will
// keep, and `going` starts its note with what going on is.
export function GroupProfilePage({
  group,
  profile,
  back,
  going = "",
  onChange,
  onBack,
}: {
  group: GroupSummary;
  profile: Profile;
  back: string;
  going?: Going;
  onChange: (mine: GroupProfile | undefined) => void;
  onBack: () => void;
}) {
  const mine = group.mine ?? {};
  const shown = profileIn(group, profile);
  const update = (change: GroupProfile) => {
    const next = { ...mine, ...change };
    const plain =
      (next.name === undefined || next.name === profile.name) &&
      next.photo === undefined &&
      !next.noPhoto;
    onChange(plain ? undefined : next);
  };
  const usualPhoto = mine.photo === undefined && !mine.noPhoto;
  return (
    <>
      <PageHeader back={back} onBack={onBack} title={profileTitle(profile)} />
      <PhotoEditor
        name={shown.name}
        onRemove={
          shown.photo
            ? () => {
                update({ noPhoto: true, photo: undefined });
              }
            : undefined
        }
        onUpload={(photo) => {
          update({ noPhoto: false, photo });
        }}
        onUsual={
          usualPhoto
            ? undefined
            : () => {
                update({ noPhoto: false, photo: undefined });
              }
        }
        photo={shown.photo}
        size={88}
      />
      <List className={hub.profileList}>
        <ListRow
          label="名前"
          control={
            <>
              <LimitedInput
                align="end"
                look="inline"
                kind="personName"
                onValueChange={(name) => {
                  update({ name: name || undefined });
                }}
                placeholder={profile.name || "例：さくら"}
                value={mine.name ?? ""}
              />
            </>
          }
        />
      </List>
      <GroupProfileNote going={going} group={group} profile={profile} />
    </>
  );
}

// What going on does with the name and face: with no usual name yet they
// become the usual ones, else they are this group's alone.
function GroupProfileNote({
  group,
  profile,
  going,
}: {
  group: GroupSummary;
  profile: Profile;
  going: Going;
}) {
  return profile.name === "" ? (
    <Note>
      {going}
      この名前と写真がいつもの名前と写真になり、ほかのグループでも使われます。設定
      › プロフィールで変えられます。
    </Note>
  ) : (
    <Note>
      {going}
      {group.name || "このグループ"}
      の人にだけ、この名前と写真で表示されます。名前が空欄なら「
      {profile.name}
      」、写真を入れなければいつもの写真のままです。
    </Note>
  );
}

// What going on is, as the note starts: none where the group is yours
// already.
type Going = "" | "参加すると、" | "作ると、";

// How you will appear in a group you are joining or making: its heading,
// GroupProfileRow, and, with no usual name yet, what going on does with
// the name and face, as the row's page says it.
export function GroupProfileSection({
  group,
  profile,
  going,
  onOpen,
}: {
  group: GroupSummary;
  profile: Profile;
  going: Going;
  onOpen: () => void;
}) {
  return (
    <Section title={profileTitle(profile)}>
      <List>
        <GroupProfileRow group={group} onOpen={onOpen} profile={profile} />
      </List>
      {profile.name === "" && (
        <GroupProfileNote going={going} group={group} profile={profile} />
      )}
    </Section>
  );
}

// The face someone first asked for their name and photo starts with, with
// no usual name and no usual photo yet: one of the drawings, picked at
// random once as the screen opens. It is theirs as they go on, as if they
// had picked it, and theirs to change or take off before that, which never
// brings one back.
export function firstFace(profile: Profile): GroupProfile | undefined {
  if (profile.name !== "" || profile.photo !== undefined) {
    return undefined;
  }
  const drawing = drawings[Math.floor(Math.random() * drawings.length)];
  return drawing && { photo: drawing.src };
}

// What the name and face are asked as: this group's, or, with no usual
// name yet, the usual ones joining keeps.
export function profileTitle(profile: Profile): string {
  return profile.name === "" ? "あなたの名前と写真" : "このグループでのあなた";
}

// Your name and picture in a group: its own, or the usual ones.
export function profileIn(
  group: Omit<Group, "members">,
  profile: Profile
): Profile {
  const { mine } = group;
  return {
    name: mine?.name || profile.name,
    photo: mine?.noPhoto ? undefined : (mine?.photo ?? profile.photo),
  };
}

function letterOfName(name: string) {
  return firstCharacter(name) || groupMarkFallbackLetter;
}

// From the name alone: a fitting emoji, or else its first letter.
export function guessGroupMark(name: string, color: number): GroupMark {
  const hint = groupMarkHints.find(({ words }) =>
    words.some((word) => name.includes(word))
  );
  return hint
    ? { emoji: hint.emoji, kind: "emoji" }
    : { color, kind: "letter", text: letterOfName(name) };
}

// The icon's or letters' color; none for an emoji or a photo, which bring
// colors of their own.
function colorOfMark(mark: GroupMark) {
  return mark.kind === "icon" || mark.kind === "letter"
    ? mark.color
    : undefined;
}

// The color a group's icon or letters start in: as a new pattern's,
// counting only the groups drawn in a color.
export function nextGroupColor(marks: GroupMark[]) {
  return nextColor(marks.flatMap((mark) => colorOfMark(mark) ?? []));
}

// The marks offered first, a row of eight for each kind as a pattern's
// are (design/src/patterns.ts).
const groupIcons = groupMarkIcons;
const groupEmojis = groupMarkEmojis;

// A photo is uploaded from the picture itself, as with your profile, so
// only the marks made here have tabs.
type DrawnMarkKind = Exclude<GroupMarkKind, "photo">;

const markKinds: { kind: DrawnMarkKind; label: string }[] = [
  { kind: "icon", label: "アイコン" },
  { kind: "emoji", label: "絵文字" },
  { kind: "letter", label: "文字" },
];

// One page to pick the group's mark: a kind, then one choice of it.
function GroupMarkPage({
  back,
  name,
  mark,
  freeColor,
  onBack,
  onChange,
}: {
  back: string;
  name: string;
  mark: GroupMark;
  // The color an icon or letters start in when the mark has none, an
  // emoji or a photo: the first one the other groups do not use.
  freeColor: number;
  onBack: () => void;
  onChange: (mark: GroupMark) => void;
}) {
  // No tab is picked while the mark is a photo.
  const [kind, setKind] = useState<DrawnMarkKind | undefined>(
    mark.kind === "photo" ? undefined : mark.kind
  );
  const [pickingEmoji, setPickingEmoji] = useState(false);
  const [pickingIcon, setPickingIcon] = useState(false);
  const color = colorOfMark(mark) ?? freeColor;
  const letter = mark.kind === "letter" ? mark.text : letterOfName(name);
  return (
    <>
      <PageHeader back={back} onBack={onBack} title="アイコン" />
      {/* Drawn marks are picked with the tabs below, so the sheet only
          brings in a photo. */}
      <PhotoPicker
        label={mark.kind === "photo" ? "写真を変更" : "写真を使う"}
        onPhoto={(photo) => {
          onChange({ kind: "photo", photo });
          setKind(undefined);
        }}
        shape="square"
        picture={
          <span className={markFrame({ size: "large" })}>
            <GroupIcon mark={mark} size={40} />
          </span>
        }
      />
      <SegmentedControl
        label="アイコンの種類"
        onValueChange={setKind}
        value={kind ?? null}
      >
        {markKinds.map((option) => (
          <Segment key={option.kind} value={option.kind}>
            {option.label}
          </Segment>
        ))}
      </SegmentedControl>
      {kind === "emoji" && (
        <>
          <ChoiceGrid
            className={markGrid}
            label="絵文字"
            onValueChange={(emoji) => {
              onChange({ emoji, kind: "emoji" });
            }}
            value={mark.kind === "emoji" ? mark.emoji : null}
          >
            {withPicked(
              groupEmojis,
              mark.kind === "emoji" ? mark.emoji : undefined
            ).map((emoji) => (
              <Choice
                className={markPart.choiceEmoji}
                key={emoji}
                value={emoji}
              >
                {emoji}
              </Choice>
            ))}
          </ChoiceGrid>
          <OtherChoicesButton
            onClick={() => {
              setPickingEmoji(true);
            }}
          >
            ほかの絵文字を選ぶ
          </OtherChoicesButton>
          <EmojiPickerSheet
            onOpenChange={setPickingEmoji}
            onPick={(emoji) => {
              onChange({ emoji, kind: "emoji" });
            }}
            open={pickingEmoji}
          />
        </>
      )}
      {kind === "icon" && (
        <>
          <ChoiceGrid
            className={markGrid}
            label="アイコン"
            onValueChange={(icon) => {
              onChange({ color, icon, kind: "icon" });
            }}
            value={mark.kind === "icon" ? mark.icon : null}
          >
            {withPicked(
              groupIcons,
              mark.kind === "icon" ? mark.icon : undefined
            ).map((icon) => (
              <Choice key={icon} label={iconNames[icon]} value={icon}>
                <GroupIcon
                  bare
                  mark={{ color, icon, kind: "icon" }}
                  size={22}
                />
              </Choice>
            ))}
          </ChoiceGrid>
          <OtherChoicesButton
            onClick={() => {
              setPickingIcon(true);
            }}
          >
            ほかのアイコンを選ぶ
          </OtherChoicesButton>
          <IconPickerSheet
            renderIcon={(icon) => (
              <GroupIcon bare mark={{ color, icon, kind: "icon" }} size={24} />
            )}
            onOpenChange={setPickingIcon}
            onPick={(icon) => {
              onChange({ color, icon, kind: "icon" });
            }}
            open={pickingIcon}
            picked={mark.kind === "icon" ? mark.icon : undefined}
          />
          <MarkColors
            color={color}
            onPick={(value) => {
              onChange(
                mark.kind === "icon"
                  ? { ...mark, color: value }
                  : { color: value, icon: groupIcons[0], kind: "icon" }
              );
            }}
          />
        </>
      )}
      {kind === "letter" && (
        <>
          <List>
            <ListRow
              label="文字"
              control={
                <MarkLetterInput
                  kind="groupMark"
                  onLetter={(text) => {
                    onChange({ color, kind: "letter", text });
                  }}
                  value={letter}
                />
              }
            />
          </List>
          <MarkColors
            color={color}
            onPick={(value) => {
              onChange({ color: value, kind: "letter", text: letter });
            }}
          />
        </>
      )}
      <Note>
        メンバー全員に、このアイコンがそのまま表示されます。スタイルの「シフトの見た目」には左右されません。
      </Note>
    </>
  );
}

function MarkColors({
  color,
  onPick,
}: {
  color: number;
  onPick: (color: number) => void;
}) {
  const colors = useMarkColors();
  return (
    <ChoiceGrid
      className={colorGrid}
      label="色"
      labelClassName={fieldLabel({ place: "grid" })}
      onValueChange={(value) => {
        onPick(Number(value));
      }}
      value={String(color)}
    >
      {colors.map((option, index) => (
        <Choice
          key={option.name}
          label={option.name}
          style={{ background: option.tint, color: option.color }}
          value={String(index)}
        />
      ))}
    </ChoiceGrid>
  );
}

// グループを作る: the group above, its name and its mark, and below it how
// you will appear in it, in the row the invitation to join has.
export function NewGroupPage({
  freeColor,
  profile,
  onBack,
  onCreate,
}: {
  // The first color the groups do not use.
  freeColor: number;
  profile: Profile;
  onBack: () => void;
  // `mine` is the name and face of its own picked here, if any; `endsAt`
  // the group's end, if it is made with one.
  onCreate: (group: {
    name: string;
    mark: GroupMark;
    mine?: GroupProfile;
    endsAt?: number;
  }) => void;
}) {
  const [end, setEnd] = useState<number>();
  const [name, setName] = useState("");
  const [mine, setMine] = useState(() => firstFace(profile));
  // Once picked, the mark stays when the name changes afterwards; until
  // then it follows the name, in the first color the groups do not use.
  const [picked, setPicked] = useState<GroupMark>();
  const mark = picked ?? guessGroupMark(name, freeColor);
  const [editing, setEditing] = useState<"end" | "mark" | "profile">();
  const group: GroupSummary = { id: "", mark, mine, name: name.trim() };
  const canCreate =
    fitsGroupName(group.name) && profileIn(group, profile).name !== "";
  const close = () => {
    setEditing(undefined);
  };
  if (editing === "end") {
    return (
      <GroupEndPage
        endsAt={end}
        onCancel={close}
        onSave={(saved) => {
          setEnd(saved);
          close();
        }}
      />
    );
  }
  if (editing === "mark") {
    return (
      <GroupMarkPage
        back="グループを作る"
        mark={mark}
        name={name}
        freeColor={freeColor}
        onBack={close}
        onChange={setPicked}
      />
    );
  }
  if (editing === "profile") {
    return (
      <GroupProfilePage
        back="グループを作る"
        going="作ると、"
        group={group}
        onBack={close}
        onChange={setMine}
        profile={profile}
      />
    );
  }
  return (
    <>
      <PageHeader
        back="グループ"
        onBack={onBack}
        trailing={
          <HeaderAction
            disabled={!canCreate}
            prominent
            onClick={() => {
              onCreate({ endsAt: end, mark, mine, name: group.name });
            }}
          >
            作る
          </HeaderAction>
        }
        title="グループを作る"
      />
      <List>
        <ListRow
          label="グループ名"
          control={
            <>
              <LimitedInput
                align="end"
                look="inline"
                kind="groupName"
                onValueChange={setName}
                placeholder="例：家族"
                value={name}
              />
            </>
          }
        />
        <MarkRow
          mark={mark}
          onOpen={() => {
            setEditing("mark");
          }}
        />
        <GroupEndRow
          endsAt={end}
          onOpen={() => {
            setEditing("end");
          }}
        />
      </List>
      <Note>
        アイコンはグループ名から自動で入ります。
        {end !== undefined && endNote}
      </Note>
      <GroupProfileSection
        going="作ると、"
        group={group}
        onOpen={() => {
          setEditing("profile");
        }}
        profile={profile}
      />
    </>
  );
}

function MarkRow({ mark, onOpen }: { mark: GroupMark; onOpen: () => void }) {
  return (
    <ListRow
      onClick={onOpen}
      label="アイコン"
      symbol={paletteSymbol}
      value={
        <>
          <span className={smallMarkFrame}>
            <GroupIcon mark={mark} size={16} />
          </span>
        </>
      }
      valueClassName={markValue}
    />
  );
}
