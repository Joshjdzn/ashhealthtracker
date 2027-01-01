# Record linking, history and deletion (Sprint 07)

Sprint 07's records refer to each other a lot: a reservation belongs to a trip, an expense to a trip and a bank transaction, a subscription to its charges, a loan to its account and payments, a document to a trip or a loan. `js/hq/links.js` (tested in `test/s7links.test.js`) keeps those connections consistent and readable.

## References and links
- **Typed references** are fields in the schema (`REFS`), for example: `txn.tripId → trip`, `txn.billId → bill`, `txn.loanId → loan`, `txn.purchaseId → purchase`; `reservation.tripId → trip`, `reservation.txnIds → txn*` (a list), `reservation.docIds → doc*`; `expense.tripId`, `expense.reservationId`, `expense.txnIds`; `peer.person`, `peer.txnId`, `peer.loanId`, `peer.expenseId`; `loan.person`, `loan.accountId`; `doc.tripId`, `doc.loanId`, `doc.purchaseId`; `purchase.txnId`; `fgoal.accountIds`, `fgoal.tripId`; `place.tripIds`; `trip.with → person*`. References are one-directional and stored on one side only.
- **Free links**: any record can carry `links: [{ k, id, rel }]` for connections the schema doesn't name (an event created from an itinerary item uses `rel: "it:<key>"` so it's never created twice).
- `linksOf(kind, rec)` reads both; `buildIndex(library)` builds the back-link index, so a record can show what points at it without storing the reverse.

## Provenance
Every record can carry `prov: { via, ref, label, batch, at, conf }`, where `via` is manual, import, connected, mail, rule, template, external, calculated or estimated. Pages show it in words (`provText`, `BASIS`): "Imported from a file", "From an email", "Calculated", "Estimated". Imports record their batch so a whole import can be reviewed together.

## Change history
The server writes `hist` on each save (`withHistory` in `server/app.mjs`): when, by whom (`you`, `import`, `rule`, `mail`, `sync` or `match`), which fields changed and, for small values, what they were. A client can't forge history: whatever it sends in `hist` is replaced by the server's. At most 40 entries are kept per record.

## Duplicates and matches
- `duplicates(kind, rec, others)`: the same confirmation, flight or reference number (normalised, so "ABC123" and "abc-123" match), or the same name, dates and amounts, is flagged before saving a reservation or expense.
- `matchTxns(target, txns, …)`: bank transactions that could be a payment, expense, purchase or repayment, scored on amount (exact or within a tolerance), date gap and name, each with its reasons. Only a clear winner (a high score with a clear margin over the next) is marked as the likely one, and even then nothing is linked without the owner.

## Deleting safely
`deletePlan(index, kind, id)` splits what depends on a record into:
- **owned** records that only make sense with it (a trip's reservations and expenses, a reservation's expenses, an account's holdings). Those with no money on them, and not themselves money records, are suggested for deletion too; anything with money recorded (an actual cost, payments, linked bank transactions) is never pre-ticked;
- **linked** records that stay and just lose the link (`unlinkPatch` clears the reference, removes the free link, and drops a deleted person from a split).

If nothing depends on a record it's deleted straight away with **Undo**. Otherwise a dialog shows the plan first. Deleted records go to **Recently deleted** (sealed ext collection `bin`, 30 days, `/api/bin`), and can be restored once; a restore never overwrites a record that exists again with the same identity (409).

## Backups and export
New kinds are in `DATA_ITEMS`, so backups, export, import and restore include them, together with their `links`, `prov` and `hist`. Recently deleted isn't in backups (it's a short-lived safety net, sealed).
