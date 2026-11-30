// "Điểm nổi bật" cells: is the text really cut? (pure; the browser supplies the measurements.)

/** Space the arrow takes at the right of a cell (px); `.v3hl__cell.is-more .v3hl__x` has the same padding. */
export const ARROW_SPACE = 32

/** A line is cut when its content is wider than its box (1 px of sub-pixel rounding is ignored). */
export const isClamped = (box: { scrollWidth: number; clientWidth: number }): boolean => box.scrollWidth - box.clientWidth > 1
