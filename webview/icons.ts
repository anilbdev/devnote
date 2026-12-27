/** Pictures for buttons, as SVG text. Most come from Lucide (https://lucide.dev). */
export {
  ALargeSmall as FORMAT,
  Ban as NONE,
  Baseline as TEXT_COLOR,
  Bold as BOLD,
  Check as DONE,
  Code as INLINE_CODE,
  Copy as COPY,
  Grid2x2X as DELETE_TABLE,
  Heading as HEADING,
  Heading1 as HEADING_1,
  Heading2 as HEADING_2,
  Heading3 as HEADING_3,
  Highlighter as HIGHLIGHT,
  Italic as ITALIC,
  Link as LINK,
  List as BULLET_LIST,
  ListOrdered as NUMBERED_LIST,
  Minus as LINE,
  SquareCode as CODE_SNIPPET,
  Strikethrough as STRIKE,
  Table as TABLE,
  TextQuote as QUOTE,
  Type as NORMAL_TEXT,
} from "lucide-static";

/** Draws a picture in the style of the ones above, which has a square of 24 to draw in. */
const draw = (shapes: string, turn = 0) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(${turn} 12 12)">${shapes}</g></svg>`;

const plusAboveRow = '<rect x="3" y="13" width="18" height="8" rx="2"/><path d="M12 2.5v7M8.5 6h7"/>';
const crossedRow = '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="m9.5 9.5 5 5m0-5-5 5"/>';

export const ROW_ABOVE = draw(plusAboveRow);
export const ROW_BELOW = draw(plusAboveRow, 180);
export const DELETE_ROW = draw(crossedRow);
export const COLUMN_LEFT = draw(plusAboveRow, -90);
export const COLUMN_RIGHT = draw(plusAboveRow, 90);
export const DELETE_COLUMN = draw(crossedRow, 90);
/** The usual sign for markdown: an M and an arrow down. */
export const SOURCE = draw(
  '<rect x="1.5" y="5" width="21" height="14" rx="2"/><path d="M5.5 15V9l3 3.2 3-3.2v6M17 9v6m-2.4-2.4L17 15l2.4-2.4"/>',
);
