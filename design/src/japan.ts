// Japan's time, which the server and the admin site count days in and show
// times in: Pochical's people are in Japan, and so are its holidays.

/** Japan's time zone. */
export const JAPAN_TIME_ZONE = "Asia/Tokyo";

const japanDayFormat = new Intl.DateTimeFormat("en-US", {
  day: "2-digit",
  month: "2-digit",
  timeZone: JAPAN_TIME_ZONE,
  year: "numeric",
});

/** The day in Japan of a moment, "YYYY-MM-DD". */
export const japanDay = (at: Date | number): string => {
  // Its parts, as a locale's pattern for a whole date may change with ICU.
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    japanDayFormat.formatToParts(at).find((each) => each.type === type)
      ?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};
