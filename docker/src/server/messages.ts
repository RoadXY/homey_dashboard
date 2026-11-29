/**
 * User-facing server messages in Dutch and English.
 *
 * The dashboard shows server error texts directly, so the server picks the
 * language itself: the dashboard `language` setting, or the Homey language when
 * the setting is "automatic". Log lines stay English (developer-facing).
 *
 * This module imports nothing from the rest of the server. Settings and Homey
 * modules push their latest values in through the `remember*` functions, which
 * keeps `currentLanguage()` synchronous and avoids circular imports.
 */

export type ServerLanguage = "nl" | "en";

const EN = {
  "settings.pinNotConfigured": "The settings PIN is not configured yet (SETTINGS_PIN).",
  "settings.pinIncorrect": "Incorrect PIN.",
  "settings.sessionExpired": "The settings session has expired.",
  "settings.invalidSettings": "Invalid settings.",
  "settings.invalidLanguage": "Invalid dashboard language.",
  "settings.invalidDateFormat": "Invalid date format.",
  "settings.invalidTimeFormat": "Invalid time format.",
  "settings.invalidFirstDayOfWeek": "Invalid first day of the week.",
  "settings.invalidNotificationTimeout": "Invalid notification timeout.",
  "settings.invalidInstallationName": "Invalid dashboard name. Use letters, numbers, spaces or hyphens and keep the name short enough for network discovery.",
  "settings.saveGeneralFailed": "Could not save the settings.",
  "settings.saveHomeyConnectionFailed": "Could not save the Homey configuration.",
  "settings.saveQuickActionsFailed": "Could not save the Quick Actions.",
  "settings.saveNotificationsFailed": "Could not save the notifications.",
  "settings.saveMeasurementTilesFailed": "Could not save the measurement tiles.",
  "settings.saveWeatherFailed": "Could not save the weather settings.",
  "settings.loadNotificationsFailed": "Notifications could not be loaded.",
  "settings.loadNotificationSourcesFailed": "Notification sources could not be loaded.",
  "settings.loadMeasurementSourcesFailed": "Measurement sources could not be loaded.",
  "settings.loadWeatherSourcesFailed": "Weather sources could not be loaded.",
  "locales.registryUnavailable": "The language registry is unavailable.",
  "locales.invalidFilename": "Invalid translation file name.",
  "locales.notFound": "Translation file not found.",
  "homey.notConnected": "Homey is not connected.",
  "homey.notConnectedCheckSettings": "Homey is not connected. Check the address, API key and network access.",
  "homey.connectFailed": "The Homey connection failed. Check the address, API token and network access.",
  "homey.deviceNotFound": "Device not found.",
  "homey.unknownDevice": "Unknown device",
  "homey.unnamedFlow": "Unnamed Flow",
  "homey.unnamedAdvancedFlow": "Unnamed Advanced Flow",
  "homey.defaultZoneName": "Room",
  "homey.defaultVariableName": "Logic variable",
  "homey.readingsFailed": "Measurement values could not be read from Homey.",
  "homey.logicReadFailed": "The Homey Logic variables could not be read.",
  "homey.logicReadHint": "Check that the Homey API key has the homey.logic.readonly permission.",
  "homey.inventoryFailed": "The Homey inventory could not be retrieved.",
  "quickAction.overviewFailed": "The Homey overview could not be loaded.",
  "quickAction.statusFailed": "The Quick Action statuses could not be retrieved.",
  "quickAction.notFound": "Quick Action not found.",
  "quickAction.notConfigured": "This Quick Action is not configured yet.",
  "quickAction.executeFailed": "The Homey action could not be run.",
  "quickAction.flowConfigMissing": "The Flow configuration is missing.",
  "quickAction.flowUnavailable": "The selected Flow does not exist or is disabled.",
  "quickAction.advancedFlowUnavailable": "The selected Advanced Flow does not exist or is disabled.",
  "quickAction.deviceConfigMissing": "The device configuration is missing.",
  "quickAction.deviceMissing": "The selected device no longer exists.",
  "quickAction.deviceUnavailable": "The selected device is not available.",
  "quickAction.capabilityUnsupported": "The selected capability is no longer supported.",
  "quickAction.capabilityNotSettable": "This capability cannot be changed.",
  "quickAction.toggleStateUnknown": "The current on/off state of Homey is unknown; Toggle was not run.",
  "quickAction.booleanValueRequired": "This action expects an on/off value.",
  "quickAction.numberInvalid": "Invalid numeric value.",
  "quickAction.belowMinimum": "The value is below the allowed minimum.",
  "quickAction.aboveMaximum": "The value is above the allowed maximum.",
  "quickAction.enumInvalid": "Invalid choice for this capability.",
  "quickAction.textRequired": "This action expects text.",
  "quickAction.typeUnsupported": "This type of device control is not supported.",
  "quickAction.booleanInvalid": "The on/off command does not contain a valid boolean value.",
  "quickAction.invalidAction": "Invalid Quick Action.",
  "quickAction.unknownAction": "Unknown Quick Action.",
  "quickAction.nameTooLong": "The name must be at most 40 characters.",
  "quickAction.invalidIcon": "Invalid icon.",
  "quickAction.invalidActionType": "Invalid action type.",
  "quickAction.invalidFlowType": "Invalid Flow type.",
  "quickAction.invalidHomeySelection": "Invalid Homey selection.",
  "quickAction.invalidActionValue": "Invalid action value.",
  "quickAction.wrongCount": "Exactly eight Quick Actions must be saved.",
  "quickAction.duplicates": "Each of the eight Quick Actions must appear exactly once.",
  "quickAction.devicesUnavailable": "The Homey devices could not be retrieved.",
  "quickAction.flowsUnavailable": "The Homey Flows could not be retrieved.",
  "quickAction.advancedFlowsUnavailable": "The Advanced Flows could not be retrieved.",
  "measurementTiles.invalidSource": "Invalid measurement source.",
  "measurementTiles.invalidSettings": "Invalid measurement tile settings.",
  "measurementTiles.invalidCount": "The number of measurement tiles must be 2, 4 or 6.",
  "measurementTiles.wrongTileCount": "Exactly six measurement tiles must be saved.",
  "measurementTiles.invalidTile": "Invalid measurement tile.",
  "measurementTiles.fixedIdsOrOrder": "The fixed tile IDs or their order are invalid.",
  "measurementTiles.nameLength": "Each tile name must contain 1 to 32 characters.",
  "measurementTiles.valuesFailed": "The measurement tiles could not be updated.",
  "weather.unsupportedCondition": "Unsupported weather condition.",
  "weather.loadFailed": "The weather condition could not be loaded.",
  "weather.valuesFailed": "The weather values could not be loaded.",
  "notifications.loadFailed": "The dashboard notifications could not be loaded.",
  "notifications.defaultConfigInvalid": "Invalid default notification configuration: {filename}",
  "notifications.deletedListInvalid": "The list of deleted default notifications is invalid.",
  "notifications.savedConfigInvalid": "The saved notification configuration is invalid.",
  "notifications.duplicateId": "A duplicate dashboard notification ID was found.",
  "notifications.invalidFields": "The notification configuration contains invalid or missing fields.",
  "schedule.invalidTime": "Invalid schedule time: {value}",
  "schedule.noWeekday": "A schedule must contain at least one valid weekday.",
  "schedule.equalTimes": "The start and end time of a schedule must not be the same.",
  "schedule.noTransition": "No next transition was found for the schedule.",
  "bearerToken.nameRequired": "Enter a token name.",
  "bearerToken.nameLength": "The token name must contain 1 to 60 characters.",
  "bearerToken.createFailed": "The token could not be created.",
  "bearerToken.notFound": "Token not found.",
  "homeyConnection.invalidConfig": "Invalid Homey configuration.",
  "homeyConnection.invalidAddress": "Invalid Homey IP address.",
  "homeyConnection.invalidToken": "Invalid API token.",
  "homeyConnection.invalidHost": "Enter a valid IP address or host name.",
  "camera.invalidSdpOffer": "Invalid SDP offer.",
  "camera.invalidStreamId": "Invalid streamId.",
  "camera.invalidDeviceId": "Invalid device ID.",
  "camera.notACamera": "This device is not a camera.",
  "camera.invalidVideoId": "Invalid video ID.",
  "camera.videoNotFound": "Video not found.",
  "camera.unexpectedAnswer": "Homey returned an unexpected WebRTC answer.",
  "camera.codecNotSupported": "The camera stream uses a codec that this browser cannot play. Use a camera with H.264 video.",
  "camera.noSnapshot": "This device has no camera snapshot.",
  "camera.homeyNotConfigured": "Homey is not configured.",
  "camera.snapshotRequestFailed": "The snapshot request to Homey failed.",
  "camera.snapshotHttpError": "Homey returned HTTP {status} for the snapshot.",
  "camera.notAnImage": "Homey did not return an image.",
  "camera.listFailed": "The Homey cameras could not be retrieved.",
  "camera.snapshotFailed": "The snapshot could not be retrieved.",
  "camera.webRtcFailed": "The WebRTC session could not be created.",
  "camera.keepAliveFailed": "The WebRTC keep-alive failed.",
  "camera.popupFailed": "The camera popup could not be shown.",
  "camera.noActivePopup": "There is no active camera popup.",
  "imagePopup.notFound": "There is no active image popup with this ID.",
  "popup.idRequired": "An ID is required.",
  "system.versionUnknown": "unknown",
} as const;

export type MessageKey = keyof typeof EN;

const NL: Record<MessageKey, string> = {
  "settings.pinNotConfigured": "De instellingen-PIN is nog niet geconfigureerd (SETTINGS_PIN).",
  "settings.pinIncorrect": "Onjuiste PIN.",
  "settings.sessionExpired": "Instellingen-sessie verlopen.",
  "settings.invalidSettings": "Ongeldige instellingen.",
  "settings.invalidLanguage": "Ongeldige dashboardtaal.",
  "settings.invalidDateFormat": "Ongeldige datumnotatie.",
  "settings.invalidTimeFormat": "Ongeldige tijdnotatie.",
  "settings.invalidFirstDayOfWeek": "Ongeldige eerste weekdag.",
  "settings.invalidNotificationTimeout": "Ongeldige timeout voor meldingen.",
  "settings.invalidInstallationName": "Ongeldige dashboardnaam. Gebruik letters, cijfers, spaties of koppeltekens en houd de naam kort genoeg voor netwerkdetectie.",
  "settings.saveGeneralFailed": "Instellingen opslaan mislukt.",
  "settings.saveHomeyConnectionFailed": "Homey-configuratie opslaan mislukt.",
  "settings.saveQuickActionsFailed": "Quick Actions opslaan mislukt.",
  "settings.saveNotificationsFailed": "Meldingen opslaan mislukt.",
  "settings.saveMeasurementTilesFailed": "Meetwaardetegels opslaan mislukt.",
  "settings.saveWeatherFailed": "Weerinstellingen opslaan mislukt.",
  "settings.loadNotificationsFailed": "Meldingen konden niet worden geladen.",
  "settings.loadNotificationSourcesFailed": "Meldingsbronnen konden niet worden geladen.",
  "settings.loadMeasurementSourcesFailed": "Meetwaardebronnen konden niet worden geladen.",
  "settings.loadWeatherSourcesFailed": "Weerbronnen konden niet worden geladen.",
  "locales.registryUnavailable": "Het taalregister is niet beschikbaar.",
  "locales.invalidFilename": "Ongeldige bestandsnaam voor vertaling.",
  "locales.notFound": "Vertaalbestand niet gevonden.",
  "homey.notConnected": "Homey is niet verbonden.",
  "homey.notConnectedCheckSettings": "Homey is niet verbonden. Controleer adres, API-key en netwerktoegang.",
  "homey.connectFailed": "Homey-verbinding mislukt. Controleer adres, API-token en netwerktoegang.",
  "homey.deviceNotFound": "Apparaat niet gevonden.",
  "homey.unknownDevice": "Onbekend apparaat",
  "homey.unnamedFlow": "Naamloze Flow",
  "homey.unnamedAdvancedFlow": "Naamloze Advanced Flow",
  "homey.defaultZoneName": "Ruimte",
  "homey.defaultVariableName": "Logic-variabele",
  "homey.readingsFailed": "Uitlezen van meetwaarden bij Homey mislukt.",
  "homey.logicReadFailed": "Uitlezen van de Homey Logic-variabelen mislukt.",
  "homey.logicReadHint": "Controleer of de Homey API-key de machtiging homey.logic.readonly heeft.",
  "homey.inventoryFailed": "Het ophalen van de Homey-inventarisatie is mislukt.",
  "quickAction.overviewFailed": "Het Homey-overzicht kon niet worden geladen.",
  "quickAction.statusFailed": "Quick Action-statussen konden niet worden opgehaald.",
  "quickAction.notFound": "Quick Action niet gevonden.",
  "quickAction.notConfigured": "Deze Quick Action is nog niet ingesteld.",
  "quickAction.executeFailed": "Homey-actie uitvoeren mislukt.",
  "quickAction.flowConfigMissing": "Flow-configuratie ontbreekt.",
  "quickAction.flowUnavailable": "De geselecteerde Flow bestaat niet of is uitgeschakeld.",
  "quickAction.advancedFlowUnavailable": "De geselecteerde Advanced Flow bestaat niet of is uitgeschakeld.",
  "quickAction.deviceConfigMissing": "Apparaatconfiguratie ontbreekt.",
  "quickAction.deviceMissing": "Het geselecteerde apparaat bestaat niet meer.",
  "quickAction.deviceUnavailable": "Het geselecteerde apparaat is niet beschikbaar.",
  "quickAction.capabilityUnsupported": "De geselecteerde capability wordt niet meer ondersteund.",
  "quickAction.capabilityNotSettable": "Deze capability is niet wijzigbaar.",
  "quickAction.toggleStateUnknown": "De actuele aan/uit-status van Homey is onbekend; Toggle is niet uitgevoerd.",
  "quickAction.booleanValueRequired": "Deze actie verwacht een aan/uit-waarde.",
  "quickAction.numberInvalid": "Ongeldige numerieke waarde.",
  "quickAction.belowMinimum": "Waarde ligt onder het toegestane minimum.",
  "quickAction.aboveMaximum": "Waarde ligt boven het toegestane maximum.",
  "quickAction.enumInvalid": "Ongeldige keuze voor deze capability.",
  "quickAction.textRequired": "Deze actie verwacht tekst.",
  "quickAction.typeUnsupported": "Dit type apparaatbediening wordt niet ondersteund.",
  "quickAction.booleanInvalid": "De aan/uit-opdracht bevat geen geldige boolean-waarde.",
  "quickAction.invalidAction": "Ongeldige quick action.",
  "quickAction.unknownAction": "Onbekende quick action.",
  "quickAction.nameTooLong": "Naam moet maximaal 40 tekens bevatten.",
  "quickAction.invalidIcon": "Ongeldig pictogram.",
  "quickAction.invalidActionType": "Ongeldig actietype.",
  "quickAction.invalidFlowType": "Ongeldig Flow-type.",
  "quickAction.invalidHomeySelection": "Ongeldige Homey-selectie.",
  "quickAction.invalidActionValue": "Ongeldige actiewaarde.",
  "quickAction.wrongCount": "Er moeten precies acht Quick Actions worden opgeslagen.",
  "quickAction.duplicates": "De acht Quick Actions moeten elk precies één keer voorkomen.",
  "quickAction.devicesUnavailable": "De Homey-apparaten konden niet worden opgehaald.",
  "quickAction.flowsUnavailable": "De Homey-Flows konden niet worden opgehaald.",
  "quickAction.advancedFlowsUnavailable": "De Advanced Flows konden niet worden opgehaald.",
  "measurementTiles.invalidSource": "Ongeldige meetwaardebron.",
  "measurementTiles.invalidSettings": "Ongeldige meetwaardetegelinstellingen.",
  "measurementTiles.invalidCount": "Het aantal meetwaardetegels moet 2, 4 of 6 zijn.",
  "measurementTiles.wrongTileCount": "Er moeten precies zes meetwaardetegels worden opgeslagen.",
  "measurementTiles.invalidTile": "Ongeldige meetwaardetegel.",
  "measurementTiles.fixedIdsOrOrder": "De vaste tegel-ID's of hun volgorde zijn ongeldig.",
  "measurementTiles.nameLength": "Elke tegelnaam moet 1 tot 32 tekens bevatten.",
  "measurementTiles.valuesFailed": "Meetwaardetegels konden niet worden bijgewerkt.",
  "weather.unsupportedCondition": "Niet-ondersteunde weersomstandigheid.",
  "weather.loadFailed": "De weersomstandigheid kon niet worden geladen.",
  "weather.valuesFailed": "Weerwaarden konden niet worden geladen.",
  "notifications.loadFailed": "Dashboardmeldingen konden niet worden ingelezen.",
  "notifications.defaultConfigInvalid": "Ongeldige meldingsconfiguratie: {filename}",
  "notifications.deletedListInvalid": "De lijst met verwijderde standaardmeldingen is ongeldig.",
  "notifications.savedConfigInvalid": "Opgeslagen meldingsconfiguratie is ongeldig.",
  "notifications.duplicateId": "Dubbele dashboardmelding-ID gevonden.",
  "notifications.invalidFields": "De meldingsconfiguratie bevat ongeldige of ontbrekende velden.",
  "schedule.invalidTime": "Ongeldige schematijd: {value}",
  "schedule.noWeekday": "Een tijdschema moet minimaal één geldige weekdag bevatten.",
  "schedule.equalTimes": "Begin- en eindtijd van een tijdschema mogen niet gelijk zijn.",
  "schedule.noTransition": "Geen volgende overgang gevonden voor het tijdschema.",
  "bearerToken.nameRequired": "Geef een tokennaam op.",
  "bearerToken.nameLength": "Tokennaam moet 1 tot 60 tekens bevatten.",
  "bearerToken.createFailed": "Token aanmaken mislukt.",
  "bearerToken.notFound": "Token niet gevonden.",
  "homeyConnection.invalidConfig": "Ongeldige Homey-configuratie.",
  "homeyConnection.invalidAddress": "Ongeldig Homey-IP-adres.",
  "homeyConnection.invalidToken": "Ongeldig API-token.",
  "homeyConnection.invalidHost": "Vul een geldig IP-adres of hostnaam in.",
  "camera.invalidSdpOffer": "Ongeldige SDP-offer.",
  "camera.invalidStreamId": "Ongeldige streamId.",
  "camera.invalidDeviceId": "Ongeldige apparaat-ID.",
  "camera.notACamera": "Dit apparaat is geen camera.",
  "camera.invalidVideoId": "Ongeldige video-ID.",
  "camera.videoNotFound": "Video niet gevonden.",
  "camera.unexpectedAnswer": "Homey gaf een onverwacht WebRTC-antwoord terug.",
  "camera.codecNotSupported": "De camerastream gebruikt een codec die deze browser niet kan afspelen. Gebruik een camera met H.264-video.",
  "camera.noSnapshot": "Dit apparaat heeft geen cameravoorbeeld.",
  "camera.homeyNotConfigured": "Homey is niet geconfigureerd.",
  "camera.snapshotRequestFailed": "Het opvragen van het cameravoorbeeld bij Homey is mislukt.",
  "camera.snapshotHttpError": "Homey gaf HTTP {status} terug voor het cameravoorbeeld.",
  "camera.notAnImage": "Homey gaf geen afbeelding terug.",
  "camera.listFailed": "De Homey-camera's konden niet worden opgehaald.",
  "camera.snapshotFailed": "Cameravoorbeeld kon niet worden opgehaald.",
  "camera.webRtcFailed": "De WebRTC-sessie kon niet worden aangemaakt.",
  "camera.keepAliveFailed": "WebRTC keep-alive is mislukt.",
  "camera.popupFailed": "De cameramelding kon niet worden getoond.",
  "camera.noActivePopup": "Er is geen actieve cameramelding.",
  "imagePopup.notFound": "Er is geen actieve afbeeldingsmelding met dit ID.",
  "popup.idRequired": "Een ID is verplicht.",
  "system.versionUnknown": "onbekend",
};

export const MESSAGES = { en: EN, nl: NL } as const;

/** Fills {name} placeholders; unknown placeholders are left as they are. */
export class LocalizedError extends Error {
  readonly key: MessageKey;
  readonly params?: Record<string, string | number>;

  constructor(key: MessageKey, params?: Record<string, string | number>) {
    super(translate(key, params, "en"));
    this.name = "LocalizedError";
    this.key = key;
    this.params = params;
  }
}

export function translate(key: MessageKey, params?: Record<string, string | number>, language: ServerLanguage = currentLanguage()): string {
  return MESSAGES[language][key].replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params && name in params ? String(params[name]) : placeholder,
  );
}

let dashboardLanguageSetting = "automatic";
let homeyLanguageCache: string | null = null;

/** Called by settings.ts whenever the dashboard language setting is read or saved. */
export function rememberDashboardLanguageSetting(language: string): void {
  dashboardLanguageSetting = language;
}

/** Called by homey.ts whenever the Homey language is read successfully. */
export function rememberHomeyLanguage(language: string | null): void {
  if (language) homeyLanguageCache = language;
}

/**
 * Pure resolution rule, exported for tests.
 * "automatic" follows the Homey language (Dutch only when it starts with "nl");
 * an explicit code is Dutch only when it starts with "nl"; everything else is English.
 */
export function resolveServerLanguage(setting: string, homeyLanguage: string | null): ServerLanguage {
  const source = setting === "automatic" ? homeyLanguage ?? "" : setting;
  return source.toLowerCase().startsWith("nl") ? "nl" : "en";
}

export function currentLanguage(): ServerLanguage {
  return resolveServerLanguage(dashboardLanguageSetting, homeyLanguageCache);
}

/**
 * Message for a caught error, shown to the user.
 * LocalizedError keeps its own key; any other error (Homey API, Fastify, Node) is
 * replaced by the fallback so raw library text never reaches the dashboard. The
 * original error is written to the server log instead.
 */
export function localizedErrorMessage(error: unknown, fallbackKey: MessageKey, language?: ServerLanguage): string {
  if (error instanceof LocalizedError) return translate(error.key, error.params, language);
  console.error("Unexpected server error:", error);
  return translate(fallbackKey, undefined, language);
}
