import { describe, expect, it } from "vitest";
import {
  LocalizedError,
  MESSAGES,
  localizedErrorMessage,
  resolveServerLanguage,
  translate,
  type MessageKey,
} from "./messages.js";

const placeholdersOf = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("server message catalogue", () => {
  it("has every English key in Dutch and every Dutch key in English", () => {
    expect(Object.keys(MESSAGES.nl).sort()).toEqual(Object.keys(MESSAGES.en).sort());
    for (const key of Object.keys(MESSAGES.en)) {
      expect(MESSAGES.nl[key as MessageKey], key).toBeTruthy();
    }
  });

  it("uses the same placeholders in the Dutch and English text of each key", () => {
    for (const key of Object.keys(MESSAGES.en) as MessageKey[]) {
      expect(placeholdersOf(MESSAGES.nl[key]), key).toEqual(placeholdersOf(MESSAGES.en[key]));
    }
  });

  it("returns the Dutch text for nl and the English text for en", () => {
    expect(translate("homey.notConnected", undefined, "nl")).toBe("Homey is niet verbonden.");
    expect(translate("homey.notConnected", undefined, "en")).toBe("Homey is not connected.");
  });

  it("fills placeholders in both languages", () => {
    expect(translate("schedule.invalidTime", { value: "7:00" }, "nl")).toBe("Ongeldige schematijd: 7:00");
    expect(translate("schedule.invalidTime", { value: "7:00" }, "en")).toBe("Invalid schedule time: 7:00");
  });
});

describe("language resolution", () => {
  it("follows the Homey language when the dashboard setting is automatic", () => {
    expect(resolveServerLanguage("automatic", "nl-NL")).toBe("nl");
    expect(resolveServerLanguage("automatic", "NL-nl")).toBe("nl");
    expect(resolveServerLanguage("automatic", "fr-FR")).toBe("en");
    expect(resolveServerLanguage("automatic", null)).toBe("en");
  });

  it("uses an explicit dashboard language regardless of the Homey language", () => {
    expect(resolveServerLanguage("nl", null)).toBe("nl");
    expect(resolveServerLanguage("nl", "en-GB")).toBe("nl");
    expect(resolveServerLanguage("en", "nl-NL")).toBe("en");
  });
});

describe("error messages", () => {
  it("keeps an English message on LocalizedError for logs and translates it for the user", () => {
    const error = new LocalizedError("bearerToken.nameLength");
    expect(error.message).toBe("The token name must contain 1 to 60 characters.");
    expect(error.key).toBe("bearerToken.nameLength");
    expect(localizedErrorMessage(error, "bearerToken.createFailed", "nl")).toBe("Tokennaam moet 1 tot 60 tekens bevatten.");
    expect(localizedErrorMessage(error, "bearerToken.createFailed", "en")).toBe("The token name must contain 1 to 60 characters.");
  });

  it("replaces unknown library errors with the fallback so raw text never reaches the user", () => {
    expect(localizedErrorMessage(new Error("socket hang up"), "homey.connectFailed", "nl")).toBe(
      "Homey-verbinding mislukt. Controleer adres, API-token en netwerktoegang.",
    );
    expect(localizedErrorMessage("boom", "homey.connectFailed", "en")).toBe(
      "The Homey connection failed. Check the address, API token and network access.",
    );
  });
});
