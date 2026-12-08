import { markIconGlyphs } from "@pochical/design/mark-icons";
import { css, cva } from "@pochical/styled-system/css";
import { Camera, ImageIcon, RotateCcw, Smile, Trash } from "lucide-react";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { changeOn, patternOn } from "../lib/design-group-data";
import type { GroupMark, Member } from "../lib/design-group-data";
import { drawings } from "../lib/drawings";
import { firstCharacter } from "../lib/text-limits";
import { List, ListRow } from "./design-list";
import { PhotoCrop } from "./design-photo-crop";
import { Sheet, SheetHeading } from "./design-sheet";
import { srOnly } from "./design-ui";
import type { DayTone } from "./design-week";
import {
  IconWeightContext,
  MarkGlyph,
  useMarkColor,
  MarkIconSvg,
  ShiftMarkStyleContext,
} from "./shift-mark";
import type { Look } from "./shift-mark";

// Pieces the group screens share: faces, marks, a group's icon and
// picking a photo.

// A group's mark in its frame: groups are rounded squares, people circles.
// On the rail the open one's ring sits on top of the mark, inside its
// edge, so a photo does not hide it and it keeps clear of the flag and
// badge. Larger for the join sheet and the mark's own pages, so a photo
// is cropped there as members see it.
export const markFrame = cva({
  base: {
    "&::after": {
      borderRadius: "inherit",
      boxShadow: "inset 0 0 0 2px transparent, inset 0 0 0 4px transparent",
      content: '""',
      inset: 0,
      pointerEvents: "none",
      position: "absolute",
      transition: "box-shadow 0.15s",
    },
    "[aria-current=page] > &": {
      // A thin gap keeps the ring clear of a photo's own colors.
      "&::after": {
        boxShadow:
          "inset 0 0 0 2px token(colors.accent.default), inset 0 0 0 4px token(colors.background.card)",
      },
      bg: "accent.container",
      borderRadius: "md",
    },
    _motionReduce: { transition: "none" },
    bg: "background.card",
    borderRadius: "lg",
    display: "grid",
    fontFamily: "emoji",
    fontSize: "23px",
    height: "44px",
    overflow: "hidden",
    placeItems: "center",
    position: "relative",
    transition: "border-radius 0.15s",
    width: "44px",
  },
  variants: {
    size: {
      large: {
        bg: "fill.quaternary",
        borderRadius: "2xl",
        height: "76px",
        width: "76px",
      },
    },
  },
});

// A group mark fills its frame, the same for every member: a photo, an
// emoji, a letter or an icon.
export const markPart = {
  choiceEmoji: css({ fontFamily: "emoji", fontSize: "20px" }),
  emoji: css({ fontFamily: "emoji", lineHeight: 1 }),
  icon: css({
    display: "grid",
    height: "100%",
    placeItems: "center",
    width: "100%",
  }),
  iconBare: css({ display: "grid", placeItems: "center" }),
  letter: css({
    display: "grid",
    fontWeight: 700,
    height: "100%",
    lineHeight: 1,
    placeItems: "center",
    width: "100%",
  }),
  photo: css({
    display: "grid",
    height: "100%",
    objectFit: "cover",
    placeItems: "center",
    width: "100%",
  }),
};

// A person's round picture, yours in the accent.
const avatar = cva({
  base: {
    "& img": {
      borderRadius: "circle",
      height: "100%",
      objectFit: "cover",
      width: "100%",
    },
    bg: "fill.secondary",
    borderRadius: "circle",
    color: "text.secondary",
    display: "grid",
    flexShrink: 0,
    fontSize: "11px",
    fontWeight: 600,
    height: "24px",
    placeItems: "center",
    width: "24px",
  },
  variants: { me: { true: { bg: "accent.fill", color: "accent.onFill" } } },
});

// A day with no shift, as a small dot.
const emptyMark = css({
  bg: "fill.secondary",
  borderRadius: "circle",
  height: "6px",
  width: "6px",
});

// The group's heading: its name and the touch-sized buttons beside it,
// from the page's top, which the panel's rail starts below.
export const hubHeaderHeight = "calc(4px + token(sizes.touch))";

// The group's page: its name, the week everyone works as a card with the
// next day all are off, then its chats and the rows of its settings.
export const hub = {
  chatAll: css({
    bg: "accent.container",
    borderRadius: "sm",
    color: "accent.default",
    display: "grid",
    flexShrink: 0,
    height: "28px",
    placeItems: "center",
    width: "28px",
  }),
  header: css({
    alignItems: "center",
    display: "flex",
    gap: "2px",
    height: hubHeaderHeight,
    paddingTop: "4px",
  }),
  icon: css({
    bg: "fill.quaternary",
    borderRadius: "sm",
    display: "grid",
    flexShrink: 0,
    height: "26px",
    overflow: "hidden",
    placeItems: "center",
    width: "26px",
  }),
  // The rail against the phone's left edge, the flag of the open group at
  // the edge as the chat apps' rails have it, the page beside it: on the
  // screen's ground, or (panel) raised over the rail's as a panel rounded
  // at its top left, from its heading's top down under the tab bar.
  layout: cva({
    base: {
      display: "flex",
      flex: 1,
      marginLeft: "calc(-1 * var(--screen-left))",
      minHeight: 0,
    },
    variants: {
      look: {
        band: { gap: "8px" },
        float: { gap: "8px" },
        floatTop: { gap: "8px" },
        panel: {
          "& > [data-screen-scroll]": {
            // The page's own ground is the panel's: a step over the
            // rail's in the dark, as a sheet is, and the screen's own in
            // the light. What is drawn on the page's ground follows it.
            "--colors-background-base": "token(colors.background.elevated)",
            bg: "background.base",
            borderTopLeftRadius: "xl",
            paddingLeft: "16px",
          },
        },
      },
    },
  }),
  // A long group name gives way to the controls instead of wrapping.
  name: css({
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  }),
  // The whole screen in the rail's ground, under the status bar too, as
  // the panel's ground.
  panelGround: css({ bg: "fill.quaternary" }),
  profileList: css({ marginTop: "20px" }),
  qr: css({
    alignItems: "center",
    bg: "background.card",
    border: "1px solid token(colors.separator)",
    borderRadius: "2xl",
    color: "text.primary",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: "24px 16px 20px",
  }),
  qrNote: css({ color: "text.tertiary", textStyle: "caption" }),
  rowIcon: css({ color: "accent.default", flexShrink: 0 }),
  sectionLink: css({
    alignItems: "center",
    bg: "transparent",
    border: 0,
    color: "accent.default",
    display: "inline-flex",
    fontWeight: 600,
    gap: "1px",
    padding: "0 2px 0 8px",
    textStyle: "subheadline",
  }),
  title: css({
    alignItems: "center",
    display: "flex",
    flex: 1,
    fontWeight: 700,
    gap: "8px",
    margin: 0,
    minWidth: 0,
    textStyle: "title2",
  }),
  // Only a frame on the screen's own color: the raised ground is white
  // like the screen's in light mode but lifted in dark, where the card
  // would float.
  weekCard: css({
    bg: "background.base",
    border: "1px solid token(colors.separator)",
    borderRadius: "2xl",
    color: "text.primary",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "8px 8px 12px 4px",
    textAlign: "left",
    width: "100%",
  }),
  // 次のみんな休み: a row under the week, laid out like 今月のみんな休み.
  weekCardNext: css({
    "& svg": { color: "text.quaternary" },
    alignItems: "center",
    bg: "transparent",
    border: 0,
    borderTop: "1px solid token(colors.separator)",
    color: "text.secondary",
    display: "flex",
    gap: "8px",
    marginTop: "2px",
    padding: "12px 8px 2px 12px",
    textAlign: "left",
    textStyle: "footnote",
    width: "100%",
  }),
  // None, as quiet as 今月のみんな休み's.
  weekCardNextNone: css({
    color: "text.tertiary",
    fontWeight: 600,
    marginLeft: "auto",
  }),
  weekCardNextValue: css({
    color: "accent.default",
    fontWeight: 600,
    marginLeft: "auto",
  }),
  weekCardTable: css({
    bg: "transparent",
    border: 0,
    color: "inherit",
    padding: 0,
    textAlign: "left",
    width: "100%",
  }),
};

// A profile's photo with a camera badge to change it, as the platforms'
// contact cards have it; the choices open in a sheet.
export const photoPicker = {
  action: css({
    color: "accent.default",
    fontWeight: 600,
    textStyle: "body",
  }),
  badge: css({
    bg: "background.card",
    borderRadius: "circle",
    bottom: "-2px",
    boxShadow: "sm",
    color: "accent.default",
    display: "grid",
    height: "26px",
    placeItems: "center",
    position: "absolute",
    right: "-2px",
    width: "26px",
  }),
  cancel: css({
    bg: "fill.quaternary",
    border: 0,
    borderRadius: "lg",
    color: "text.primary",
    fontWeight: 600,
    marginTop: "12px",
    minHeight: "48px",
    textStyle: "callout",
    width: "100%",
  }),
  // One of the drawings, round as a face shows it.
  drawing: css({
    aspectRatio: 1,
    bg: "transparent",
    border: 0,
    borderRadius: "circle",
    cursor: "pointer",
    display: "block",
    overflow: "hidden",
    padding: 0,
    width: "100%",
  }),
  drawings: css({
    display: "grid",
    gap: "16px",
    gridTemplateColumns: "repeat(4, 1fr)",
  }),
  // The picture and its words, one button.
  edit: css({
    alignItems: "center",
    bg: "transparent",
    border: 0,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    padding: 0,
  }),
  picture: css({ display: "grid", position: "relative" }),
  root: css({ display: "flex", justifyContent: "center" }),
};

export const memberButton = css({
  background: "transparent",
  border: 0,
  borderRadius: "circle",
  display: "grid",
  padding: 0,
});

// How many are unread, on a chat's row and on the rail's group icon.
export const badge = css({
  bg: "danger.fill",
  borderRadius: "full",
  color: "danger.onFill",
  display: "inline-grid",
  fontSize: "10px",
  fontWeight: 700,
  height: "18px",
  minWidth: "18px",
  padding: "0 4px",
  placeItems: "center",
});

// A date colored as the week's settings say: Sundays and holidays red,
// Saturdays blue.
export const toneColor: Record<DayTone, string | undefined> = {
  holiday: css({ color: "calendar.holiday" }),
  plain: undefined,
  saturday: css({ color: "calendar.saturday" }),
};

// The month in the corner where the dates and names meet.
export const cornerMonth = css({
  color: "text.tertiary",
  fontSize: "11px",
  fontWeight: 600,
});

export const smallWeekday = css({
  fontSize: "9px",
  fontWeight: 400,
  marginLeft: "2px",
});

// A member's own shape for the marks inside, in the viewer's テーマ and
// light or dark, so everyone's colors sit together on one screen. You and
// members without a style of their own use the viewer's shape.
export function MemberLook({
  member,
  children,
}: {
  member: Pick<Member, "style">;
  children: ReactNode;
}) {
  const theirs = member.style;
  if (!theirs) {
    return <>{children}</>;
  }
  return (
    <ShiftMarkStyleContext value={theirs.style}>
      <IconWeightContext value={theirs.fill ? "duotone" : "regular"}>
        {children}
      </IconWeightContext>
    </ShiftMarkStyleContext>
  );
}

export function MemberMark({
  member,
  look,
  size,
  date,
}: {
  member: Member;
  look: Look;
  size: number;
  // The day it stands for, which brings its 早出 and 残業 with it.
  date?: Date;
}) {
  const change = date && changeOn(member, date);
  return (
    <MemberLook member={member}>
      <ViewerMark
        early={change?.early}
        late={change?.late}
        look={look}
        size={size}
      />
    </MemberLook>
  );
}

function ViewerMark({
  look,
  size,
  early,
  late,
}: {
  look: Look;
  size: number;
  early?: boolean;
  late?: boolean;
}) {
  const style = useContext(ShiftMarkStyleContext);
  return (
    <MarkGlyph
      early={early}
      late={late}
      look={look}
      size={size}
      style={style}
    />
  );
}

// Yours shows the letter of your name in the group, as the others see
// it, not of 自分.
export function Avatar({ member, size }: { member: Member; size?: number }) {
  return (
    <PhotoAvatar
      me={member.me}
      name={member.shownName ?? member.name}
      photo={member.photo}
      size={size}
    />
  );
}

// A round picture, or the first letter of the name without one, or with
// one that does not load: a picture is drawn only once it is known to be
// there, so no page shows a broken one.
export function PhotoAvatar({
  name,
  photo,
  me = false,
  size = defaultAvatarSize,
}: {
  name: string;
  photo?: string;
  me?: boolean;
  size?: number;
}) {
  // The picture that failed to load, if this one did.
  const [failed, setFailed] = useState<string>();
  const shown = photo === failed ? undefined : photo;
  // One that failed before this code was in, on a page drawn by the
  // build, says so when asked to decode: its size does not, a drawing
  // without one of its own being 0 wide in some browsers though it is
  // there.
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const loaded = image.current;
    if (!loaded?.complete || shown === undefined) {
      return;
    }
    let asked = true;
    loaded.decode().catch(() => {
      if (asked) {
        setFailed(shown);
      }
    });
    return () => {
      asked = false;
    };
  }, [shown]);
  return (
    <span
      aria-hidden="true"
      className={avatar({ me })}
      // Marks a letter drawn for someone else, for places that ink it.
      data-letter={shown || me ? undefined : ""}
      style={{
        fontSize: Math.max(minLetterSize, Math.round(size * 0.45)),
        height: size,
        width: size,
      }}
    >
      {shown ? (
        <img
          alt=""
          height={size}
          loading="lazy"
          onError={() => {
            setFailed(shown);
          }}
          ref={image}
          src={shown}
          width={size}
        />
      ) : (
        firstCharacter(name)
      )}
    </span>
  );
}

const defaultAvatarSize = 24;
// A letter in place of a photo never gets smaller than this.
const minLetterSize = 9;

export function Mark({
  member,
  date,
  size,
}: {
  member: Member;
  date: Date;
  size: number;
}) {
  const item = patternOn(member, date);
  if (!item) {
    return <span aria-hidden="true" className={emptyMark} />;
  }
  return (
    <MemberMark date={date} look={item.look} member={member} size={size} />
  );
}

// A picture with one way in, as in other apps: tapping it or the link
// under it opens a sheet to take or pick a photo, and to go back to the
// usual one or delete it when that applies. Those rows act rather than go
// on, so none has an arrow. A photo taken or picked is moved and zoomed
// inside its frame before it is used. A face may be one of the drawings
// too (design/src/drawings.ts): イラストを選ぶ goes on to them in the same
// sheet, and one picked is used as it is drawn.
export function PhotoPicker({
  picture,
  label,
  shape,
  onPhoto,
  onUsual,
  onRemove,
}: {
  picture: ReactNode;
  label: string;
  // The frame a picked photo is cut to; a face's circle unless told.
  shape?: "round" | "square";
  onPhoto: (photo: string) => void;
  // A group's own picture can go back to the usual one.
  onUsual?: () => void;
  // Shown while there is a picture to delete.
  onRemove?: () => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [picked, setPicked] = useState<string>();
  // Whether the sheet shows the drawings in place of its rows.
  const [drawing, setDrawing] = useState(false);
  const cameraId = useId();
  const libraryId = useId();
  const open = () => {
    setDrawing(false);
    setSheetOpen(true);
  };
  const close = () => {
    setSheetOpen(false);
  };
  const choose = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      setPicked(URL.createObjectURL(file));
    }
    close();
  };
  return (
    <PictureHeader
      corner={<Camera size={14} />}
      label={label}
      onOpen={open}
      picture={picture}
    >
      <input
        accept="image/*"
        capture="user"
        className={srOnly}
        id={cameraId}
        onChange={(event) => {
          choose(event.target.files);
          // So the same photo picked again, after a キャンセル, is told too.
          event.target.value = "";
        }}
        type="file"
      />
      <input
        accept="image/*"
        className={srOnly}
        id={libraryId}
        onChange={(event) => {
          choose(event.target.files);
          // So the same photo picked again, after a キャンセル, is told too.
          event.target.value = "";
        }}
        type="file"
      />
      <Sheet label={label} onOpenChange={setSheetOpen} open={sheetOpen}>
        {drawing ? (
          <>
            <SheetHeading
              onBack={() => {
                setDrawing(false);
              }}
              onClose={close}
              title="イラストを選ぶ"
            />
            <div className={photoPicker.drawings}>
              {drawings.map(({ id, name, src }) => (
                <button
                  aria-label={name}
                  className={photoPicker.drawing}
                  key={id}
                  onClick={() => {
                    onPhoto(src);
                    close();
                  }}
                  type="button"
                >
                  <img alt="" height="100%" src={src} width="100%" />
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <List>
              <ListRow
                htmlFor={cameraId}
                label="写真を撮る"
                leading={
                  <>
                    <Camera aria-hidden="true" size={20} />
                  </>
                }
              />
              <ListRow
                htmlFor={libraryId}
                label="写真を選ぶ"
                leading={
                  <>
                    <ImageIcon aria-hidden="true" size={20} />
                  </>
                }
              />
              {shape !== "square" && (
                <ListRow
                  onClick={() => {
                    setDrawing(true);
                  }}
                  label="イラストを選ぶ"
                  leading={
                    <>
                      <Smile aria-hidden="true" size={20} />
                    </>
                  }
                />
              )}
              {onUsual && (
                <ListRow
                  arrow={false}
                  onClick={() => {
                    onUsual();
                    close();
                  }}
                  label="いつもの写真に戻す"
                  leading={
                    <>
                      <RotateCcw aria-hidden="true" size={20} />
                    </>
                  }
                />
              )}
              {onRemove && (
                <ListRow
                  arrow={false}
                  onClick={() => {
                    onRemove();
                    close();
                  }}
                  label="写真を削除"
                  leading={
                    <>
                      <Trash aria-hidden="true" size={20} />
                    </>
                  }
                  danger
                />
              )}
            </List>
            <button
              className={photoPicker.cancel}
              onClick={close}
              type="button"
            >
              キャンセル
            </button>
          </>
        )}
      </Sheet>
      <PhotoCrop
        onDone={(cut) => {
          if (picked !== undefined) {
            URL.revokeObjectURL(picked);
          }
          setPicked(undefined);
          if (cut !== undefined) {
            onPhoto(cut);
          }
        }}
        photo={picked}
        shape={shape}
      />
    </PictureHeader>
  );
}

// A picture at the top of a page that changes it, what tapping it does
// under it in the accent: a face, a group's mark or a pattern's. A corner
// badge says what it opens, as the camera says a photo.
export function PictureHeader({
  picture,
  label,
  description,
  corner,
  onOpen,
  children,
}: {
  picture: ReactNode;
  label: string;
  // What the picture is, read after the label.
  description?: string;
  corner?: ReactNode;
  onOpen: () => void;
  children?: ReactNode;
}) {
  return (
    <div className={photoPicker.root}>
      <button
        aria-label={
          description === undefined ? label : `${label}、${description}`
        }
        className={photoPicker.edit}
        onClick={onOpen}
        type="button"
      >
        <span className={photoPicker.picture}>
          {picture}
          {corner !== undefined && (
            <span aria-hidden="true" className={photoPicker.badge}>
              {corner}
            </span>
          )}
        </span>
        <span aria-hidden="true" className={photoPicker.action}>
          {label}
        </span>
      </button>
      {children}
    </div>
  );
}

// Your picture: a photo from the device, or the first letter of your name.
export function PhotoEditor({
  name,
  photo,
  size,
  onUpload,
  onRemove,
  onUsual,
}: {
  name: string;
  photo?: string;
  size: number;
  onUpload: (photo: string) => void;
  onRemove?: () => void;
  onUsual?: () => void;
}) {
  return (
    <PhotoPicker
      label="写真を編集"
      onPhoto={onUpload}
      onRemove={onRemove}
      onUsual={onUsual}
      picture={<PhotoAvatar name={name} photo={photo} size={size} />}
    />
  );
}

// Draws the mark to fill a round frame; styles never change it. `bare`
// leaves out the tinted ground, for choices laid out on their own tiles.
export function GroupIcon({
  mark,
  size,
  bare = false,
}: {
  mark: GroupMark;
  size: number;
  bare?: boolean;
}) {
  const { color, tint } = useMarkColor("color" in mark ? mark.color : 0);
  if (mark.kind === "photo") {
    return (
      <img
        alt=""
        className={markPart.photo}
        height={size}
        loading="lazy"
        src={mark.photo}
        width={size}
      />
    );
  }
  if (mark.kind === "emoji") {
    return (
      <span className={markPart.emoji} style={{ fontSize: size }}>
        {mark.emoji}
      </span>
    );
  }
  if (mark.kind === "letter") {
    return (
      <span
        className={markPart.letter}
        style={{ background: tint, color, fontSize: Math.round(size * 0.6) }}
      >
        {mark.text}
      </span>
    );
  }
  if (markIconGlyphs[mark.icon] === undefined) {
    return null;
  }
  return (
    <span
      className={bare ? markPart.iconBare : markPart.icon}
      style={{ background: bare ? undefined : tint, color }}
    >
      <MarkIconSvg icon={mark.icon} size={size} weight="duotone" />
    </span>
  );
}
