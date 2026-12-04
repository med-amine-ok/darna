/**
 * Upload rules shared by the browser and the server actions (client-safe).
 * They mirror backend apps/media/services.py (PURPOSE_RULES): the backend
 * checks everything again, these only give a fast, friendly answer.
 */

export const UPLOAD_PURPOSES = ["listing_photo", "avatar", "logo", "document", "message_attachment"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/** Purposes tied to a host workspace (the server action adds X-Host-Account). */
export const WORKSPACE_PURPOSES: readonly UploadPurpose[] = ["listing_photo", "logo", "document"];

const MB = 1024 * 1024;

/** Every common picture format; SVG is never accepted (it can carry scripts). */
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
];
const DOCUMENT_TYPES = [...IMAGE_TYPES, "application/pdf"];

/** `accept` attribute of file inputs. */
export const IMAGE_ACCEPT = [...IMAGE_TYPES, ".heic", ".heif", ".avif"].join(",");
export const DOCUMENT_ACCEPT = [...DOCUMENT_TYPES, ".heic", ".heif", ".avif", ".pdf"].join(",");

export function acceptFor(purpose: UploadPurpose): string {
  return purpose === "document" || purpose === "message_attachment" ? DOCUMENT_ACCEPT : IMAGE_ACCEPT;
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
  pdf: "application/pdf",
};

/** MIME type of a picked file; some phones send HEIC with an empty type, so the extension decides then. */
export function mimeOf(file: { name: string; type: string }): string {
  const type = (file.type || "").toLowerCase();
  if (type === "image/heif") return "image/heic";
  if (type && type !== "application/octet-stream") return type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TYPES[ext] ?? type;
}

/** null when the file may be sent for `purpose`, else the error code to show. */
export function checkFile(
  file: { name: string; type: string; size: number },
  purpose: UploadPurpose
): "FILE_TYPE_NOT_ALLOWED" | "FILE_TOO_LARGE" | null {
  const mime = mimeOf(file);
  const allowed = purpose === "document" || purpose === "message_attachment" ? DOCUMENT_TYPES : IMAGE_TYPES;
  if (!allowed.includes(mime) || mime.includes("svg")) return "FILE_TYPE_NOT_ALLOWED";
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
