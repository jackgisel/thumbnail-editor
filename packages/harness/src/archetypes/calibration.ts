/**
 * Numbers measured from the reference thumbnail each archetype imitates, so
 * layouts match real thumbnails instead of guesses.
 *
 * How they were measured: each reference was cropped to 16:9 and scaled to
 * 1280×720. Head boxes come from the same detector the photo library uses
 * (Moondream "face", which spans hairline/crown to chin), so `head` values
 * compare directly with PhotoMeta face boxes. Cap heights were read off the
 * capital letters. All values are fractions of the canvas (W = 1280, H = 720).
 *
 * Reference per archetype:
 * - versus-split: host vs. guest split by a thin white slash ("You're an idiot.")
 * - subject-labels: host face between OPEN / CLOSED labelled restaurants
 * - dramatic-duo: "$65B … GONE." with a red duotone second person
 * - sticker-cutout: white background, cutout, "Empire of stupid."
 * - inset-quote: town-hall photo, Obama inset, "NO MA'AM" / "HE'S AN ARAB"
 * - three-panel: "THE LOTUS METHOD" over three stills
 * - poster-text: "WAITING FOR WW3" over a cutaway illustration
 * - series-poster: "1945 / AUDIE MURPHY / FARM BOY TURNED HERO" over a B/W scene (Nordyke Camaeho)
 * - title-behind: "ANTHROPIC" behind the head, red "IT'S OVER..." banner (Business Stack)
 */
export const REF = {
  versusSplit: {
    /** Head height of each person (0.59 left, 0.52 right). */
    head: 0.55,
    headCy: 0.4,
    /** The slash runs from (top, 0) to (bottom, H); it is thin and near-vertical. */
    slashTopX: 0.655,
    slashBottomX: 0.585,
    slashWidth: 12,
    /** Two lines right-aligned against the slash, 62–86% down. */
    capHeight: 0.078,
    textTop: 0.6,
    textBottom: 0.88,
  },
  subjectLabels: {
    head: 0.74,
    headCy: 0.4,
    /** Label boxes sit 27–40% down, centred over each item. */
    labelCap: 0.075,
    labelTop: 0.27,
    labelCx: [0.18, 0.83],
    /** Items sit low, 52–85% down, overlapping the subject's shoulders. */
    itemTop: 0.5,
    itemWidth: 0.3,
    itemHeight: 0.33,
  },
  dramaticDuo: {
    /** The main head fills the frame (0.88 measured; capped a little lower). */
    head: 0.82,
    headCx: 0.57,
    headCy: 0.56,
    secondHead: 0.49,
    secondCx: 0.31,
    secondCy: 0.56,
    /** "$65B" / "GONE.": plain bold sans, no outline, centred vertically. */
    capHeight: 0.094,
    textCy: 0.5,
  },
  stickerCutout: {
    head: 0.49,
    headCx: 0.32,
    headCy: 0.44,
    /** One modest line of plain black sans. */
    capHeight: 0.06,
    textCy: 0.59,
  },
  insetQuote: {
    head: 0.37,
    /** Inset circle diameter and centre. */
    insetD: 0.36,
    insetCy: 0.21,
    /** "NO MA'AM": condensed white, no outline, right side, 56–70% down. */
    capHeight: 0.14,
    textCy: 0.63,
    /** Yellow quote caption, bottom-left. */
    quoteCap: 0.075,
    quoteCy: 0.84,
  },
  threePanel: {
    capHeight: 0.1,
    textTop: 0.06,
  },
  posterText: {
    capHeight: 0.13,
  },
  seriesPoster: {
    /** Yellow condensed name: caps 90–251 px, 79% of the width, centered. */
    nameTop: 0.125,
    nameCap: 0.224,
    nameWidth: 0.79,
    nameFill: "#FCE40A",
    /** White year above it: caps 22–70 px. */
    kickerTop: 0.031,
    kickerCap: 0.067,
    /** White subtitle at the bottom: caps 632–692 px. */
    subTop: 0.878,
    subCap: 0.083,
    subWidth: 0.57,
    /** Black and white, punchy. */
    contrast: 1.25,
    /** The figure stands just under the name, centered. */
    subjectAt: { x: 0.5, y: 0.6 },
  },
  titleBehind: {
    /** Huge black word across the top, caps 45–150 px, the head in front of its lower part. */
    wordTop: 0.0625,
    wordCap: 0.146,
    wordWidth: 0.94,
    /** Head (crown to chin) 50% of the height, center at (0.46, 0.37). */
    head: 0.5,
    headCx: 0.46,
    headCy: 0.37,
    /** Red banner 21–78% across, 78–96% down; white caps 0.118 H. */
    bannerCx: 0.499,
    bannerTop: 0.783,
    bannerBottom: 0.96,
    bannerCap: 0.118,
    bannerFill: "#C82B1F",
    paper: "#EDEDEA",
    /** Chromatic glitch copies of the word: cyan left, pink right. */
    glitchOffset: 7,
  },
} as const;

/** No outline, soft drop shadow: how most reference headlines are set. */
export const PLAIN_SHADOW = { color: "rgba(0,0,0,0.55)", blur: 18, offsetX: 0, offsetY: 4 };

/**
 * Where YouTube draws the video-length badge, in 1280×720 px, measured from the
 * reference screenshots (badge "39:09" at 1076–1244 × 602–690 on the smallest
 * card, the worst case) and widened for hour-long durations ("1:02:33").
 * Text never goes here: the badge would cover it.
 */
export const BADGE_ZONE = { x: 1010, y: 590, width: 270, height: 130 } as const;
