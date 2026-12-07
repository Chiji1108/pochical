// Emoji by their Slack names (spec/admin.md, Support), both ways: Slack
// names a reaction where the app writes the emoji. The names are iamcal's,
// which Slack's own are, as emojibase keeps them; a skin tone is the name's
// `::skin-tone-2` to `::skin-tone-6`, the five modifiers in order.
import slackNames from "emojibase-data/en/shortcodes/iamcal.json";

/** One emoji, fully qualified, as the app writes it. */
const RGI_EMOJI = /^\p{RGI_Emoji}$/v;

/** The skin tones' modifiers, U+1F3FB to U+1F3FF. */
const SKIN_TONES = /[\u{1F3FB}-\u{1F3FF}]/gu;

const FIRST_TONE = 2;
const LAST_TONE = 6;
const FIRST_MODIFIER = 0x1_f3_fb;

/**
 * An emoji fully qualified: a character that is text by default, which
 * emojibase's hexcodes leave without its variation selector, given it.
 */
const qualified = (emoji: string): string =>
  RGI_EMOJI.test(emoji) ? emoji : `${emoji}\u{FE0F}`;

/** An emoji from its hexcode, emojibase's "1F44D" or "2764-FE0F-200D-1F525". */
const emojiOfHexcode = (hexcode: string): string =>
  qualified(
    String.fromCodePoint(
      ...hexcode.split("-").map((point) => Number.parseInt(point, 16))
    )
  );

type Names = {
  emojiByName: Map<string, string>;
  nameByEmoji: Map<string, string>;
};

let names: Names | undefined;

/**
 * An emoji with no variation selector, by which one is known however
 * qualified it is written, toned or not.
 */
const bare = (emoji: string): string => emoji.replaceAll("\u{FE0F}", "");

/** Every emoji by each of its names, and its first name by the bare emoji. */
const namesOf = (): Names => {
  if (names === undefined) {
    const emojiByName = new Map<string, string>();
    const nameByEmoji = new Map<string, string>();
    for (const [hexcode, each] of Object.entries(slackNames)) {
      const emoji = emojiOfHexcode(hexcode);
      const all = typeof each === "string" ? [each] : each;
      for (const name of all) {
        emojiByName.set(name, emoji);
      }
      const [first] = all;
      if (first !== undefined) {
        nameByEmoji.set(bare(emoji), first);
      }
    }
    names = { emojiByName, nameByEmoji };
  }
  return names;
};

/**
 * `emoji` in skin tone `tone` (2 to 6), its modifier after its first
 * character as a person's emoji takes it; undefined when that is no emoji.
 */
const toned = (emoji: string, tone: number): string | undefined => {
  const modifier = String.fromCodePoint(FIRST_MODIFIER + tone - FIRST_TONE);
  // A modifier takes the place of the first character's variation selector.
  const shaded = emoji.replace(/^(?<first>.)\u{FE0F}?/u, `$<first>${modifier}`);
  return RGI_EMOJI.test(shaded) ? shaded : undefined;
};

/**
 * A reaction's Slack name as the emoji, in its skin tone when the emoji
 * takes one; undefined for a workspace's own emoji.
 */
export const emojiOfSlackName = (name: string): string | undefined => {
  const [base = "", tone] = name.split("::skin-tone-");
  const emoji = namesOf().emojiByName.get(base);
  const shade = Number(tone);
  if (
    emoji === undefined ||
    !Number.isInteger(shade) ||
    shade < FIRST_TONE ||
    shade > LAST_TONE
  ) {
    return emoji;
  }
  return toned(emoji, shade) ?? emoji;
};

/**
 * An emoji's Slack name, with its skin tone; undefined for one Slack has
 * no name for, or one in two tones.
 */
export const slackNameOf = (emoji: string): string | undefined => {
  const { emojiByName, nameByEmoji } = namesOf();
  const plain = nameByEmoji.get(bare(emoji));
  if (plain !== undefined) {
    return plain;
  }
  const [modifier, ...others] = new Set(emoji.match(SKIN_TONES));
  const name = nameByEmoji.get(bare(emoji.replaceAll(SKIN_TONES, "")));
  const base = name === undefined ? undefined : emojiByName.get(name);
  if (
    modifier === undefined ||
    others.length > 0 ||
    name === undefined ||
    base === undefined
  ) {
    return undefined;
  }
  const tone = (modifier.codePointAt(0) ?? 0) - FIRST_MODIFIER + FIRST_TONE;
  // Slack names only the tone of an emoji of one person.
  return toned(base, tone) === emoji ? `${name}::skin-tone-${tone}` : undefined;
};
