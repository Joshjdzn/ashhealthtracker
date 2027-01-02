// Sprint 12: spoken replies. The text a voice reads, how it is split, which voice is chosen (device voices first;
// online ones only when allowed), and the site allowing its own microphone (and nothing else new).
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainForSpeech, chunks, pickVoice, speechPrefs, MODES } from "../js/hq/speech.js";

test("answers are read without markdown, links, ids or emoji", () => {
  const t = plainForSpeech("**Three** tasks are due ✅. See [the plan](#/plan?d=2027-01-02) or https://example.com/x, e.g. the report.");
  assert.equal(t, "Three tasks are due. See the plan or for example the report.");
  assert.equal(plainForSpeech("```js\ncode()\n```Done"), "Done");
  assert.equal(plainForSpeech(null), "");
});

test("long answers are split at sentences, and nothing is lost", () => {
  const long = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
  const parts = chunks(long, 120);
  assert.ok(parts.length > 3);
  assert.ok(parts.every((p) => p.length <= 120));
  assert.equal(parts.join(" "), plainForSpeech(long));
  const one = "x".repeat(500);
  assert.equal(chunks(one, 200).join(""), one);
});

test("a device voice is chosen; an online voice only when allowed", () => {
  const list = [{ uri: "g", name: "Google US", lang: "en-US", local: false }, { uri: "s", name: "Samantha", lang: "en-US", local: true }, { uri: "d", name: "Anna", lang: "de-DE", local: true }];
  assert.equal(pickVoice(list, { voice: "", online: false }, "en-US").uri, "s");
  assert.equal(pickVoice(list, { voice: "g", online: false }, "en-US").uri, "s", "a chosen online voice isn't used once online voices are off");
  assert.equal(pickVoice(list, { voice: "g", online: true }, "en-US").uri, "g");
  assert.equal(pickVoice(list, { voice: "", online: false }, "de-AT").uri, "d", "same language, other region");
  assert.equal(pickVoice([list[0]], { voice: "", online: false }, "en-US"), null, "no device voice: nothing is read, the text stays");
});

test("spoken replies start off, and bad stored values fall back safely", () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    assert.deepEqual(speechPrefs(), { mode: "off", voice: "", rate: 1, online: false });
    store.set("ash.speech.v1", JSON.stringify({ mode: "shout", rate: 9, online: "yes" }));
    assert.deepEqual(speechPrefs(), { mode: "off", voice: "", rate: 1, online: false });
    store.set("ash.speech.v1", "{not json");
    assert.equal(speechPrefs().mode, "off");
    assert.deepEqual(MODES.map(([m]) => m), ["off", "voice", "always"]);
  } finally { delete globalThis.localStorage; }
});

test("the site may use its own microphone (the browser still asks); camera and location stay off", async () => {
  const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../server/app.mjs", import.meta.url), "utf8"));
  const pp = src.match(/"permissions-policy": "([^"]+)"/)[1];
  assert.match(pp, /microphone=\(self\)/);
  assert.match(pp, /camera=\(\)/);
  assert.match(pp, /geolocation=\(\)/);
});
