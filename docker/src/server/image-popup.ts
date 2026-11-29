/**
 * Image popup events: an external caller (for example a Homey Flow with an image
 * token) asks the dashboard to show a still image with a title.
 *
 * Rules (same as the camera popup):
 * - Only one popup is active. A new event replaces the current one, and so does a camera popup.
 * - `expiresAt` is optional and follows the same rules as API notifications.
 *   Without it the popup stays open until it is dismissed or replaced.
 * - `sound` is optional and must be one of the built-in sounds in `public/sounds`.
 *
 * The image is kept in memory for the active popup only. It is never written to disk.
 */
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { ApiNotificationValidationError, parseExpiry, validateText } from "./notifications-api.js";
import { CAMERA_POPUP_MAX_DURATION_MS, CAMERA_POPUP_SOUNDS, type CameraPopupSound } from "./camera-popup.js";

export const IMAGE_POPUP_CONTENT_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
export type ImagePopupContentType = (typeof IMAGE_POPUP_CONTENT_TYPES)[number];

/** Decoded image size limit. The base64 request body is about one third larger. */
export const IMAGE_POPUP_MAX_BYTES = 4 * 1024 * 1024;

export type ImagePopupCloseReason = "api" | "dismissed" | "expired" | "replaced";

export type ImagePopup = {
  id: string;
  title: string;
  contentType: ImagePopupContentType;
  sound: CameraPopupSound | null;
  shownAt: string;
  expiresAt: string | null;
};

export type ValidatedImagePopup = {
  title: string;
  contentType: ImagePopupContentType;
  data: Buffer;
  expiresAt?: string;
  sound?: CameraPopupSound;
};

type ActiveImagePopup = ImagePopup & { data: Buffer };

const ALLOWED_KEYS = ["title", "image", "contentType", "expiresAt", "sound"] as const;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Emits "show" with an ImagePopup and "closed" with { id, reason, closedAt }. */
export const imagePopupRealtime = new EventEmitter();

let active: ActiveImagePopup | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | null = null;

export function validateImagePopupInput(body: unknown, now = Date.now()): ValidatedImagePopup {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiNotificationValidationError("The request body must be a JSON object.");
  }
  const value = body as Record<string, unknown>;
  const unknown = Object.keys(value).filter((key) => !(ALLOWED_KEYS as readonly string[]).includes(key));
  if (unknown.length) throw new ApiNotificationValidationError("Unknown field(s): " + unknown.join(", ") + ".");

  const title = validateText(value.title, "title", 120);
  if (!(IMAGE_POPUP_CONTENT_TYPES as readonly unknown[]).includes(value.contentType)) {
    throw new ApiNotificationValidationError("contentType must be one of: " + IMAGE_POPUP_CONTENT_TYPES.join(", ") + ".");
  }
  const contentType = value.contentType as ImagePopupContentType;
  const data = decodeImage(value.image, contentType);

  const expiresAt = parseExpiry(value.expiresAt, now);
  if (expiresAt && Date.parse(expiresAt) - now > CAMERA_POPUP_MAX_DURATION_MS) {
    throw new ApiNotificationValidationError("expiresAt must be within 24 hours.");
  }
  if (value.sound !== undefined && !(CAMERA_POPUP_SOUNDS as readonly unknown[]).includes(value.sound)) {
    throw new ApiNotificationValidationError("sound must be one of: " + CAMERA_POPUP_SOUNDS.join(", ") + ".");
  }
  return {
    title,
    contentType,
    data,
    ...(expiresAt ? { expiresAt } : {}),
    ...(value.sound !== undefined ? { sound: value.sound as CameraPopupSound } : {}),
  };
}

/** Decodes base64 image data and checks that the bytes really are the declared image type. */
function decodeImage(encoded: unknown, contentType: ImagePopupContentType): Buffer {
  if (typeof encoded !== "string" || !encoded || encoded.length % 4 !== 0 || !BASE64_PATTERN.test(encoded)) {
    throw new ApiNotificationValidationError("image must be the image as a base64 string without a data: prefix.");
  }
  const data = Buffer.from(encoded, "base64");
  if (data.length > IMAGE_POPUP_MAX_BYTES) {
    throw new ApiNotificationValidationError("image must be at most 4 MB.");
  }
  if (!matchesSignature(data, contentType)) {
    throw new ApiNotificationValidationError("image does not match contentType " + contentType + ".");
  }
  return data;
}

function matchesSignature(data: Buffer, contentType: ImagePopupContentType): boolean {
  switch (contentType) {
    case "image/jpeg":
      return data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
    case "image/png":
      return data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
    case "image/gif":
      return data.toString("latin1", 0, 4) === "GIF8";
    case "image/webp":
      return data.length >= 12 && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP";
  }
}

export function getActiveImagePopup(now = Date.now()): ImagePopup | null {
  if (active && active.expiresAt && Date.parse(active.expiresAt) <= now) {
    closeImagePopup("expired");
  }
  return active ? toPublic(active) : null;
}

/** The image of the active popup, only when `id` is that popup. */
export function getActiveImagePopupImage(id: string, now = Date.now()): { contentType: ImagePopupContentType; data: Buffer } | null {
  getActiveImagePopup(now);
  if (!active || active.id !== id) return null;
  return { contentType: active.contentType, data: active.data };
}

export function showImagePopup(input: ValidatedImagePopup): ImagePopup {
  clearExpiryTimer();
  const popup: ActiveImagePopup = {
    id: randomUUID(),
    title: input.title,
    contentType: input.contentType,
    sound: input.sound ?? null,
    shownAt: new Date().toISOString(),
    expiresAt: input.expiresAt ?? null,
    data: input.data,
  };
  active = popup;
  if (popup.expiresAt) {
    const delay = Math.max(0, Date.parse(popup.expiresAt) - Date.now());
    expiryTimer = setTimeout(() => closeImagePopup("expired", popup.id), delay);
    expiryTimer.unref();
  }
  const published = toPublic(popup);
  imagePopupRealtime.emit("show", published);
  return published;
}

/** Closes the active popup, or the popup with `id` when given. Returns false when nothing matched. */
export function closeImagePopup(reason: ImagePopupCloseReason, id?: string): boolean {
  if (!active || (id !== undefined && id !== active.id)) return false;
  const closedId = active.id;
  clearExpiryTimer();
  active = null;
  imagePopupRealtime.emit("closed", { id: closedId, reason, closedAt: new Date().toISOString() });
  return true;
}

function clearExpiryTimer(): void {
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
}

function toPublic(popup: ActiveImagePopup): ImagePopup {
  const { data: _data, ...publicPopup } = popup;
  return publicPopup;
}
