const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;

/**
 * How many bytes, as Pochical's people read it: in the largest unit it is
 * at least one of, 1,000 a step as the unit's name says, to a tenth.
 */
export const sizeOf = (bytes: number): string => {
  const step = Math.max(
    units.findLastIndex((_, index) => bytes >= 1000 ** index),
    0
  );
  return new Intl.NumberFormat("ja-JP", {
    maximumFractionDigits: 1,
    style: "unit",
    unit: units[step],
    unitDisplay: "narrow",
  }).format(bytes / 1000 ** step);
};
