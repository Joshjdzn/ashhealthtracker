/* Sprint 10: does text look like a secret (a password, recovery codes, a seed phrase, a private key, a random token)?
   Used by the browser before saving and by cleanRecord on both sides, so a kind marked `noSecrets` can never hold one.
   No imports: records.js depends on it. Tested in test/s10studio.test.js. */
const BIP39ISH = /^(?:[a-z]{3,8}\s+){11,23}[a-z]{3,8}$/i;
/**
 * Does a piece of text look like a secret? Then Ash refuses to store it. Catches "password: …", recovery-code
 * lists, 12–24-word seed phrases, private keys, and long random-looking tokens. Errs on the side of refusing.
 */
export function looksSecret(text = "") {
  const t = String(text).trim();
  if (!t) return false;
  if (/\b(pass(word|code|phrase)?|pwd|pin|secret|seed|mnemonic|recovery (code|key)s?|private key|api key|otp)\s*[:=]/i.test(t)) return true;
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) return true;
  for (const line of t.split(/\n+/)) {
    const words = line.trim().toLowerCase();
    if (BIP39ISH.test(words)) return true;
  }
  if (/(?:\b[A-Z0-9]{4,5}-[A-Z0-9]{4,5}\b[\s,;]*){4,}/.test(t)) return true; // a list of recovery codes
  for (const tok of t.split(/\s+/)) {
    if (tok.length >= 24 && /[A-Z]/.test(tok) && /[a-z]/.test(tok) && /\d/.test(tok) && !/^https?:\/\//i.test(tok)) return true;
    if (/^(0x)?[0-9a-f]{40,}$/i.test(tok)) return true; // a key in hex
  }
  return false;
}
