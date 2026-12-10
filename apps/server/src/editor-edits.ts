import { eq } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

import { SHARED_DAY_FIELDS } from "./day-values";
import type { EditorEdits, Hlc } from "./gen/pochical/v1/sync_pb";
import { takeDay, takeFinish, takeOrders, takePattern } from "./own-edits";
import type { NextCursor } from "./own-edits";
import { dayFields } from "./user-do-schema";

// Edits of a calendar by someone who may edit it in a group
// (spec/sync-protocol.md, Editors): the Group DO takes them off the
// editor's socket and asks the owner's User DO, which takes them as it
// takes the owner's own.

/** The ids of a frame's edits, to acknowledge. */
export const opIdsOf = ({ kind }: EditorEdits): string[] => {
  if (kind.case === undefined) {
    return [];
  }
  return kind.case === "entryFinished"
    ? [kind.value.opId]
    : kind.value.edits.map(({ opId }) => opId);
};

/** The clocks of a frame's edits, for one too far ahead to be refused. */
export const clocksOf = ({ kind }: EditorEdits): (Hlc | undefined)[] => {
  switch (kind.case) {
    case "dayEdits": {
      return kind.value.edits.map(({ value }) => value?.hlc);
    }
    case "patternEdits": {
      return kind.value.edits.map((edit) => edit.kind.value?.hlc);
    }
    case "repeatOrdersEdits": {
      return kind.value.edits.map(({ orders }) => orders?.hlc);
    }
    case "entryFinished":
    case undefined: {
      return [];
    }
    default: {
      return kind satisfies never;
    }
  }
};

/**
 * An editor's edits of the calendar they name, each taken as the owner's
 * own is; one of another calendar's value, or of a day's field the editor
 * does not see (its people), changes nothing. The days they set are kept as set by
 * them, those their orders took back among them.
 */
export const applyEditorEdits = (
  db: DrizzleSqliteDODatabase,
  editorId: string,
  { calendarId, kind }: EditorEdits,
  nextCursor: NextCursor
): void => {
  const take = () => {
    switch (kind.case) {
      case "dayEdits": {
        const takes = takeDay(db);
        return kind.value.edits
          .filter(
            ({ value }) =>
              value?.calendarId === calendarId &&
              SHARED_DAY_FIELDS.includes(value.field)
          )
          .flatMap((edit) => takes(edit, nextCursor));
      }
      case "patternEdits": {
        const takes = takePattern(db);
        return kind.value.edits
          .filter((edit) => edit.kind.value?.calendarId === calendarId)
          .flatMap((edit) => takes(edit, nextCursor));
      }
      case "repeatOrdersEdits": {
        const takes = takeOrders(db);
        return kind.value.edits
          .filter(({ orders }) => orders?.calendarId === calendarId)
          .flatMap((edit) => takes(edit, nextCursor));
      }
      case "entryFinished": {
        return takeFinish(db)(kind.value, nextCursor);
      }
      case undefined: {
        return [];
      }
      default: {
        return kind satisfies never;
      }
    }
  };
  for (const { cursor, kind: changed } of take()) {
    if (changed.case === "day") {
      db.update(dayFields)
        .set({ editedBy: editorId })
        .where(eq(dayFields.cursor, Number(cursor)))
        .run();
    }
  }
};
