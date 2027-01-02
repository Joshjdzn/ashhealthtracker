// The owner's rule: voice input keeps listening until they stop it, everywhere on the site.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { mergeResults, restartDelay, FATAL, MIC_OK, MIC_CONSENT } from "../js/hq/listen.js";

test("a session's phrases join in order, with unfinished words kept separately", () => {
  assert.deepEqual(mergeResults([{ t: "buy oat milk", final: true }, { t: " and call", final: false }]), { final: "buy oat milk", interim: "and call" });
  assert.deepEqual(mergeResults([{ t: "one", final: true }, { t: "two", final: true }, { t: "three", final: true }]), { final: "one two three", interim: "" });
  assert.deepEqual(mergeResults([]), { final: "", interim: "" });
});

test("browsers that resend phrases (iOS Safari) don't double the words", () => {
  // the same phrase twice in a row
  assert.equal(mergeResults([{ t: "remind me tomorrow", final: true }, { t: "remind me tomorrow", final: true }]).final, "remind me tomorrow");
  // the whole transcript so far, sent again as a new result
  assert.equal(mergeResults([{ t: "dinner with Sam", final: true }, { t: "dinner with Sam on Friday at seven", final: true }]).final, "dinner with Sam on Friday at seven");
  // a long phrase already at the end
  assert.equal(mergeResults([{ t: "I walked for thirty minutes", final: true }, { t: "walked for thirty minutes", final: true }]).final, "I walked for thirty minutes");
});

test("restarts are immediate, and back off only when sessions keep ending at once", () => {
  assert.equal(restartDelay(0), 0);
  assert.equal(restartDelay(1), 0);
  assert.equal(restartDelay(2), 250);
  assert.equal(restartDelay(3), 500);
  assert.equal(restartDelay(20), 4000, "never more than 4 seconds, and never gives up");
  assert.ok(!FATAL.has("no-speech") && !FATAL.has("network") && !FATAL.has("aborted"), "silence and network hiccups never end listening");
});

test("consent explains listening until Stop, and is asked again after the change", () => {
  assert.equal(MIC_OK, "ash.mic.ok.v2");
  assert.match(MIC_CONSENT, /until you press Stop/);
  assert.match(MIC_CONSENT, /never audio/);
  assert.doesNotMatch(MIC_CONSENT, /20 seconds/);
});

test("every voice feature goes through listen.js: no other recognizer, no time limit, no one-shot sessions", async () => {
  const dir = new URL("../js/hq/", import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".js"));
  const offenders = [];
  for (const f of files) {
    if (f === "listen.js") continue;
    const src = await readFile(new URL(f, dir), "utf8");
    if (/SpeechRecognition/.test(src)) offenders.push(`${f}: uses SpeechRecognition directly`);
    if (/\.continuous\s*=\s*false/.test(src)) offenders.push(`${f}: one-shot recognition`);
  }
  for (const f of ["../js/app.js", "../js/views.js"]) {
    const src = await readFile(new URL(f, import.meta.url), "utf8");
    if (/SpeechRecognition/.test(src)) offenders.push(`${f}: uses SpeechRecognition directly`);
  }
  assert.deepEqual(offenders, []);
  const lib = await readFile(new URL("listen.js", dir), "utf8");
  assert.match(lib, /continuous = true/);
  assert.doesNotMatch(lib, /setTimeout\([^)]*stop/i, "no timer ends listening");
  for (const f of ["askview.js", "captureview.js"]) {
    const src = await readFile(new URL(f, dir), "utf8");
    assert.match(src, /from "\.\/listen\.js"/, `${f} uses the shared listener`);
    assert.doesNotMatch(src, /20000|20 seconds/, `${f} has no 20-second limit`);
  }
});
