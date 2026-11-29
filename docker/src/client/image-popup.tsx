import React from "react";
import { CAMERA_POPUP_SOUND_FILES, formatCountdown, type CameraPopupSound } from "./camera-popup";

/**
 * Image popup shown on the dashboard when the backend publishes an `image-popup` event.
 * The still image is fetched from the backend by popup id. It has a title, a clock,
 * an optional countdown, and no live video.
 *
 * The popup is keyed by event id: a new event remounts it and loads the new image.
 * It reuses the camera popup styles, so both popups look the same.
 */

export type ImagePopupState = {
  id: string;
  title: string;
  contentType: string;
  sound: CameraPopupSound | null;
  shownAt: string;
  expiresAt: string | null;
};

type Props = {
  popup: ImagePopupState | null;
  locale: string;
  t: (key: string) => string;
  /** Hides the popup locally. The caller is responsible for the dashboard state. */
  onClose: () => void;
};

export function ImagePopup({ popup, locale, t, onClose }: Props) {
  if (!popup) return null;
  return <ActiveImagePopup key={popup.id} popup={popup} locale={locale} t={t} onClose={onClose} />;
}

type ActiveProps = Omit<Props, "popup"> & { popup: ImagePopupState };

function ActiveImagePopup({ popup, locale, t, onClose }: ActiveProps) {
  const [now, setNow] = React.useState(() => Date.now());
  const [loadFailed, setLoadFailed] = React.useState(false);

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  React.useEffect(() => {
    if (!popup.sound) return;
    const audio = new Audio(CAMERA_POPUP_SOUND_FILES[popup.sound]);
    // Browsers can block autoplay. The popup still works without the sound.
    void audio.play().catch(() => undefined);
    return () => audio.pause();
  }, [popup.sound]);

  const dismiss = React.useCallback(() => {
    void fetch("/api/image-popup/dismiss", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: popup.id }),
    }).catch(() => undefined);
    onClose();
  }, [popup.id, onClose]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dismiss]);

  const remaining = popup.expiresAt ? Math.max(0, Math.ceil((Date.parse(popup.expiresAt) - now) / 1000)) : null;
  React.useEffect(() => {
    // The backend also closes the popup at expiry; this keeps a missed event from leaving it open.
    if (remaining === 0) onClose();
  }, [remaining, onClose]);

  const clock = new Date(now).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="camera-popup-backdrop">
      <section className="camera-popup image-popup" role="dialog" aria-modal="true" aria-label={popup.title}>
        <header className="camera-popup-header">
          <h2>{popup.title}</h2>
          <div className="camera-popup-header-end">
            <time dateTime={new Date(now).toISOString()}>{clock}</time>
            <button type="button" className="camera-popup-close" aria-label={t("cameraPopup.close")} onClick={dismiss}>✕</button>
          </div>
        </header>
        <div className="camera-popup-video image-popup-picture">
          {loadFailed
            ? <p className="camera-popup-status" role="status">{t("imagePopup.loadFailed")}</p>
            : <img src={"/api/image-popup/image?id=" + encodeURIComponent(popup.id)} alt={popup.title} onError={() => setLoadFailed(true)} />}
        </div>
        {remaining !== null && (
          <footer className="camera-popup-footer">
            <span className="camera-popup-countdown">{t("cameraPopup.countdown").replace("{time}", formatCountdown(remaining, t))}</span>
          </footer>
        )}
      </section>
    </div>
  );
}
