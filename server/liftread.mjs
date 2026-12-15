/* ──────────────────────────────────────────────────────────────────────────
   Reading a workout log from a photo. You track lifts in another app; take a
   screenshot (or a photo of a paper log), drop it into Log lifts, and Claude
   reads each exercise and its sets — "3 × 8 @ 75 lb" becomes three sets of
   8 at 75. The page fills the form with what was read; nothing is saved
   until you check it and press Save.

   Uses the Anthropic key and model from Settings → Food lookup. The photo is
   sent to Anthropic to be read and isn't kept here.
   ────────────────────────────────────────────────────────────────────────── */
import { AI_MODELS, DEFAULT_MODEL } from "./ai.mjs";
import { cleanLift } from "../js/sources.js";

export const MAX_LOG_PHOTOS = 4;
const MAX_PHOTO_B64 = 6 * 1024 * 1024; // ~4.5 MB of image; the page sends ≤1800 px JPEGs, far smaller
const MEDIA = { "/9j/": "image/jpeg", iVBORw0KGgo: "image/png", UklGR: "image/webp" };

const nullable = (type, description) => ({ anyOf: [{ type }, { type: "null" }], description });

export const LIFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    isWorkoutLog: { type: "boolean", description: "false if the photos don't show a strength workout log" },
    date: nullable("string", "the workout's date as YYYY-MM-DD, only if a photo shows it"),
    exercises: {
      type: "array",
      description: "each exercise, in the order shown",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string", description: "the exercise as written, tidied (\"DB Bench Press\" → \"Dumbbell bench press\")" },
          matches: nullable("string", "if it's the same exercise as one in the person's list, that exact name; else null"),
          sets: {
            type: "array",
            description: "one item per set actually done",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                reps: { type: "integer", description: "reps in the set" },
                weight: nullable("number", "weight per set as lifted (one dumbbell's for dumbbells); 0 for bodyweight; null if not shown"),
                unit: { anyOf: [{ type: "string", enum: ["lb", "kg"] }, { type: "null" }], description: "lb or kg if the photo says; else null" },
              },
              required: ["reps", "weight", "unit"],
            },
          },
        },
        required: ["name", "matches", "sets"],
      },
    },
    unclear: { type: "array", items: { type: "string" }, description: "anything you couldn't read or that isn't a lift (cardio, a timed hold), in a few words each" },
  },
  required: ["isWorkoutLog", "date", "exercises", "unclear"],
};

const SYSTEM = `You read photos and screenshots of a person's strength-training log — from a workout app or a paper notebook — and write out exactly what they did, set by set.

- One entry per exercise, in the order shown. Each set is its own item: "3 × 8 @ 75 lb" or "75 lb × 8, ×8, ×8" is three sets of 8 reps at 75.
- Weight is per set as lifted. For dumbbells shown as "2 × 30" or "30s", use one dumbbell's weight (30). Bodyweight moves without added weight: 0.
- Use the unit the log shows; null if it shows none. Never convert.
- Only what the photos show. Don't invent sets, reps or weights, and don't fill gaps with guesses: if a number can't be read, leave that set out and say so in "unclear".
- Cardio, stretches and timed holds aren't lifts: name them in "unclear" instead.
- If an exercise is the same as one in the person's list below (another wording, an abbreviation), put that exact name in "matches".
- Several photos are one workout, in order; an exercise split across two photos is one exercise.
- date: only if a photo shows the workout's date. Give it as YYYY-MM-DD, using the year below when the photo has none.
- If the photos aren't a strength workout log, set isWorkoutLog to false and leave exercises empty.`;

export class LiftReadError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

async function defaultClient(apiKey) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  return { sdk: Anthropic, client: new Anthropic({ apiKey, maxRetries: 1, timeout: 120_000 }) };
}

/** The photos as sent: base64 JPEG, PNG or WebP, at most MAX_LOG_PHOTOS. Errors in words. */
export function checkPhotos(raw) {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) return { error: "Add a photo of your workout log" };
  if (list.length > MAX_LOG_PHOTOS) return { error: `Up to ${MAX_LOG_PHOTOS} photos at a time` };
  const out = [];
  for (const p of list) {
    const data = typeof p === "string" ? p.replace(/^data:image\/\w+;base64,/, "") : "";
    if (!data || data.length > MAX_PHOTO_B64 || !/^[A-Za-z0-9+/]+=*$/.test(data)) return { error: "One of those photos couldn't be read — try a JPEG or PNG screenshot" };
    const media = Object.entries(MEDIA).find(([sig]) => data.startsWith(sig))?.[1];
    if (!media) return { error: "Send the photo as a JPEG, PNG or WebP" };
    out.push({ data, media });
  }
  return { photos: out };
}

/** The request body: the photos, then what the model needs to know (today, the names you use). */
export function liftReadRequest(photos, { today, known = [], model = DEFAULT_MODEL }) {
  const names = known.slice(0, 80).map((n) => String(n).slice(0, 60));
  const req = {
    model,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: "medium", format: { type: "json_schema", schema: LIFT_SCHEMA } },
    messages: [{
      role: "user",
      content: [
        ...photos.map((p) => ({ type: "image", source: { type: "base64", media_type: p.media, data: p.data } })),
        { type: "text", text: `Today is ${today} (the year is ${today.slice(0, 4)}).\nExercises I've logged before: ${names.length ? names.join("; ") : "none yet"}.` },
      ],
    }],
  };
  if (model === "claude-opus-5-5") {
    req.betas = ["server-side-fallback-2026-07-01"];
    req.fallbacks = "default";
  }
  return req;
}

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Claude's answer → lifts the form can take, cleaned like typed ones. A set
 * without a unit takes `unit` (your usual one); an exercise that matches a
 * name you've used takes that name, so its history and progress carry on.
 */
export function toLifts(out, { known = [], unit = "lb", today } = {}) {
  const byKey = new Map(known.map((n) => [String(n).trim().toLowerCase(), n]));
  const lifts = [];
  for (const e of Array.isArray(out?.exercises) ? out.exercises.slice(0, 40) : []) {
    const match = e?.matches && byKey.get(String(e.matches).trim().toLowerCase());
    const name = String(match || e?.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const sets = (Array.isArray(e?.sets) ? e.sets.slice(0, 30) : []).map((s) => ({
      reps: s?.reps, weight: s?.weight == null ? 0 : s.weight, unit: s?.unit === "kg" || s?.unit === "lb" ? s.unit : unit,
    }));
    const lift = cleanLift({ exercise: name, sets });
    if (lift) lifts.push(lift);
  }
  const date = typeof out?.date === "string" && KEY_RE.test(out.date) && (!today || out.date <= today) ? out.date : null;
  const unclear = (Array.isArray(out?.unclear) ? out.unclear : []).map((u) => String(u).slice(0, 120)).filter(Boolean).slice(0, 8);
  return { lifts, date, unclear };
}

/**
 * createLiftReader({ keys: () => ({ anthropicKey, anthropicModel }), makeClient })
 *   .read(photos, { today, known, unit }) → { lifts, date, unclear, model }
 */
export function createLiftReader({ keys, makeClient = defaultClient }) {
  let cached = null, cachedFor = "";
  async function read(rawPhotos, { today, known = [], unit = "lb" }) {
    const checked = checkPhotos(rawPhotos);
    if (checked.error) throw new LiftReadError(checked.error, 400);
    const { anthropicKey, anthropicModel } = keys();
    if (!anthropicKey) throw new LiftReadError("Add an Anthropic API key in Settings → Food lookup to read workout photos", 400);
    const model = AI_MODELS.some((m) => m.id === anthropicModel) ? anthropicModel : DEFAULT_MODEL;
    if (!cached || cachedFor !== anthropicKey) { cached = await makeClient(anthropicKey); cachedFor = anthropicKey; }
    const { sdk, client } = cached;
    let res;
    try {
      res = await client.beta.messages.create(liftReadRequest(checked.photos, { today, known, model }));
    } catch (e) {
      if (sdk && e instanceof sdk.AuthenticationError) throw new LiftReadError("Anthropic refused the API key — check it in Settings → Food lookup", 400);
      if (sdk && e instanceof sdk.PermissionDeniedError) throw new LiftReadError("This Anthropic key can't use that model — pick another in Settings → Food lookup", 400);
      if (sdk && e instanceof sdk.RateLimitError) throw new LiftReadError("Anthropic's rate limit was reached — try again in a minute", 429);
      if (sdk && e instanceof sdk.BadRequestError) throw new LiftReadError("Anthropic couldn't take that photo — try a smaller screenshot", 400);
      if (sdk && e instanceof sdk.APIConnectionError) throw new LiftReadError("Couldn't reach Anthropic — check the server's network", 502);
      if (sdk && e instanceof sdk.APIError) throw new LiftReadError(`Anthropic returned an error (${e.status ?? "unknown"})`, 502);
      throw e;
    }
    if (res.stop_reason === "refusal") throw new LiftReadError("The model declined to read this photo — type the sets in instead", 422);
    if (res.stop_reason === "max_tokens") throw new LiftReadError("That log was too long to read in one go — try fewer photos at a time", 502);
    const block = (res.content || []).find((b) => b.type === "text");
    let out;
    try { out = JSON.parse(block?.text ?? ""); } catch { throw new LiftReadError("The photo came back unreadable — try again", 502); }
    if (!out.isWorkoutLog) throw new LiftReadError("That doesn't look like a workout log — try a screenshot of the workout's sets", 422);
    const result = toLifts(out, { known, unit, today });
    if (!result.lifts.length) throw new LiftReadError(`No sets could be read from ${checked.photos.length === 1 ? "that photo" : "those photos"}${result.unclear.length ? ` (${result.unclear.join("; ")})` : ""}`, 422);
    return { ...result, model: res.model || model };
  }
  return { read };
}
