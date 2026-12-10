// What a chat line is (spec/chat.md, What a line is), as the Group DO
// keeps it in chat_lines.content: one of its kinds, each with only what
// that kind holds, so a line with nothing in it, or with words and days
// at once, cannot be written.

import type { KeptPreview } from "./link-preview";

/** A photo as a line keeps it: pochical.v1.ChatPhoto's fields, its ThumbHash as base64. */
export type KeptPhoto = {
  id: string;
  height: number;
  thumbHash?: string;
  width: number;
};

/** A sticker as a line keeps it: pochical.v1.ChatSticker's fields. */
export type KeptSticker = {
  id: string;
  height: number;
  width: number;
};

/**
 * A day of a member's shifts changed, as a line keeps it: its pattern
 * before and after, each pochical.v1.Pattern's JSON as the member's was
 * when the line was written, none for a day not entered.
 */
export type KeptShiftDay = {
  date: string;
  before: string | null;
  after: string | null;
};

/**
 * A calendar's owner changing, as its card or the line it ends as keeps
 * it: pochical.v1.OwnerChange's fields.
 */
export type OwnerChange = {
  asked: boolean;
  calendarId: string;
  calendarName: string;
  from: string;
  state: "cancelled" | "done" | "waiting";
  to: string;
};

/** What happened to the group, as a notice line keeps it. */
export type Notice = {
  kind:
    | "joined"
    | "left"
    | "removed"
    | "removedByPochical"
    | "inviteRemade"
    | "profileChanged"
    | "endSet"
    | "endCleared"
    | "endsSoon"
    | "ownerChange";
  // endSet, endsSoon: when the group ends, in ms since the epoch.
  endsAt?: number;
  markChanged?: boolean;
  name?: string;
  ownerChange?: OwnerChange;
  subjectId?: string;
};

export type LineContent =
  | {
      kind: "words";
      text: string;
      edited: boolean;
      preview: KeptPreview | null;
    }
  | { kind: "photos"; photos: KeptPhoto[] }
  | { kind: "sticker"; sticker: KeptSticker }
  | { kind: "days"; days: string[] }
  | { kind: "poll"; days: string[]; decided: string | null }
  | {
      kind: "shifts";
      // The calendar they are of, and the name the group's tables said it
      // by then, empty for the member's shifts; a line from when the ""
      // calendar's changes alone were said has none, and is of it.
      calendar?: { id: string; name: string };
      days: KeptShiftDay[];
      // Whose days they are, when an editor of the calendar changed them:
      // the line is the editor's. None for its writer's own.
      ownerId?: string;
    }
  | { kind: "notice"; notice: Notice }
  | { kind: "unsent" };

export type LineKind = LineContent["kind"];

/**
 * What a member sends: neither a notice, a line taken back, nor their
 * shifts changed, which the group writes.
 */
export type SentContent = Exclude<
  LineContent,
  { kind: "notice" | "unsent" | "shifts" }
>;

/**
 * What the line carries of the group's photos, each uploaded as a photo
 * is and going with the line: an album's photos, or its sticker; none for
 * any other kind.
 */
export const photosOf = (content: LineContent): KeptPhoto[] => {
  switch (content.kind) {
    case "photos": {
      return content.photos;
    }
    case "sticker": {
      return [content.sticker];
    }
    case "words":
    case "days":
    case "poll":
    case "shifts":
    case "notice":
    case "unsent": {
      return [];
    }
    default: {
      return content satisfies never;
    }
  }
};
