# Financial providers: what's verified and what isn't

Researched for Sprint 04 (December 2026). Nothing here has been tested against a real account.
Each claim is labelled with where it comes from:

- **Official**: the provider's own documentation or website.
- **Third-party**: blogs, other open-source projects or community pages. It may be out of date.
- **Unknown**: no source found.

## SimpleFIN (the connector Ash HQ implements)

| Topic | Finding | Source |
|---|---|---|
| Protocol | Version 2 (still marked draft). A setup token is a base64 claim URL. You POST to it once and get back an Access URL containing credentials. Then you GET `/accounts` with HTTP Basic auth. Parameters: `start-date`, `end-date`, `pending`, `account`, `balances-only`, `version=2`. | Official (protocol document, simplefin.org) |
| What an application must do | Handle a 403 on claim and tell the owner the token may be compromised. Use HTTPS only and verify certificates. Store the Access URL as securely as financial data. Handle a 403 from `/accounts`. Show error messages, sanitised. Custom currencies are recommended. | Official |
| Data defined by the protocol | Accounts (balance, available balance, balance date, currency) and transactions (posted, amount, description, pending). **No holdings or positions.** An optional `extra` object is up to each server. | Official |
| Custom currencies | A currency can be a URL instead of an ISO code (points, miles). | Official |
| Bridge price | $1.50 a month or $15 a year, up to 25 institutions and 25 apps. An older Bridge page lists 50¢ per bank per month, so check at sign-up. | Official homepage (search snippet). Third-party pages agree on $15 a year. |
| Bridge coverage | US and Canada. | Third-party |
| Bridge aggregator | Reported to use MX behind the scenes. | Third-party (a mailing-list post) |

### How Ash HQ matches those requirements

- **403 on claim:** handled. The message tells you to disable the token at the Bridge.
- **Network guard:** every request goes through `server/netguard.mjs`. It allows only:
  - https on port 443;
  - a SimpleFIN host (`*.simplefin.org`, or one listed in `SIMPLEFIN_HOSTS`), never an IP address;
  - names that resolve to public addresses, checked on the connection itself.

  Redirects are refused. Certificates are verified (Node's default, never turned off).
- **The Access URL** is sealed by the vault and never sent to the page, backups, exports or logs. Its credentials go in an `Authorization` header, never in a URL.
- **403 or 402 from `/accounts`:** "reconnect" or "check your subscription".
- **Error messages** from the server are shown with markup and links removed.
- **Custom currencies:** listed, never imported as money.

## The five institutions

None of these has been tested with a real login. "Reported" means a third-party source says it works.

| Institution | Through SimpleFIN Bridge: transactions | Balances | Holdings | File export Ash HQ reads |
|---|---|---|---|---|
| Chase | Reported working (checking, savings, cards) | Reported | Not applicable (bank) | Yes: checking and card CSVs (`chase-bank`, `chase-card`) |
| Fidelity | Reported (a Roth IRA and an HSA) | Reported | **Unknown**: not in the protocol. One project reports positions in Bridge data for Fidelity; unverified. | Yes: positions and history CSVs |
| Vanguard | Reported as listed in the Bridge's institution search | Unknown | Unknown | Yes: holdings and activity CSVs |
| Robinhood | **Conflicting**: listed by one blog, which also lists Robinhood's card and banking as unsupported | Unknown | Unknown | Yes: activity CSV |
| Coinbase | Reported as listed in the Bridge's institution search | Unknown | Unknown | Yes: transaction history CSV |

**What this means in practice**

1. For bank and card **transactions and balances** (Chase especially), SimpleFIN Bridge is the likely route. Confirm each institution in the Bridge's own search before paying.
2. For **holdings** at Fidelity, Vanguard, Robinhood and Coinbase, use the broker's own export (Wealth → Portfolio → Import). The SimpleFIN protocol doesn't define holdings, and Ash HQ doesn't read them from SimpleFIN.
3. If a broker's balance comes through SimpleFIN *and* you import its holdings file, map the SimpleFIN account to the same Ash HQ account. Balances are recorded per date, so nothing is counted twice.

## Other providers (researched in Sprint 03, not implemented)

Plaid, Teller, SnapTrade and Coinbase's own API each need a developer account, an application review or per-connection pricing. They aren't implemented. See `docs/SPRINT_03_REPORT.md`.

## When a file isn't recognised

You don't need to send a statement to anyone:

1. Import it anyway. Pick the date, amount and description columns in the importer. Ash HQ remembers that layout (by its column names) and uses it for the next file from the same bank.
2. To have the format recognised automatically, open **Not recognised? Get this format supported without sharing the file** in the importer and copy the file's **shape**. It holds:
   - the column names;
   - the pattern of up to three rows, with every digit shown as 9 and every letter as x;
   - heading lines with their digits masked, and everything after a colon masked.

   There are no amounts, names or account numbers in it. Read it before sharing.
3. A new entry in `PROFILES` (`js/hq/institutions.js`) is written from that shape alone. The tests check it against an invented file of the same shape.

## Sources

- SimpleFIN protocol: the official protocol document (simplefin.org, published from the SimpleFIN documentation repository)
- [SimpleFIN Bridge](https://bridge.simplefin.org) and the older [Bridge pricing page](https://bridge.simplefin.org/simple)
- [SimpleFIN Bridge: Cost, Safety, Supported Banks, Setup](https://opennetworth.ai/blog/simplefin-personal-finance/) (third-party)
- [Fidelity to SimpleFIN](https://banksync.io/sync/fidelity-to-simplefin) (third-party)
- [picsou-finance: SimpleFIN sync](https://github.com/Cloeille/picsou-finance/pull/194) and [brokerage positions](https://github.com/Cloeille/picsou-finance/pull/477) (third-party reports of live data, not read in detail)
- [Sure docs: SimpleFIN](https://docs.sure.am/providers/simplefin) (third-party)
- [Robinhood: third-party connections](https://robinhood.com/us/en/support/articles/third-party-connections/) (official, doesn't mention SimpleFIN)
- [beancount mailing list: SimpleFIN uses MX](https://mail-archive.com/beancount@googlegroups.com/msg06757.html) (third-party)
