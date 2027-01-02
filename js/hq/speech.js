/* Sprint 12: spoken replies, with the device's own speech voices (the Web Speech API's speechSynthesis). The text is
   always shown too; reading aloud is a convenience, off until you choose it (Personalize → This device).

   Privacy: voices the browser marks as running on the device (localService) are used by default. Some browsers also
   offer online voices (Chrome's "Google …" voices, for example): those send the text to the browser maker's speech
   service, so they're labelled "online" and used only if you allow them. Nothing is recorded or kept. */
export const SPEECH_KEY = "ash.speech.v1";
export const MODES = [["off", "Off"], ["voice", "When I ask by voice"], ["always", "Always"]];

export function speechPrefs() {
  try { const p = JSON.parse(localStorage.getItem(SPEECH_KEY) || "{}"); return { mode: MODES.some(([m]) => m === p.mode) ? p.mode : "off", voice: typeof p.voice === "string" ? p.voice : "", rate: Number(p.rate) >= 0.6 && Number(p.rate) <= 1.6 ? Number(p.rate) : 1, online: p.online === true }; }
  catch { return { mode: "off", voice: "", rate: 1, online: false }; }
}
export const setSpeechPrefs = (p) => { try { localStorage.setItem(SPEECH_KEY, JSON.stringify({ ...speechPrefs(), ...p })); } catch { /* storage blocked: this visit only */ } };
export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";

/** The device's voices: [{ uri, name, lang, local }] (the list can arrive a moment after the page loads). */
export function voices() {
  if (!canSpeak()) return [];
  return window.speechSynthesis.getVoices().map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang, local: v.localService !== false }));
}

/** Text as it should be read: no markdown, links, record ids or emoji; abbreviations a voice trips on spelled out. */
export function plainForSpeech(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+|#\/\S+/g, " ")
    .replace(/[*_`#>|~]+/g, " ")
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\be\.g\./gi, "for example").replace(/\bi\.e\./gi, "that is").replace(/\bvs\.?\b/gi, "versus")
    .replace(/\s+/g, " ").replace(/ ([.,!?;:])/g, "$1").trim();
}
/** Split into pieces a voice reads reliably (some engines stop after ~15 s of one utterance). */
export function chunks(text, max = 220) {
  const out = [];
  for (const s of plainForSpeech(text).split(/(?<=[.!?;:])\s+/)) {
    if (!s) continue;
    if (out.length && (out.at(-1) + " " + s).length <= max) out[out.length - 1] += ` ${s}`;
    else if (s.length <= max) out.push(s);
    else for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max));
  }
  return out;
}

/** Which voice to use: yours if it's still there (and allowed), else a device voice in your language. */
export function pickVoice(list, prefs, lang = "en") {
  const ok = (v) => v.local || prefs.online;
  const mine = list.find((v) => v.uri === prefs.voice && ok(v));
  if (mine) return mine;
  const base = String(lang).toLowerCase().split("-")[0];
  return list.find((v) => ok(v) && v.lang.toLowerCase() === String(lang).toLowerCase()) || list.find((v) => ok(v) && v.lang.toLowerCase().startsWith(base)) || null;
}

const S = { key: null, paused: false, listeners: new Set() };
const emit = () => { for (const f of S.listeners) { try { f({ key: S.key, paused: S.paused }); } catch { /* fine */ } } };
export const onSpeech = (f) => { S.listeners.add(f); return () => S.listeners.delete(f); };
export const speakingKey = () => S.key;
export const isPaused = () => S.paused;

/** Read text aloud. key: what's being read (so the page can show its controls). → false if it can't. */
export function speak(text, key = "x") {
  try { return speakNow(text, key); } catch { S.key = null; S.paused = false; emit(); return false; } // a speech engine's failure never breaks the page
}
function speakNow(text, key) {
  if (!canSpeak()) return false;
  const synth = window.speechSynthesis;
  synth.cancel();
  const prefs = speechPrefs();
  const v = pickVoice(voices(), prefs, (typeof navigator !== "undefined" && navigator.language) || "en-US");
  if (!v) return false; // no device voice (and online voices not allowed): the text stays on screen
  const real = synth.getVoices().find((x) => x.voiceURI === v.uri);
  const parts = chunks(text);
  if (!parts.length) return false;
  S.key = key; S.paused = false; emit();
  parts.forEach((p, i) => {
    const u = new window.SpeechSynthesisUtterance(p);
    if (real) u.voice = real;
    u.lang = v.lang; u.rate = prefs.rate;
    if (i === parts.length - 1) u.onend = () => { if (S.key === key) { S.key = null; S.paused = false; emit(); } };
    u.onerror = () => { if (S.key === key) { S.key = null; emit(); } };
    synth.speak(u);
  });
  return true;
}
export function stopSpeaking() { if (canSpeak()) window.speechSynthesis.cancel(); S.key = null; S.paused = false; emit(); }
export function pauseSpeaking() { if (!canSpeak() || !S.key) return; window.speechSynthesis.pause(); S.paused = true; emit(); }
export function resumeSpeaking() { if (!canSpeak() || !S.key) return; window.speechSynthesis.resume(); S.paused = false; emit(); }
