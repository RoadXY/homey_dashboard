import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeImagePopup,
  getActiveImagePopup,
  getActiveImagePopupImage,
  IMAGE_POPUP_MAX_BYTES,
  imagePopupRealtime,
  showImagePopup,
  validateImagePopupInput,
} from "./image-popup.js";

// A valid 1x1 PNG.
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const NOW = Date.parse("2026-11-27T15:00:00.000Z");

function validInput(overrides: Record<string, unknown> = {}) {
  return { title: "Pakket bezorgd", contentType: "image/png", image: PNG_BASE64, ...overrides };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  closeImagePopup("api");
  imagePopupRealtime.removeAllListeners();
  vi.useRealTimers();
});

describe("validateImagePopupInput", () => {
  it("accepts a title, a content type and base64 image data, and decodes the image", () => {
    const result = validateImagePopupInput(validInput(), NOW);
    expect(result).toMatchObject({ title: "Pakket bezorgd", contentType: "image/png" });
    expect(result.data.equals(Buffer.from(PNG_BASE64, "base64"))).toBe(true);
    expect(result).not.toHaveProperty("expiresAt");
    expect(result).not.toHaveProperty("sound");
  });

  it("keeps the optional expiresAt and sound fields", () => {
    // 16:00:30+01:00 is 15:00:30Z, which is 30 seconds after the test clock.
    expect(validateImagePopupInput(validInput({ sound: "chime", expiresAt: "2026-11-27T16:00:30+01:00" }), NOW))
      .toMatchObject({ sound: "chime", expiresAt: "2026-11-27T15:00:30.000Z" });
  });

  it("trims the title and rejects empty or overly long titles", () => {
    expect(validateImagePopupInput(validInput({ title: "  Post  " }), NOW).title).toBe("Post");
    expect(() => validateImagePopupInput(validInput({ title: "   " }), NOW)).toThrow("title must contain 1 to 120 characters");
    expect(() => validateImagePopupInput(validInput({ title: "x".repeat(121) }), NOW)).toThrow("1 to 120");
  });

  it("rejects unknown fields and unsupported content types", () => {
    expect(() => validateImagePopupInput(validInput({ url: "https://example.com/a.png" }), NOW)).toThrow("Unknown field(s): url");
    expect(() => validateImagePopupInput(validInput({ contentType: "image/svg+xml" }), NOW)).toThrow("contentType must be one of");
    expect(() => validateImagePopupInput(null, NOW)).toThrow("JSON object");
  });

  it("requires plain base64 without a data: prefix", () => {
    expect(() => validateImagePopupInput(validInput({ image: "data:image/png;base64," + PNG_BASE64 }), NOW))
      .toThrow("base64 string without a data: prefix");
    expect(() => validateImagePopupInput(validInput({ image: "not base64!" }), NOW)).toThrow("base64 string");
    expect(() => validateImagePopupInput(validInput({ image: 42 }), NOW)).toThrow("base64 string");
  });

  it("checks that the bytes match the declared content type", () => {
    expect(() => validateImagePopupInput(validInput({ contentType: "image/jpeg" }), NOW))
      .toThrow("does not match contentType image/jpeg");
  });

  it("rejects images larger than 4 MB", () => {
    const tooLarge = Buffer.alloc(IMAGE_POPUP_MAX_BYTES + 1);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(tooLarge);
    expect(() => validateImagePopupInput(validInput({ image: tooLarge.toString("base64") }), NOW)).toThrow("at most 4 MB");
  });

  it("only accepts built-in sounds and the same expiresAt rules as the camera popup", () => {
    expect(() => validateImagePopupInput(validInput({ sound: "siren" }), NOW)).toThrow("sound must be one of");
    expect(() => validateImagePopupInput(validInput({ expiresAt: "2026-11-27T15:00:30" }), NOW)).toThrow("timezone");
    expect(() => validateImagePopupInput(validInput({ expiresAt: "2026-11-27T14:00:00Z" }), NOW)).toThrow("in the future");
    expect(() => validateImagePopupInput(validInput({ expiresAt: "2026-11-29T15:00:00Z" }), NOW)).toThrow("within 24 hours");
  });
});

describe("image popup state", () => {
  it("shows one popup, publishes it without the image bytes and serves the image by id", () => {
    const shown: unknown[] = [];
    imagePopupRealtime.on("show", (payload) => shown.push(payload));

    const popup = showImagePopup(validateImagePopupInput(validInput(), NOW));

    expect(popup).toMatchObject({ title: "Pakket bezorgd", contentType: "image/png", sound: null, expiresAt: null });
    expect(popup).not.toHaveProperty("data");
    expect(shown).toEqual([popup]);
    expect(getActiveImagePopup()).toEqual(popup);
    expect(getActiveImagePopupImage(popup.id)?.contentType).toBe("image/png");
    expect(getActiveImagePopupImage(popup.id)?.data.length).toBeGreaterThan(0);
    expect(getActiveImagePopupImage("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("replaces the popup that was active before", () => {
    const first = showImagePopup(validateImagePopupInput(validInput(), NOW));
    const second = showImagePopup(validateImagePopupInput(validInput({ title: "Tweede" }), NOW));

    expect(getActiveImagePopup()?.id).toBe(second.id);
    expect(getActiveImagePopupImage(first.id)).toBeNull();
  });

  it("emits closed with the reason and clears the image", () => {
    const closed: unknown[] = [];
    imagePopupRealtime.on("closed", (payload) => closed.push(payload));
    const popup = showImagePopup(validateImagePopupInput(validInput(), NOW));

    expect(closeImagePopup("dismissed", "00000000-0000-4000-8000-000000000000")).toBe(false);
    expect(closeImagePopup("dismissed", popup.id)).toBe(true);
    expect(closed).toEqual([{ id: popup.id, reason: "dismissed", closedAt: new Date(NOW).toISOString() }]);
    expect(getActiveImagePopup()).toBeNull();
    expect(getActiveImagePopupImage(popup.id)).toBeNull();
  });

  it("closes the popup with reason expired when expiresAt passes", () => {
    const closed: unknown[] = [];
    imagePopupRealtime.on("closed", (payload) => closed.push(payload));
    const popup = showImagePopup(validateImagePopupInput(validInput({ expiresAt: "2026-11-27T16:00:30+01:00" }), NOW));

    vi.advanceTimersByTime(31_000);

    expect(getActiveImagePopup()).toBeNull();
    expect(closed).toMatchObject([{ id: popup.id, reason: "expired" }]);
  });
});
