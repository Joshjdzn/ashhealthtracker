/* Document files: a scan of an insurance card, a warranty, a receipt PDF.

   Safeguards:
   - Only PDF, PNG, JPEG, WebP and HEIC, recognised by their first bytes
     (never by name or the browser's claim). Nothing that can run or render
     as a page (HTML, SVG, scripts, Office files) is accepted. 15 MB at most.
   - JPEG location and camera data is removed before storing.
   - The bytes are encrypted (AES-256-GCM, the vault) before they're stored,
     and checked against their SHA-256 when read back.
   - Files are always served as downloads with nosniff and a sandbox policy;
     images may be shown inline in that sandbox. Never cached.
   - Identity documents (passport, licence, ID card) are only accepted when
     the server has its own TOKEN_KEY (not the session-secret fallback), and
     are never part of the off-site copy or any export.
   - The files are not in the JSON backups or exports (the list of documents
     is): Railway's database backups hold them. Keep the originals.
   - Document contents are never read, indexed or sent anywhere. */

import { createHash, randomBytes } from "node:crypto";
import { stripJpegMeta, isJpeg } from "./photos.mjs";

export const MAX_DOC_BYTES = 15 * 1024 * 1024;
export const MAX_DOCS = 2000;

/** The file's real type from its first bytes, or null. */
export function sniff(b) {
  if (!b || b.length < 12) return null;
  if (b.slice(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (b[0] === 0x89 && b.slice(1, 4).toString("latin1") === "PNG" && b[4] === 0x0d && b[5] === 0x0a) return { mime: "image/png", ext: "png" };
  if (isJpeg(b)) return { mime: "image/jpeg", ext: "jpg" };
  if (b.slice(0, 4).toString("latin1") === "RIFF" && b.slice(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (b.slice(4, 8).toString("latin1") === "ftyp" && /^(heic|heix|mif1|msf1|heim|heis)$/.test(b.slice(8, 12).toString("latin1"))) return { mime: "image/heic", ext: "heic" };
  return null;
}
const safeName = (n, ext) => {
  const base = String(n || "document").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[^\w .()-]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80) || "document";
  return `${base}.${ext}`;
};

export function readBytes(req, limit = MAX_DOC_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        // stop keeping it, let the rest drain, and answer 413 (the page sees a reason, not a dropped connection)
        req.removeAllListeners("data"); req.resume();
        reject(Object.assign(new Error(`That file is over ${Math.round(limit / 1048576)} MB`), { status: 413 }));
      }
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function createDocs({ store, vault }) {
  /** Store a file (already read). → { info } or { error, status } */
  async function put(bytes, { name, identity = false }) {
    if (!bytes?.length) return { error: "That file is empty", status: 400 };
    if (bytes.length > MAX_DOC_BYTES) return { error: "That file is over 15 MB", status: 413 };
    const kind = sniff(bytes);
    if (!kind) return { error: "Only PDF, PNG, JPEG, WebP or HEIC files can be kept here", status: 415 };
    if (identity && vault.source !== "TOKEN_KEY") return { error: "Identity documents need the server's own encryption key first: set TOKEN_KEY on Railway (see Owner setup), then add it again.", status: 409 };
    if ((await store.listBlobs()).length >= MAX_DOCS) return { error: `You have ${MAX_DOCS} files — delete some first`, status: 409 };
    const clean = kind.mime === "image/jpeg" ? stripJpegMeta(bytes) : bytes;
    if (!clean) return { error: "That JPEG couldn't be read. Try saving it again, or as a PDF", status: 400 };
    const sha = createHash("sha256").update(clean).digest("hex");
    const info = { id: `f${randomBytes(8).toString("hex")}`, name: safeName(name, kind.ext), mime: kind.mime, size: clean.length, sha, identity: !!identity, createdAt: new Date().toISOString() };
    await store.putBlob(info, vault.sealBytes(clean));
    return { info };
  }
  async function get(id) {
    if (!/^f[0-9a-f]{16}$/.test(String(id))) return null;
    const row = await store.getBlob(id);
    if (!row) return null;
    const data = vault.openBytes(Buffer.from(row.data));
    if (createHash("sha256").update(data).digest("hex") !== row.info.sha) throw Object.assign(new Error("That file didn't pass its integrity check"), { status: 500 });
    return { info: row.info, data };
  }
  const remove = (id) => (/^f[0-9a-f]{16}$/.test(String(id)) ? store.deleteBlob(id) : null);
  return { put, get, remove };
}

/** Headers for sending a stored file: a download, or (images only) shown in a sandbox. */
export function fileHeaders(info, { inline = false } = {}) {
  const show = inline && info.mime.startsWith("image/") && info.mime !== "image/heic";
  return {
    "content-type": info.mime,
    "content-length": String(info.size),
    "content-disposition": `${show ? "inline" : "attachment"}; filename="${info.name.replace(/"/g, "")}"`,
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; img-src 'self'; sandbox",
    "cache-control": "no-store",
    "cross-origin-resource-policy": "same-origin",
  };
}
