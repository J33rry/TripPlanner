// Characters that hide or reorder text (control codes, zero-width spaces, bidi
// overrides, Unicode tags): a reader can't see them but a model reads them.
// Zero-width joiners stay, as Hindi, Persian and emoji need them.
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;

/** Text from outside, safe to put between a prompt's <<< and >>> markers. */
export const cleanText = (value) =>
  value.replace(HIDDEN, "").replace(/<{3,}|>{3,}/g, " ").trim();
