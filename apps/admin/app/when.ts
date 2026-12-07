import { JAPAN_TIME_ZONE } from "@pochical/design/japan";

/** When, as Pochical's people read it: Japan's time. */
export const when = (ms: number): string =>
  new Date(ms).toLocaleString("ja-JP", { timeZone: JAPAN_TIME_ZONE });
