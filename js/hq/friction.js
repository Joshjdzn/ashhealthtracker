/* Sprint 12 §7, everyday friction: each task the audit measured (docs/UX_FRICTION_AUDIT.md) that took a trip through
   menus now starts from Quick add or the ⌘K palette in one step, straight into the right editor or page. Nothing here
   skips a confirmation that protects something: money is still only recorded, never moved. */
import { R } from "./registry.js";

R.quick.push(
  { id: "peer-pay", label: "Log a payment with someone", icon: "handshake", dept: "wealth", act: "hq-new", data: { kind: "peer", preset: JSON.stringify({ dir: "received", platform: "venmo" }) }, words: "venmo zelle paid back repay owe payment person friend p2p" },
  { id: "loan-new", label: "New loan", icon: "bank", dept: "wealth", act: "loan-new", words: "loan lent borrowed debt iou" },
  { id: "week-ahead", label: "Review the week ahead", icon: "calendar", dept: "time", href: "#/calendar?v=week", words: "week upcoming plan agenda next seven days" },
  { id: "subs-review", label: "Review subscriptions", icon: "repeat", dept: "wealth", href: "#/subscriptions", words: "subscriptions recurring cancel trial renewals" },
  { id: "biz-received", label: "Business from Specular HQ", icon: "briefcase", dept: "overview", href: "#/ecosystem", words: "specular business commitments deadlines alerts received imported" },
);
