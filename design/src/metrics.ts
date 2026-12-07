// Sizes in points (px on the web, pt on iOS, dp on Android).

// Gaps, paddings and margins are multiples of this, so pieces line up;
// 1 and 2 are left for hairlines and nudges.
export const SPACING_STEP = 4;
export const HAIRLINE_MAX = 2;

// How tall a month's day is for its width, at most, as a phone draws it:
// /design's day, 64 tall, seven to a row of its 390-wide phone between
// the screen's 16 at each side and a SPACING_STEP between them. A taller
// screen's days stretch to this and no further (spec/calendar.md, The
// month).
const PHONE_DAY = { height: 64, phone: 390, screenEdge: 16 } as const;
export const DAY_PROPORTION =
  PHONE_DAY.height /
  ((PHONE_DAY.phone - 2 * PHONE_DAY.screenEdge - 6 * SPACING_STEP) / 7);

// The corners a piece may take, by size. A list, a card or a table laid
// on a screen or a sheet takes 2xl, as iOS's grouped lists; a piece set
// inside another near its corner takes the outer's radius less the room
// between them, so the two curves run side by side (iOS 26's concentric
// corners). `full` ends a bar or button in half circles, as SwiftUI's
// Capsule and Compose's CircleShape do, and `circle` rounds a square.
export const radii = {
  "2xl": 24,
  "2xs": 2,
  "3xl": 28,
  "4xl": 32,
  full: 999,
  lg: 16,
  md: 12,
  sm: 8,
  xl: 20,
  xs: 4,
} as const;

export const sizes = {
  // Small actions, like a chip's button.
  action: 40,
  // A button's height.
  control: 52,
  // メンバーを招待's QR code, and its side in a short window (a phone on
  // its side), small enough to leave 招待リンクを送る on the first
  // screenful and still read at once by a phone held to it
  // (spec/calendar.md, In a short window).
  qrCode: 200,
  qrCodeShort: 88,
  // A way in's button (Sign in with Apple, Google), as Apple's draws it.
  signIn: 50,
  // The least a tap target takes, as iOS's 44pt.
  touch: 44,
} as const;

// Shadows by how far a piece floats: its offset down and blur in points,
// and the shadow color role it takes. sm lifts a control's knob, md
// something picked up or laid over the screen (a row being dragged, the
// reactions), lg a card floating free (a menu, the month picker). A tight
// shadow takes a deeper color to show at all. SwiftUI's shadow radius is
// about half the blur.
export const shadows = {
  lg: { blur: 24, color: "shadow-large", y: 8 },
  md: { blur: 14, color: "shadow-medium", y: 4 },
  sm: { blur: 3, color: "shadow-large", y: 1 },
} as const;

// Hovered and pressed: the accent laid over whatever is under at these
// opacities, as Material's state layers, rather than more colors for a
// テーマ to set.
export const stateLayers = { hover: 0.12, pressed: 0.16 } as const;

// Pochical's own motion, as springs without bounce: SwiftUI's
// .spring(duration:bounce:) and Motion's visualDuration, the time the
// eye reads it to take. What the OS moves itself (sheets, menus, pushes)
// is left to it.
export const springs = {
  // Smaller pieces going with it: a name rolling, the composer's tools.
  quick: { bounce: 0, duration: 0.25 },
  // The month folding into a week, a page settling after a swipe.
  standard: { bounce: 0, duration: 0.3 },
} as const;
