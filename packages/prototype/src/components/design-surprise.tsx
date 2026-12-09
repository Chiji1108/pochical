import {
  darkGroundOf,
  skies,
  skyLights,
  skyMotion,
  themeSkies,
  themeSkyId,
} from "@pochical/design/skies";
import type { Sky } from "@pochical/design/skies";
import { css } from "@pochical/styled-system/css";
import { AnimatePresence, motion } from "motion/react";
import { useContext } from "react";

import { useSettings } from "../lib/design-settings-store";
import { useReducedMotion } from "../lib/device-media";
import {
  ColorSchemeContext,
  ThemeContext,
  DEVICE_COLORS,
} from "./design-theme";
import type { PresetId } from "./design-theme";

// スタイル's 月の空 (#1314): the テーマ's own sky of pale light at the top
// of the month's page and of the settings' preview, fading into the
// ground below it, breathing slowly while it stays. Off at first. Plain
// gradients, which SwiftUI's MeshGradient and Compose's brushes draw the
// same. The site's sky drifts between the others (nextSkyId).

// 端末の色's sky: Android's color, and two steps cooler across.
const WALLPAPER_SKY_STEP = 30;
function wallpaperSky(hue: number): Sky {
  return {
    hues: [hue, hue + WALLPAPER_SKY_STEP, hue + 2 * WALLPAPER_SKY_STEP],
    name: "端末の色",
  };
}

// Every sky by its id, the テーマ's among them.
const allSkies: Record<string, Sky | undefined> = {
  ...skies,
  ...Object.fromEntries(
    Object.entries(themeSkies).map(([theme, sky]) => [themeSkyId(theme), sky])
  ),
};

// A sky's lights in light mode, by its id, for the site's own sky (the
// ground only matters in dark mode).
export function paleSkyLights(id: string) {
  const sky = allSkies[id];
  return sky === undefined ? undefined : skyLights(sky, "light");
}

// Light spreading from both top corners and the middle, fading down. Each
// fades to its own color with no alpha rather than `transparent`, which
// renderers without premultiplied gradients draw as fading through black.
function lightFromTop([left, middle, right]: string[]) {
  return [
    `radial-gradient(90% 80% at 0% 0%, ${left} 0%, ${left}00 70%)`,
    `radial-gradient(90% 80% at 100% 0%, ${right} 0%, ${right}00 70%)`,
    `radial-gradient(80% 70% at 50% 25%, ${middle} 0%, ${middle}00 75%)`,
  ].join(", ");
}

function skyBackground(sky: Sky, scheme: "light" | "dark", ground: number) {
  return lightFromTop(skyLights(sky, scheme, ground));
}

// A sky in light mode falling from the top, as over the app's calendar,
// for the site's own sky: the top page's and its share image's.
export function paleSkyFromTop(id: string) {
  const lights = paleSkyLights(id);
  return lights === undefined ? undefined : lightFromTop(lights);
}

// How one sky gives way to the next: at once from the tap, so the tap is
// seen to change it, and settling softly.
const SKY_CHANGE = {
  duration: skyMotion.changeSeconds,
  ease: "easeOut",
} as const;

// One sky fading in over the one before (key it by the sky), its light
// breathing slowly while it stays: the calendar's 月の空 and the
// site's sky, each placing it with its own classes.
export function SkyLight({
  background,
  className,
  lightClassName,
}: {
  background: string | undefined;
  className: string;
  lightClassName: string;
}) {
  const still = useReducedMotion();
  return (
    <motion.div
      animate={{ opacity: 1 }}
      className={className}
      exit={{ opacity: 0 }}
      initial={{ opacity: 0 }}
      transition={SKY_CHANGE}
    >
      <motion.div
        animate={still ? undefined : { scale: 1.08, x: "2%" }}
        className={lightClassName}
        initial={{ scale: 1, x: "-2%" }}
        style={{ background }}
        transition={{
          duration: skyMotion.breathSeconds,
          ease: "easeInOut",
          repeat: Number.POSITIVE_INFINITY,
          repeatType: "mirror",
        }}
      />
    </motion.div>
  );
}

// Another sky than the one up, at random: one anyone may get, or the
// テーマ's own.
export function nextSkyId(id: string, theme: PresetId) {
  const own = themeSkyId(theme);
  const others = [...Object.keys(skies), own].filter((other) => other !== id);
  return others[Math.floor(Math.random() * others.length)] ?? own;
}

// The テーマ's own sky; 端末の色's follows Android's color.
function themeSkyOf(theme: PresetId, wallpaperHue: number | undefined) {
  if (theme === DEVICE_COLORS && wallpaperHue !== undefined) {
    return wallpaperSky(wallpaperHue);
  }
  return allSkies[themeSkyId(theme)];
}

// The sky behind a calendar while 月の空 is on (its ground takes
// `surpriseStyles.screen`), fading in and out as it is switched and as
// the テーマ changes.
export function MonthSky() {
  const on = useSettings((state) => state.device.monthSky);
  const { theme, wallpaperHue } = useContext(ThemeContext);
  const scheme = useContext(ColorSchemeContext);
  const sky = themeSkyOf(theme, wallpaperHue);
  return (
    <div aria-hidden="true" className={surpriseStyles.layer}>
      <AnimatePresence initial={false}>
        {on && sky !== undefined ? (
          <SkyLight
            background={skyBackground(sky, scheme, darkGroundOf(theme))}
            className={surpriseStyles.sky}
            key={`${theme}-${scheme}`}
            lightClassName={surpriseStyles.light}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export const surpriseStyles = {
  layer: css({
    // Cut to its ground's corners, as the settings' preview's.
    borderRadius: "inherit",
    inset: 0,
    overflow: "hidden",
    pointerEvents: "none",
    position: "absolute",
    // Behind everything else on the screen, which isolates itself so the
    // layer stays in front of the screen's own ground.
    zIndex: -1,
  }),
  // The light itself, a little larger than its place so breathing never
  // shows an edge.
  light: css({
    inset: "-10% -10% 0",
    position: "absolute",
    transformOrigin: "50% 0",
  }),
  screen: css({ isolation: "isolate" }),
  // Over the heading only, gone by the calendar's first weeks.
  sky: css({
    height: "34%",
    insetInline: 0,
    maskImage: "linear-gradient(to bottom, black 30%, transparent)",
    position: "absolute",
    top: 0,
  }),
};
