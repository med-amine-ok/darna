/**
 * Upload rules shared by the browser and the server actions (client-safe).
 * They mirror backend apps/media/services.py (PURPOSE_RULES): the backend
 * checks everything again, these only give a fast, friendly answer.
 */

/** Most photos in one gallery (listing, room type or trip); backend catalog.services.MAX_PHOTOS. */
export const MAX_LISTING_PHOTOS = 10;

export const UPLOAD_PURPOSES = ["listing_photo", "avatar", "logo", "document", "message_attachment"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/** Purposes tied to a host workspace (the server action adds X-Host-Account). */
export const WORKSPACE_PURPOSES: readonly UploadPurpose[] = ["listing_photo", "logo", "document"];

const MB = 1024 * 1024;

/**
 * Every common picture format, SVG included: the server cleans an SVG and
 * turns it into a normal picture, it is never stored or shown as SVG.
 */
export const IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
  "image/gif",
  "image/bmp",
  "image/tiff",
  "image/svg+xml",
];
/** Identity papers and host documents: PDF only. */
const DOCUMENT_TYPES = ["application/pdf"];
/** Dispute evidence and message attachments: pictures or PDF. */
const ATTACHMENT_TYPES = [...IMAGE_TYPES, "application/pdf"];

/** `accept` attribute of file inputs. */
export const IMAGE_ACCEPT = [...IMAGE_TYPES, ".heic", ".heif", ".avif", ".svg"].join(",");
export const DOCUMENT_ACCEPT = [...DOCUMENT_TYPES, ".pdf"].join(",");
export const ATTACHMENT_ACCEPT = [...ATTACHMENT_TYPES, ".heic", ".heif", ".avif", ".svg", ".pdf"].join(",");

function typesFor(purpose: UploadPurpose): string[] {
  if (purpose === "document") return DOCUMENT_TYPES;
  if (purpose === "message_attachment") return ATTACHMENT_TYPES;
  return IMAGE_TYPES;
}

export function acceptFor(purpose: UploadPurpose): string {
  if (purpose === "document") return DOCUMENT_ACCEPT;
  if (purpose === "message_attachment") return ATTACHMENT_ACCEPT;
  return IMAGE_ACCEPT;
}

export function maxBytesFor(purpose: UploadPurpose): number {
  return purpose === "document" || purpose === "message_attachment" ? 10 * MB : 15 * MB;
}

const EXTENSION_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heic",
  avif: "image/avif",
  gif: "image/gif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

/** Other names browsers and phones give to the accepted types (mirrors backend MIME_ALIASES). */
const MIME_ALIASES: Record<string, string> = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/x-png": "image/png",
  "image/heif": "image/heic",
  "image/heic-sequence": "image/heic",
  "image/heif-sequence": "image/heic",
  "image/x-ms-bmp": "image/bmp",
  "image/x-bmp": "image/bmp",
  "image/tif": "image/tiff",
  "image/svg": "image/svg+xml",
  "text/svg+xml": "image/svg+xml",
  "application/x-pdf": "application/pdf",
};

/** MIME type of a picked file from its label; some phones send an empty type, so the extension decides then. */
export function mimeOf(file: { name: string; type: string }): string {
  const raw = (file.type || "").split(";")[0].trim().toLowerCase();
  const type = MIME_ALIASES[raw] ?? raw;
  if (type && type !== "application/octet-stream") return type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TYPES[ext] ?? type;
}

/**
 * Real type of a file from its first bytes (mirrors backend scanning.sniff_mime),
 * or null when unknown. Phones often label photos wrongly (`image/jpg`, no type
 * at all from a gallery app, a HEIC photo named .jpg), and the server compares
 * the label with the content, so the content decides.
 */
export function sniffMime(head: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode.apply(null, Array.from(head.subarray(from, to)));
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "image/heic";
  }
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif";
  if (ascii(0, 2) === "BM") return "image/bmp";
  if (starts(0x49, 0x49, 0x2a, 0x00) || starts(0x4d, 0x4d, 0x00, 0x2a)) return "image/tiff";
  if (ascii(0, 1024).includes("%PDF-")) return "application/pdf"; // a few bytes may come first (allowed)
  const text = new TextDecoder("utf-8", { fatal: false }).decode(head).replace(/^\uFEFF/, "");
  if (/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(text)) return "image/svg+xml";
  return null;
}

/** null when the file may be sent for `purpose`, else the error code to show. */
export function checkFile(
  file: { name: string; type: string; size: number },
  purpose: UploadPurpose
): "FILE_TYPE_NOT_ALLOWED" | "FILE_TOO_LARGE" | null {
  const mime = mimeOf(file);
  if (!typesFor(purpose).includes(mime)) return "FILE_TYPE_NOT_ALLOWED";
  if (file.size > maxBytesFor(purpose)) return "FILE_TOO_LARGE";
  return null;
}

/** Where to send the raw file (answer of POST /media/uploads). */
export interface UploadSlot {
  mediaId: string;
  method: "PUT" | "POST";
  url: string;
  headers: Record<string, string>;
}

/** A checked, compressed and stored file (answer of POST /media/{id}/complete). */
export interface UploadedMedia {
  id: string;
  purpose: UploadPurpose;
  status: "quarantined" | "ready" | "rejected" | "deleted";
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  /** Public address of a picture (empty for private files such as documents). */
  url: string;
  thumbUrl: string;
  rejectionCode: string | null;
}
