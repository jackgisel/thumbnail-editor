import { FONT_FAMILIES } from "./types";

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
| type | "image" \\| "text" \\| "rect" \\| "ellipse" | required | |
| id | string | generated | unique within the document |
| name | string | by type | shown in the layer list |
| x, y | number | 0 | |
| width, height | number ≥ 1 | by type | |
| rotation | number | 0 | degrees |
| opacity | 0–1 | 1 | |
| visible | boolean | true | |
| locked | boolean | false | locked layers cannot be selected on the canvas |

## image
| field | type | default | notes |
|---|---|---|---|
| src | string | **required** | an image URL (same-origin \`/api/uploads/...\` URLs or data URLs export reliably) |
| fit | "cover" \\| "contain" \\| "stretch" | "stretch" | **use "cover" for full-canvas backgrounds** so the image is cropped, not distorted |
| crop | { x, y, width, height } | none | fractions 0–1 of the source image, applied before \`fit\` |
| filter | { brightness?, contrast?, saturation? } | 1 each | 0–3; 1 = unchanged, 1.2 = 20% more |
| role | "reference" | none | a tracing/inspiration overlay: shown in the editor, **never exported** |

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

Text starts at the top of its box. Make the box tall enough for all lines (≈ lines × fontSize × lineHeight).

## rect / ellipse
| field | type | default | notes |
|---|---|---|---|
| fill | CSS color | rect "#38bdf8", ellipse "#fb7185" | "transparent" allowed |
| stroke | CSS color | "transparent" | |
| strokeWidth | 0–100 | 0 | |
| radius | number ≥ 0 | 0 | rect corner radius |

## Validation
Unknown fields are ignored. Out-of-range numbers are clamped. Wrong types, unknown layer types, an image without \`src\` or a text layer without \`text\` are errors.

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
