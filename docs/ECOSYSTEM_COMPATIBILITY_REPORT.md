# Ecosystem compatibility report

| Peer | Contract | Status | Evidence |
|---|---|---|---|
| Specular HQ | `ecosystem-bridge/1` | **Awaiting peer application compatibility.** Mock-tested only | `test/s10ecosystem.test.js`, `test/s11eco.test.js`, workflow E in `test/s11workflows.test.js` |
| Entertainment OS | `ecosystem-bridge/1` | **Awaiting peer application compatibility.** Mock-tested only | same |

Ash HQ's side is proven against mocks (`server/ecomock.mjs`): envelopes, schemas, keys, scopes, pagination, snapshots, tombstones, rate limits, outages, version mismatch, resync, retention and disconnect. The contract check (Ecosystem → app → Contract check) runs 14 read-only steps against a real address once one is connected, and labels any run on a test double as not live. No live compatibility is claimed. See `ECOSYSTEM_BRIDGE_HANDOFF.md` for what each app needs to build, and `ecosystem/` for the OpenAPI, schemas and fixtures.
