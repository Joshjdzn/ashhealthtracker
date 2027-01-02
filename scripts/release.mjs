#!/usr/bin/env node
/* ──────────────────────────────────────────────────────────────────────────
   The release pipeline (docs/DEPLOYMENT.md). One command from a finished change to a confirmed production deploy:

     npm run release:check      every check, nothing pushed (the default)
     npm run release            every check, then push, wait for Railway, confirm production serves this commit
     node scripts/release.mjs --ci      the checks CI runs (no git state, no push, no browser if Playwright is absent)

   Options: --skip-smoke (no browser check), --json (a summary on the last line), --private-terms FILE (words that
   must never be committed, one per line; default: .release-private, which git ignores).

   The checks, in order; any failure stops the release and nothing is pushed:
     1. git: on the deploy branch, everything committed (push only)
     2. syntax: every tracked .js/.mjs file parses
     3. secrets: no keys, tokens, credentialed database addresses, .env files, backups or data files in git
     4. tests: the full suite, then again with every write sealed (ASH_TEST_SEAL_RECORDS=1)
     5. browser: the smoke test (every page, desktop and phone, both themes)
     6. dependencies: no known high or critical vulnerability in what production installs
   Then (release only): push with retries → Railway's deploy gate runs on the server (scripts/predeploy.mjs: a verified
   backup, integrity, a migration rehearsal on an isolated copy; it blocks the deploy if anything fails) → wait for
   GitHub's deployment status for this commit → check /healthz and that /healthz/version is this commit.

   It never claims what it didn't see: a check that couldn't run is reported as not run, and the release isn't called
   confirmed unless production answered with this commit.
   Exit codes: 0 all passed (and, for a release, confirmed live); 1 a check failed; 2 pushed, but the deploy wasn't
   confirmed (see the message).
   ────────────────────────────────────────────────────────────────────────── */
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DEPLOY_BRANCH = "claude/trusting-bardeen-kysq1o";

/* ── secret scanning (pure; tested) ── */
export const SECRET_RULES = [
  ["a private key", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY( BLOCK)?-----/],
  ["a GitHub token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ["an Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{24,}/],
  ["an OpenAI-style API key", /\bsk-(?:proj-)?[A-Za-z0-9]{40,}\b/],
  ["an AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["a Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ["a Stripe live key", /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/],
  ["a database address with a password", /\bpostgres(?:ql)?:\/\/[^\s:@/'"`]+:[^\s@/'"`$]{6,}@(?!localhost|127\.0\.0\.1|\[::1\]|host\b|example)[^\s'"`]+/],
  ["a SimpleFIN access address", /https:\/\/[^\s:@/'"`]+:[^\s@/'"`]{12,}@[^\s'"`]*simplefin/i],
  ["a Google OAuth client secret", /\bGOCSPX-[A-Za-z0-9_-]{20,}/],
  ["a web push private key assignment", /\bVAPID_PRIVATE_KEY\s*=\s*["']?[A-Za-z0-9_-]{40,}/],
];
// files that must never be in git, whatever they contain
export const FORBIDDEN_FILES = [
  ["an environment file", /(?:^|\/)\.env(?:\.(?!example$)[^/]+)?$/],
  ["a data file", /^data\//],
  ["a backup", /\.backups\/|\.json\.gz$|\.ashx$|(?:^|\/)ash-hq-(?:export|backup)[^/]*\.json$/],
  ["a recovery kit", /recovery[-_ ]?kit[^/]*\.(?:txt|pdf)$/i],
  ["a review archive", /ASH_HQ_SPRINT_[^/]*\.zip$/],
  ["a key file", /\.(?:pem|p12|pfx|key)$/],
];
const SKIP_CONTENT = /\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|otf|wasm|zip|gz|pdf|traineddata)$|^vendor\/|^package-lock\.json$/;

/** → [{ file, line, what }] for one file's text. privateTerms: exact words (case-sensitive, whole word). */
export function scanText(file, text, privateTerms = []) {
  const out = [];
  const lines = text.split("\n");
  const terms = privateTerms.filter(Boolean).map((t) => [t, new RegExp(`(?<![A-Za-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`)]);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.length > 4000) continue; // minified or generated
    if (l.includes("release-scan: synthetic")) continue; // an invented fixture, marked in the code where it sits
    for (const [what, re] of SECRET_RULES) if (re.test(l)) out.push({ file, line: i + 1, what });
    for (const [, re] of terms) if (re.test(l)) out.push({ file, line: i + 1, what: "a private word from your list" });
  }
  return out;
}
export function scanNames(files) {
  const out = [];
  for (const f of files) for (const [what, re] of FORBIDDEN_FILES) if (re.test(f)) out.push({ file: f, line: 0, what });
  return out;
}

/** The failing tests in node:test output, each with its assertion and location (pure; tested). */
export function failureSummary(out) {
  const lines = String(out).split("\n"), keep = [];
  lines.forEach((l, i) => {
    if (!/^\s*not ok/.test(l) || /# (?:SKIP|TODO)/.test(l)) return;
    keep.push(l.trim());
    let inStack = false;
    for (const x of lines.slice(i + 1, i + 40)) {
      if (/^\s*(?:ok|not ok) \d/.test(x) || /^\s*\.\.\.\s*$/.test(x)) break;
      if (/^\s+stack:/.test(x)) { inStack = true; continue; }
      if (inStack && !/^\s+(?:location|error|expected|actual|operator|failureType|code|name):/.test(x)) continue;
      inStack = false;
      if (x.trim() && x.trim() !== "---") keep.push(`    ${x.trim()}`);
    }
  });
  return `${keep.slice(0, 80).join("\n")}\n${lines.filter((l) => /^# (?:tests|pass|fail)/.test(l)).join("\n")}`;
}

/* ── running things ── */
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };

function run(cmd, list, { env = {}, quiet = false, timeoutMs = 15 * 60_000 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const p = spawn(cmd, list, { cwd: root, env: { ...process.env, ...env }, stdio: quiet ? ["ignore", "pipe", "pipe"] : ["ignore", "pipe", "pipe"] });
    let out = "";
    const keep = (d) => { out += d; if (out.length > 400_000) out = out.slice(-200_000); };
    p.stdout.on("data", keep);
    p.stderr.on("data", keep);
    const t = setTimeout(() => p.kill("SIGTERM"), timeoutMs);
    p.on("close", (code) => { clearTimeout(t); resolve({ code, out, ms: Date.now() - started }); });
    p.on("error", (e) => { clearTimeout(t); resolve({ code: 127, out: String(e.message), ms: Date.now() - started }); });
  });
}
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = (ms) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;

async function main() {
  const ci = has("--ci");
  const push = !ci && (has("--push") || process.env.npm_lifecycle_event === "release");
  const results = [];
  const say = (m) => console.log(m);
  const step = (name, state, detail = "") => { results.push({ name, state, detail }); say(`${state === "pass" ? "✓" : state === "fail" ? "✗" : state === "warn" ? "!" : "–"} ${name}${detail ? `: ${detail}` : ""}`); };
  const done = (code, note = "") => {
    if (note) say(`\n${note}`);
    if (has("--json")) console.log(JSON.stringify({ ok: code === 0, code, results }));
    process.exit(code);
  };
  const failed = (name, detail, out = "") => { step(name, "fail", detail); if (out) say(out.trim().split("\n").slice(-90).join("\n")); done(1, "Release stopped: nothing was pushed."); };

  say(`Ash HQ release ${push ? "(checks, then push and confirm)" : ci ? "(CI checks)" : "(checks only)"}\n`);

  /* 1. git */
  let sha = "", branch = "";
  try { sha = git("rev-parse", "HEAD"); branch = git("rev-parse", "--abbrev-ref", "HEAD"); } catch { if (!ci) failed("git", "not a git checkout"); }
  if (push) {
    if (branch !== DEPLOY_BRANCH) failed("git", `on ${branch}, not the deploy branch ${DEPLOY_BRANCH}`);
    const dirty = git("status", "--porcelain");
    if (dirty) failed("git", `uncommitted changes (${dirty.split("\n").length} file${dirty.split("\n").length === 1 ? "" : "s"}): commit them first`);
    step("git", "pass", `${branch} at ${sha.slice(0, 7)}, everything committed`);
  } else if (sha) step("git", "pass", `${branch} at ${sha.slice(0, 7)}${git("status", "--porcelain") ? " (uncommitted changes are checked too)" : ""}`);

  /* 2. syntax */
  // tracked files plus new ones not yet committed (ignored files excluded): what a commit could carry
  const tracked = git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean).filter((f, i, a) => a.indexOf(f) === i && existsSync(join(root, f)));
  const code = tracked.filter((f) => /\.(?:mjs|js)$/.test(f) && !f.startsWith("vendor/"));
  const bad = [];
  for (let i = 0; i < code.length; i += 40) {
    const batch = code.slice(i, i + 40);
    await Promise.all(batch.map(async (f) => { const r = await run(process.execPath, ["--check", f], { quiet: true, timeoutMs: 30_000 }); if (r.code !== 0) bad.push(`${f}\n${r.out.trim().split("\n").slice(0, 6).join("\n")}`); }));
  }
  if (bad.length) failed("syntax", `${bad.length} file${bad.length === 1 ? "" : "s"} don't parse`, bad.join("\n\n"));
  step("syntax", "pass", `${code.length} files parse`);

  /* 3. secrets */
  const termsFile = opt("--private-terms") || join(root, ".release-private");
  const terms = existsSync(termsFile) ? readFileSync(termsFile, "utf8").split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#")) : [];
  const found = scanNames(tracked);
  for (const f of tracked) {
    if (SKIP_CONTENT.test(f)) continue;
    const p = join(root, f);
    if (statSync(p).size > 3_000_000) continue;
    found.push(...scanText(f, readFileSync(p, "utf8"), terms));
  }
  // found values are never printed: only where they are and what kind
  if (found.length) failed("secrets", `${found.length} finding${found.length === 1 ? "" : "s"}`, found.slice(0, 30).map((x) => `  ${x.file}${x.line ? `:${x.line}` : ""}: ${x.what}`).join("\n"));
  step("secrets", "pass", `${tracked.length} files git could commit${terms.length ? `, ${terms.length} private words checked` : ""}`);

  /* 4. tests */
  // against a real Postgres (TEST_DATABASE_URL) the files share one scratch database, so they run one at a time
  const testCmd = process.env.TEST_DATABASE_URL ? ["sh", ["-c", "node --test --test-concurrency=1 test/*.test.js"]] : ["npm", ["test"]];
  const t1 = await run(...testCmd);
  const count = (out, k) => Number((out.match(new RegExp(`^# ${k} (\\d+)`, "m")) || [])[1] || 0);
  // a failure keeps its whole log, and shows each failing test with its assertion and where it is
  const why = (out) => {
    const log = join(tmpdir(), `ash-release-${Date.now()}.log`);
    try { writeFileSync(log, out); } catch { /* the summary still shows the failures */ }
    return `${failureSummary(out)}\nFull log: ${log}`;
  };
  if (t1.code !== 0) failed("tests", `${count(t1.out, "fail")} failing`, why(t1.out));
  step("tests", "pass", `${count(t1.out, "pass")} passed, ${count(t1.out, "skip")} skipped${process.env.TEST_DATABASE_URL ? ", Postgres included" : " (Postgres tests need TEST_DATABASE_URL)"} (${secs(t1.ms)})`);
  const t2 = await run(...testCmd, { env: { ASH_TEST_SEAL_RECORDS: "1" } });
  if (t2.code !== 0) failed("tests, every write sealed", `${count(t2.out, "fail")} failing`, why(t2.out));
  step("tests, every write sealed", "pass", `${count(t2.out, "pass")} passed (${secs(t2.ms)})`);

  /* 5. browser */
  if (has("--skip-smoke")) step("browser smoke test", "skip", "skipped (--skip-smoke)");
  else {
    const sm = await run(process.execPath, ["scripts/smoke.mjs"], { timeoutMs: 20 * 60_000 });
    if (sm.code === 2) { if (push) failed("browser smoke test", "Playwright isn't available here; a release needs it (or --skip-smoke, reported as skipped)"); step("browser smoke test", "skip", "not run: Playwright isn't available"); }
    else if (sm.code !== 0) failed("browser smoke test", "a page failed", sm.out);
    else step("browser smoke test", "pass", `every page, desktop and phone (${secs(sm.ms)})`);
  }

  /* 6. dependencies */
  const au = await run("npm", ["audit", "--omit=dev", "--audit-level=high", "--json"], { timeoutMs: 120_000 });
  let audit = null;
  try { audit = JSON.parse(au.out.slice(au.out.indexOf("{"))); } catch { audit = null; }
  const v = audit?.metadata?.vulnerabilities;
  if (!v) step("dependencies", "skip", "not run: the vulnerability database couldn't be reached");
  else if ((v.high || 0) + (v.critical || 0) > 0) failed("dependencies", `${v.critical || 0} critical and ${v.high || 0} high in production dependencies (npm audit --omit=dev)`);
  else step("dependencies", "pass", `no high or critical (${v.moderate || 0} moderate, ${v.low || 0} low)`);

  /* who can read the repository: Ash HQ's data is never in it, but its code, docs and the owner's briefs are */
  if (!ci) {
    const repoName = process.env.GITHUB_REPOSITORY || ((() => { try { return git("remote", "get-url", "origin"); } catch { return ""; } })().match(/[/:]([^/:]+\/[^/]+?)(?:\.git)?$/) || [])[1];
    let vis = null;
    try { vis = repoName ? JSON.parse(execFileSync("gh", ["api", `repos/${repoName}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).private : null; } catch { vis = null; }
    if (vis === false) step("repository", "warn", "public: anyone can read the code and docs (no data or secrets are in it). Make it private in GitHub → Settings → General → Danger Zone");
    else if (vis === true) step("repository", "pass", "private");
    else step("repository", "skip", "visibility not checked (GitHub's API isn't reachable)");
  }

  if (!push) done(0, ci ? "CI checks passed." : "All checks passed. Nothing was pushed (npm run release pushes and confirms the deploy).");

  /* push */
  let pushed = false;
  for (let i = 0; i < 5 && !pushed; i++) {
    if (i) { say(`  push failed, retrying in ${2 ** i}s`); await sleep(2 ** i * 1000); }
    const r = await run("git", ["push", "-u", "origin", DEPLOY_BRANCH], { timeoutMs: 120_000 });
    if (r.code === 0) pushed = true;
    else if (/rejected|non-fast-forward|fetch first/.test(r.out)) failed("push", "the remote branch has commits this checkout lacks: fetch and merge them (never force-push), then release again", r.out);
  }
  if (!pushed) failed("push", "couldn't reach GitHub after 5 tries");
  step("push", "pass", `${sha.slice(0, 7)} → ${DEPLOY_BRANCH}`);

  /* wait for Railway's deployment of this commit (GitHub deployment statuses) */
  const repo = process.env.GITHUB_REPOSITORY || (git("remote", "get-url", "origin").match(/[/:]([^/:]+\/[^/]+?)(?:\.git)?$/) || [])[1];
  const gh = (path) => { try { return JSON.parse(execFileSync("gh", ["api", path], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { return null; } };
  if (!repo || gh(`repos/${repo}`) === null) done(2, "Pushed, but GitHub's API isn't reachable from here (gh), so the deploy can't be confirmed. Check the deployment in Railway, then Settings → Data protection → After an update.");
  say("  waiting for Railway to start the deployment…");
  let dep = null;
  for (const until = Date.now() + 10 * 60_000; !dep && Date.now() < until; await sleep(10_000)) dep = (gh(`repos/${repo}/deployments?sha=${sha}&per_page=5`) || [])[0] || null;
  if (!dep) done(2, "Pushed, but no deployment of this commit appeared within 10 minutes. Check Railway (is the service connected to this branch?).");
  say("  deploying (Railway runs the deploy gate first: a verified backup, integrity and a migration rehearsal)…");
  let st = null;
  for (const until = Date.now() + 25 * 60_000; Date.now() < until; await sleep(15_000)) {
    st = (gh(`repos/${repo}/deployments/${dep.id}/statuses?per_page=1`) || [])[0] || null;
    if (st && ["success", "failure", "error", "inactive"].includes(st.state)) break;
  }
  if (!st || !["success"].includes(st.state)) {
    if (st && (st.state === "failure" || st.state === "error")) { step("deployment", "fail", `Railway reported ${st.state}`); done(2, "The deployment failed. If the deploy gate blocked it, production is unchanged and still on the previous version: Settings → Data protection → Deployment gate says why. Otherwise see the deployment log in Railway."); }
    done(2, `Pushed, but the deployment hadn't finished after 25 minutes (${st?.state || "no status"}).`);
  }
  // Railway marks a deployment successful only after the new version passed its health check (railway.json:
  // healthcheckPath /healthz), so success means this commit is up and answering.
  step("deployment", "pass", "Railway reported success: the new version passed its /healthz health check");

  /* confirm production is serving this commit, directly, when its address is known. GitHub's deployment link is
     Railway's dashboard, not the site, and the address is never kept in the repository: ASH_PUBLIC_URL. */
  const base = (process.env.ASH_PUBLIC_URL || "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(base)) {
    step("live check", "skip", "not run: no public address (set ASH_PUBLIC_URL to check the serving commit directly)");
    done(0, "Released: Railway deployed this commit and its health check passed. The serving commit wasn't checked directly (no ASH_PUBLIC_URL).");
  }
  let live = "";
  for (const until = Date.now() + 5 * 60_000; Date.now() < until; await sleep(10_000)) {
    try {
      const h = await fetch(`${base}/healthz`, { redirect: "manual" });
      const v2 = await fetch(`${base}/healthz/version`, { redirect: "manual" });
      live = v2.ok ? (await v2.text()).trim() : "";
      if (h.ok && live && sha.startsWith(live)) break;
    } catch { live = ""; }
  }
  if (!live || !sha.startsWith(live)) { step("live check", "fail", live ? `production serves ${live.slice(0, 7)}, not ${sha.slice(0, 7)}` : "production didn't answer with its version"); done(2, "Railway reported success, but production isn't confirmed to be serving this commit yet."); }
  step("live check", "pass", `production answers and serves ${sha.slice(0, 7)}`);
  done(0, "Released and confirmed. The start-up check (every record and day still there) is in Settings → Data protection → After an update.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(`release: ${e.message}`); process.exit(1); });
