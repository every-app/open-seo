/**
 * Rewrites typed keyword text into the form DataForSEO stores. It has no data
 * for full-width Latin or half-width katakana ("ｉｐｈｏｎｅ", "ｶﾌｪ"),
 * decomposed accents (Vietnamese "cà phê" typed as e + combining mark),
 * precomposed Hindi nukta letters, or runs of spaces (a single non-breaking
 * or full-width space matches fine and is kept), so those keywords would
 * silently return nothing. NFKC is limited to the width forms because on whole
 * text it also rewrites "㎡" and Korean jamo; full-width "＊" (U+FF0A) is left
 * alone so it doesn't become a research wildcard. NFC then fixes the accents
 * and nukta letters.
 */
export function cleanKeywordText(input: string): string {
  return input
    .replace(/[\uFF01-\uFF09\uFF0B-\uFF5E\uFF61-\uFF9F]+/g, (run) =>
      run.normalize("NFKC"),
    )
    .normalize("NFC")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Cleans and lowercases a keyword the way DataForSEO stores it. Turkish dotted
 * "İ" must become a plain "i": toLowerCase() leaves a combining dot
 * ("i̇stanbul") that matches no keyword data. Turkish-locale lowercasing is no
 * better, because it turns "Istanbul" into "ıstanbul", which has no data
 * either.
 */
export function normalizeKeyword(input: string): string {
  return cleanKeywordText(input).replaceAll("İ", "i").toLowerCase();
}
