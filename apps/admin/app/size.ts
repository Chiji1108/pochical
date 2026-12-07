const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
const formats = units.map(
  (unit) =>
    new Intl.NumberFormat("ja-JP", {
      maximumFractionDigits: 1,
      style: "unit",
      unit,
      unitDisplay: "narrow",
    })
);

/**
 * How many bytes, as Pochical's people read it: in the largest unit it is
 * at least one of, 1,000 a step as the unit's name says, to a tenth.
 */
export const sizeOf = (bytes: number): string => {
  const step = Math.max(
    units.findLastIndex((_, index) => bytes >= 1000 ** index),
    0
  );
  return formats[step].format(bytes / 1000 ** step);
};
