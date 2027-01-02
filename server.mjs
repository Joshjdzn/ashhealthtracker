// Ash Health's web server. On Railway it reads a few Variables; everything
// else — upload tokens, the password after first sign-in, dashboard
// defaults — is changed in the site's own Settings page. Locally, with
// nothing set, it runs open on http://localhost:5173 and keeps the log in
// data/local.json.
//
// Where the log lives decides whether it survives an update: see
// server/storage.mjs. Railway's own disk does not.
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "./server/db.mjs";
import { createApp } from "./server/app.mjs";
import { pickStorage } from "./server/storage.mjs";
import { isIsolated, isolate } from "./server/isolation.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const env = process.env;
const storage = pickStorage(env, root);
const onRailway = storage.onRailway;

if (!storage.persistent) {
  console.error([
    "",
    "[web] ⚠ YOUR DATA IS ON RAILWAY'S TEMPORARY DISK — IT IS ERASED ON EVERY DEPLOY.",
    "[web]   Fix: add a PostgreSQL database to this project, then add the variable",
    "[web]   DATABASE_URL = ${{Postgres.DATABASE_URL}} to this service (or attach a volume).",
    "[web]   Export your data from Settings first; import it after the redeploy.",
    "",
  ].join("\n"));
}

// A restored copy or rehearsal: no outside requests, no schedules (server/isolation.mjs, docs/DISASTER_RECOVERY.md).
const isolation = isIsolated(env) ? isolate() : {};
if (isolation.isolated) console.warn("[web] ASH_ISOLATED: isolated copy. No syncing, notifications, automation or outside requests.");

const store = await openStore({ databaseUrl: storage.databaseUrl, file: storage.file });

// Sessions are signed with SESSION_SECRET if set, otherwise with a secret
// made once and kept in the database, so sign-ins survive restarts.
let secret = env.SESSION_SECRET || (await store.getMeta("sessionSecret"));
if (!secret) {
  secret = randomBytes(32).toString("hex");
  await store.setMeta("sessionSecret", secret);
}

// Locked out? Set PASSWORD_RESET=1 on Railway and redeploy: the password
// set in Settings is dropped and APP_PASSWORD works again. Then remove it.
// Applied once per deploy that has it (Sprint 06): a restart with the variable still set doesn't clear the
// password again or sign everyone out again; removing the variable (one deploy) re-arms it.
{
  const seen = await store.getMeta("passwordResetSeen");
  if (env.PASSWORD_RESET === "1") {
    if (!seen) {
      const auth = (await store.getMeta("auth")) || {};
      await store.setMeta("auth", { epoch: (auth.epoch ?? 0) + 1 });
      await store.setMeta("passwordResetSeen", new Date().toISOString());
      console.warn("[web] PASSWORD_RESET=1: the Settings password was cleared; sign in with APP_PASSWORD, then remove PASSWORD_RESET.");
    } else console.warn("[web] PASSWORD_RESET=1 is still set (already applied). Remove it in Railway → Variables.");
  } else if (seen) await store.setMeta("passwordResetSeen", null);
}

// The address people reach this site at (for Google's sign-in callback).
const publicUrl = (env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : onRailway ? "" : `http://localhost:${Number(env.PORT) || 5173}`)).replace(/\/+$/, "");

const app = await createApp({
  store,
  root,
  password: env.APP_PASSWORD,
  secret,
  ingestToken: env.INGEST_TOKEN,
  requireAuth: onRailway,
  storage,
  version: env.RAILWAY_GIT_COMMIT_SHA || "",
  // Optional: food lookup keys can also be set in Settings → Food lookup.
  // Google (Gmail, Calendar): a Google Cloud OAuth client of your own, and this site's public address
  // for the callback. Without them the Connections page explains what's missing.
  google: {
    clientId: env.GOOGLE_CLIENT_ID || "",
    clientSecret: env.GOOGLE_CLIENT_SECRET || "",
    redirectUri: publicUrl ? `${publicUrl}/api/connect/google/callback` : "",
  },
  // Seals provider tokens, calendar addresses and documents. Set it on Railway (any long random text).
  tokenKey: env.TOKEN_KEY || "",
  // Passkeys are tied to this address. Lost authenticator and recovery codes: SECURITY_RESET (applied once per value).
  publicUrl,
  securityReset: env.SECURITY_RESET || "",
  secretSource: env.SESSION_SECRET ? "env" : "database", // where the fallback encryption key comes from (Settings → Security)
  foodEnv: {
    usdaKey: env.USDA_API_KEY,
    anthropicKey: env.ANTHROPIC_API_KEY,
    fatsecretId: env.FATSECRET_CLIENT_ID,
    fatsecretSecret: env.FATSECRET_CLIENT_SECRET,
  },
  ...isolation,
});

const auth = await store.getMeta("auth");
if (!env.APP_PASSWORD && !auth?.hash) {
  console.warn(onRailway
    ? "[web] No password yet: set APP_PASSWORD in Railway → Variables. The site stays closed until then."
    : "[web] No password set: running open for local use.");
}

const port = Number(env.PORT) || 5173;
app.listen(port, () => console.log(`[web] Ash HQ on :${port} — data in ${storage.where}`));

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => { app.shutdown().catch((e) => console.error("[shutdown]", e.message)).finally(() => process.exit(0)); });
}
