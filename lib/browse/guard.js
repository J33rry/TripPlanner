// What Roam won't press or fill in on a web page, whatever it's asked: buying,
// signing in and personal details. Checked in the page itself, on the real
// label, just before anything happens.

const squash = (label) => String(label || "").replace(/\s+/g, " ").trim();

const BUYING = /^(book|buy|pay|reserve|checkout|purchase)(\s*(now|ticket|tickets|this|flight|flights|hotel|room|seat|seats|bus|at|for|@|₹|rs)\b|\s*[₹\d@]|\s*$)|\b(book now|pay now|buy now|reserve now|place order|proceed to (pay|book|checkout)|make payment|confirm (booking|and pay)|complete booking|add to cart|request to book)\b/i;
const MESSAGING = /\b(message|contact) (the |your )?host\b/i;
const SIGNING_IN = /\b(log ?in|sign ?in|sign ?up|log ?out|sign ?out|register|create (an )?account|verify otp|send otp|get otp|resend otp|continue with (google|facebook|apple|email))\b/i;
const MOVING_ON = /^(continue|proceed|confirm|next|submit|i agree|agree|accept)( (&|and|to) .*)?$/i;
const PERSONAL_FIELD = /pass(word|code|port)|\botp\b|one.?time|\bcvv\b|\bcvc\b|card.?(number|no|holder)|expiry|\bupi\b|aadha?ar|\bpan\b|\bgst|mobile|phone|e-?mail|irctc|first.?name|last.?name|full.?name|surname|date of birth|\bdob\b|billing|address line/i;

/** Why a button or link can't be pressed, or null when it's fine. */
export function refuseClick(label) {
  const text = squash(label);
  if (SIGNING_IN.test(text)) return "Signing in is for the user to do.";
  if (BUYING.test(text)) return "Roam only looks; booking and paying are for the user to do.";
  if (MESSAGING.test(text)) return "Writing to a host is for the user to do.";
  if (MOVING_ON.test(text)) return "That button moves on to booking or agrees to something, so the user has to press it.";
  return null;
}

/** Why a field can't be filled in, or null when it's fine. */
export function refuseField({ type = "", autocomplete = "", label = "" }) {
  const personal =
    ["password", "email", "tel"].includes(type) ||
    /^(cc-|one-time-code|current-password|new-password|email|tel|name|given-name|family-name|bday)/.test(autocomplete) ||
    PERSONAL_FIELD.test(squash(label));
  return personal ? "That field is for personal, sign-in or payment details, so the user has to fill it in." : null;
}
