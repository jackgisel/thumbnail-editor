import { BLEND_MODES, FONT_FAMILIES } from "./types";

/**
 * Markdown description of the editor document format, written for an AI
 * (e.g. Claude over MCP) that creates or edits documents.
 */
export const DOCUMENT_FORMAT_GUIDE = `# Thumbnail editor document format

A document is JSON. It describes one YouTube thumbnail on a **1280×720** canvas.

\`\`\`json
{
  "width": 1280,
  "height": 720,
  "background": "#0f172a",
  "layers": [ /* bottom → top */ ]
}
\`\`\`

## Coordinates
- Pixels. Origin (0,0) is the **top-left**; x grows right, y grows down.
- Every layer has a box: \`x\`, \`y\` (top-left corner of the box before rotation), \`width\`, \`height\`.
- \`rotation\` is in degrees, clockwise, around the box center.
- **Layer order = array order.** \`layers[0]\` is drawn first (the bottom); the last layer is on top. Put backgrounds first and text last.

## Fields every layer has
| field | type | default | notes |
|---|---|---|---|
| type | "image" \\| "text" \\| "rect" \\| "ellipse" \\| "polygon" | required | |
| id | string | generated | unique within the document |
| name | string | by type | shown in the layer list |
| x, y | number | 0 | |
| width, height | number ≥ 1 | by type | |
| rotation | number | 0 | degrees |
| opacity | 0–1 | 1 | |
| visible | boolean | true | |
| locked | boolean | false | locked layers cannot be selected on the canvas |
| blendMode | ${BLEND_MODES.map((m) => `"${m}"`).join(" \\| ")} | "normal" | how the layer mixes with what is below. "screen" for glows/light leaks, "multiply" for shadows/textures, "overlay" for color washes |

A **shadow** object (\`{ color, blur, offsetX, offsetY }\`, blur 0–200 px) is used by image, text, rect, ellipse and polygon layers. It follows the drawn pixels: the alpha edge of a cutout, the glyphs of text, the outline of a shape. **A glow is a shadow with offsetX = offsetY = 0**, a bright color and a large blur (30–60).

## image
| field | type | default | notes |
|---|---|---|---|
| src | string | **required** | an image URL (same-origin \`/api/uploads/...\` URLs or data URLs export reliably) |
| fit | "cover" \\| "contain" \\| "stretch" | "stretch" | **use "cover" for full-canvas backgrounds** so the image is cropped, not distorted |
| crop | { x, y, width, height } | none | fractions 0–1 of the source image, applied before \`fit\` |
| filter | { brightness?, contrast?, saturation?, grayscale?, blur?, hueRotate? } | unchanged | brightness/contrast/saturation 0–3 (1 = unchanged, 1.2 = 20% more); grayscale 0–1 (1 = black and white); blur 0–100 px (blur a background so the subject pops); hueRotate -180–180 degrees |
| role | "reference" | none | a tracing/inspiration overlay: shown in the editor, **never exported** |
| flipX | boolean | false | mirror horizontally, e.g. turn a face toward the headline |
| tint | { mode, color, shadowColor?, amount } | none | applied after \`filter\`. mode "tint": wash \`color\` over the photo keeping its light and dark. mode "duotone": dark tones → \`shadowColor\` (default "#000000"), light tones → \`color\` (the red/black poster look). amount 0–1 mixes with the original (default 1) |
| vignette | 0–1 | 0 | darkens the edges of the image itself (0.4 subtle, 0.8 heavy) |
| mask | { shape, radius?, points?, feather?, stroke? } | none | clip the image to a shape filling its box. shape "ellipse" (a circle when the box is square), "rect" (with corner \`radius\` px) or "polygon" (\`points\`: at least 3 [x, y] pairs, fractions 0–1 of the box). feather 0–200 px softens the edge. stroke { color, width } draws a ring along the mask edge: for ellipse/rect it sits just inside the box edge; for polygon it is centered on the edge |
| outline | { color, width } | none | sticker border that follows the **alpha edge** of a transparent PNG cutout. width 0–80 px; 10–14 is the classic white sticker |
| shadow | { color, blur, offsetX, offsetY } | none | drop shadow or glow following the alpha edge (and the outline, if any) |
| photoId | string | none | id of the library photo this image came from (provenance only, not drawn) |

Order of image effects: crop/fit → flipX → filter → tint/duotone → vignette → mask → outline (under the image) → mask ring → shadow. Effects are drawn into a cached bitmap, so they cost nothing while dragging.

## text
| field | type | default | notes |
|---|---|---|---|
| text | string | **required** | \`\\n\` makes a line break; long lines wrap to \`width\` |
| fontFamily | ${FONT_FAMILIES.map((f) => `"${f}"`).join(" \\| ")} | "${FONT_FAMILIES[0]}" | other families fall back to the default |
| fontSize | 4–400 | 48 | px |
| fontWeight | 100–900 | 600 | |
| fill | CSS color | "#ffffff" | |
| align | "left" \\| "center" \\| "right" | "left" | within the box |
| lineHeight | 0.5–4 | 1.2 | multiple of fontSize |
| stroke | CSS color | none | outline drawn outside the letters |
| strokeWidth | 0–100 | 0 | px; 6–14 is typical for thumbnail text |
| shadow | { color, blur, offsetX, offsetY } | none | e.g. { "color": "rgba(0,0,0,0.7)", "blur": 16, "offsetX": 0, "offsetY": 6 } |
| background | { fill, padding, radius } | none | a pill/box behind the text block |
| letterSpacing | -50–200 | 0 | extra px between letters; 2–6 opens up condensed caps, negative tightens |
| highlights | [{ text, fill, stroke? }] | none | recolor a word or phrase: matched case-insensitively on whole words ("LOTUS" matches "Lotus," but not "LOTUSES"; a phrase like "lotus method" matches across spaces). \`stroke\` overrides the outline color for that word (only drawn when strokeWidth > 0). First matching entry wins |
| autoFit | boolean | false | shrink fontSize (never grow) until the wrapped text fits both the box width and height. Set fontSize to the largest size you want |

Text starts at the top of its box. Make the box tall enough for all lines (≈ lines × fontSize × lineHeight), or set \`autoFit: true\`.

Condensed display fonts ("Anton", "Bebas Neue", "League Gothic", "Bangers", "Archivo Black") only ship one weight: use \`fontWeight: 400\` with them, otherwise the browser fakes a smeared bold. "Barlow Condensed" and "Roboto Condensed" have 700/800/900; "Montserrat", "Poppins" and "Inter" have 700–900; "Oswald" 500–700. "Permanent Marker" is a handwritten marker (weight 400), for name tags and scribbled notes.

## rect / ellipse
| field | type | default | notes |
|---|---|---|---|
| fill | CSS color | rect "#38bdf8", ellipse "#fb7185" | "transparent" allowed |
| stroke | CSS color | "transparent" | |
| strokeWidth | 0–100 | 0 | |
| radius | number ≥ 0 | 0 | rect corner radius |
| gradient | { type, angle?, stops } | none | overrides \`fill\`. type "linear": runs across the box at \`angle\` degrees (0 = left→right, **90 = top→bottom, the default**, 180 = right→left, 270 = bottom→top). type "radial": from the box center (offset 0) to the corners (offset 1), stretched to the box shape; on an **ellipse** layer offset 1 is the ellipse edge, so a glow fades out fully. stops: 2+ of { offset 0–1, color }. Use rgba colors with alpha 0 for fades |
| shadow | { color, blur, offsetX, offsetY } | none | drop shadow or glow around the shape |

## polygon
Triangles, arrows, slanted panels and dividers, burst badges.
| field | type | default | notes |
|---|---|---|---|
| points | [[x, y], …] | **required** | at least 3 vertices, each a fraction 0–1 of the layer box (so resizing the box scales the shape). [0,0] = box top-left, [1,1] = bottom-right |
| fill | CSS color | "#facc15" | |
| stroke | CSS color | "transparent" | |
| strokeWidth | 0–100 | 0 | |
| gradient | same as rect | none | overrides fill |
| shadow | shadow object | none | |

Useful point sets: pointer down \`[[0,0],[1,0],[0.5,1]]\`; triangle right \`[[0,0],[1,0.5],[0,1]]\`; block arrow right \`[[0,0.3],[0.6,0.3],[0.6,0],[1,0.5],[0.6,1],[0.6,0.7],[0,0.7]]\`; diagonal slash band \`[[0.7,0],[1,0],[0.3,1],[0,1]]\`; slanted panel \`[[0,0],[1,0],[0.75,1],[0,1]]\`.

## Recipes for pro thumbnails
Everything is compositing real photos, shapes and text. Typical stack, bottom → top: background photo → darkening/vignette layers → panels and dividers → people cutouts → arrows/badges → headline.

**Sticker cutout** (a person on a transparent PNG with a white border):
\`{ "type": "image", "src": "/api/uploads/person.png", "fit": "contain", "outline": { "color": "#ffffff", "width": 12 }, "shadow": { "color": "rgba(0,0,0,0.6)", "blur": 24, "offsetX": 0, "offsetY": 10 } }\`
Use 10–14 px of outline on a cutout about 600 px tall. Outlines only look right on images with transparency; on a rectangular photo they just frame the box.

**Red duotone portrait** (the red/black poster look):
\`{ "type": "image", "src": "…", "fit": "cover", "filter": { "contrast": 1.3 }, "tint": { "mode": "duotone", "color": "#ff2a2a", "shadowColor": "#140000", "amount": 1 } }\`
Raise contrast for a punchier poster; use "#ffd400"/"#1a1200" for yellow, "#38bdf8"/"#020617" for blue.

**Glow behind a subject**: give the cutout \`"shadow": { "color": "#ffea00", "blur": 50, "offsetX": 0, "offsetY": 0 }\`, or put a radial-gradient ellipse behind it: \`{ "type": "ellipse", "x": 640, "y": 80, "width": 560, "height": 560, "fill": "transparent", "gradient": { "type": "radial", "stops": [ { "offset": 0, "color": "rgba(255,60,60,0.9)" }, { "offset": 1, "color": "rgba(255,60,60,0)" } ] }, "blendMode": "screen" }\`.

**Circle inset with a white ring** (a face or product in a bubble): square box, \`"fit": "cover"\`, \`"mask": { "shape": "ellipse", "stroke": { "color": "#ffffff", "width": 8 } }\`, plus \`"shadow": { "color": "rgba(0,0,0,0.5)", "blur": 20, "offsetX": 0, "offsetY": 6 }\`. Use "crop" to center the face.

**Diagonal split** (before/after, me vs. them): right photo filling the canvas first; then the left photo in a box at x 0, width 760 with \`"mask": { "shape": "polygon", "points": [[0,0],[1,0],[0.8,1],[0,1]] }\` (its edge runs from x 760 at the top to x 608 at the bottom); then a white band covering that edge: \`{ "type": "polygon", "x": 580, "y": 0, "width": 200, "height": 720, "points": [[0.8,0],[1,0],[0.2,1],[0,1]], "fill": "#ffffff" }\` (x 740–780 at the top, 580–620 at the bottom). If you move one, move the other so the band always covers the mask edge.

**Triangle pointer under a label**: a rect label, then \`{ "type": "polygon", "points": [[0,0],[1,0],[0.5,1]], "width": 60, "height": 40, "fill": <label color> }\` placed directly under the rect's center (y = label bottom − 1 so they join).

**Per-word colored headline** ("THE **LOTUS** METHOD"): \`{ "type": "text", "text": "THE LOTUS METHOD", "fontFamily": "Anton", "fontWeight": 400, "fill": "#ffffff", "stroke": "#000000", "strokeWidth": 8, "highlights": [ { "text": "LOTUS", "fill": "#ff2a2a" }, { "text": "METHOD", "fill": "#ffd400" } ], "autoFit": true }\`.

**Dark radial vignette over the whole canvas**: a full-canvas rect with \`"fill": "transparent", "gradient": { "type": "radial", "stops": [ { "offset": 0.45, "color": "rgba(0,0,0,0)" }, { "offset": 1, "color": "rgba(0,0,0,0.75)" } ] }\`. (Or \`"vignette": 0.6\` on the background image itself.)

**Bottom gradient fade** behind a headline: \`{ "type": "rect", "x": 0, "y": 360, "width": 1280, "height": 360, "fill": "transparent", "gradient": { "type": "linear", "angle": 90, "stops": [ { "offset": 0, "color": "rgba(0,0,0,0)" }, { "offset": 1, "color": "rgba(0,0,0,0.85)" } ] } }\`.

## Validation
Unknown fields are ignored. Out-of-range numbers (and polygon/mask points outside 0–1) are clamped. Wrong types, unknown layer types or enum values, an image without \`src\`, a text layer without \`text\`, a polygon with fewer than 3 valid points, a polygon mask without points and a gradient with fewer than 2 stops are errors.

## Example
\`\`\`json
{
  "width": 1280, "height": 720, "background": "#111827",
  "layers": [
    { "type": "image", "name": "Background", "src": "/api/uploads/abc.jpg", "x": 0, "y": 0, "width": 1280, "height": 720, "fit": "cover", "filter": { "saturation": 1.2 } },
    { "type": "rect", "name": "Banner", "x": 60, "y": 470, "width": 620, "height": 170, "fill": "#facc15", "radius": 24, "rotation": -3 },
    { "type": "text", "name": "Headline", "text": "I TRIED IT\\nFOR 30 DAYS", "x": 80, "y": 470, "width": 600, "height": 180, "fontSize": 76, "fontWeight": 800, "fill": "#ffffff", "stroke": "#000000", "strokeWidth": 10, "lineHeight": 1.05, "shadow": { "color": "rgba(0,0,0,0.6)", "blur": 18, "offsetX": 0, "offsetY": 6 } }
  ]
}
\`\`\`
`;
