import { useEffect, useRef, useState, useCallback } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { useAuth } from "../context/AuthContext";
import { checkInQrApi } from "../services/qrService";
import { speak } from "../services/speak";
import "./Scanner.css";
import letsRunLogo from "../assets/lets-run-white.png";

const SCANNER_ELEMENT_ID = "qr-reader-region";

// How long the GREEN success frame + message stays on screen before the
// camera automatically resumes scanning (RED) again, ready for the next QR.
const RESET_DELAY_MS = 2200;
// One shared AudioContext. Android WebView starts a brand-new context as
// "suspended" when it is created without a tap (a scan result is not a tap), so
// the old "new AudioContext() every time" beep was silent in the APK. We keep a
// single context and resume it on the first touch and before every beep.
let sharedAudioCtx = null;
const getAudioCtx = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioContextClass();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
};

if (typeof window !== "undefined") {
  const unlockAudio = () => {
    const ctx = getAudioCtx();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  };
  ["pointerdown", "touchstart", "click", "keydown"].forEach((evt) =>
    window.addEventListener(evt, unlockAudio, { passive: true })
  );
}

const playBeep = (frequency) => {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const start = () => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.5, ctx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    };
    if (ctx.state === "suspended") ctx.resume().then(start).catch(() => {});
    else start();
  } catch {
    // Non-critical, ignore.
  }
};

// Animated icons: the tick / cross / "!" draw themselves on screen so staff
// can tell the result at a glance, even from a distance.
const StatusIcon = ({ type }) => (
  <svg
    className={`statusIcon statusIcon--${type}`}
    viewBox="0 0 52 52"
    fill="none"
    stroke="currentColor"
    strokeWidth="5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {type === "tick" && <path pathLength="1" d="M13 27 L22 36 L40 16" />}
    {type === "cross" && (
      <>
        <path pathLength="1" d="M15 15 L37 37" />
        <path pathLength="1" d="M37 15 L15 37" />
      </>
    )}
    {type === "warn" && (
      <>
        <path pathLength="1" d="M26 12 L26 29" />
        <path d="M26 39 L26 39.5" />
      </>
    )}
  </svg>
);

const Scanner = () => {
  const { logout } = useAuth();

  // "scanning" (red) -> "checking" (blue) -> "success" (green) / "warning"
  // (amber) / "error" (red) -> back to "scanning". Green only after the
  // server has allowed the entry.
  const [status, setStatus] = useState("scanning");
  const [message, setMessage] = useState("Point the camera at a QR code");
  // Popup for a ticket that was NOT allowed in (cancelled / already used /
  // invalid / no connection). Scanning stays paused until staff press OK.
  const [popup, setPopup] = useState(null);

  const scannerRef = useRef(null);
  const isMountedRef = useRef(true);
  const hasScannedRef = useRef(false);
  const resetTimeoutRef = useRef(null);
  const startingRef = useRef(false);
  const [cameraError, setCameraError] = useState(false);

  const resumeScanning = useCallback(() => {
    hasScannedRef.current = false;
    if (!isMountedRef.current) return;
    clearTimeout(resetTimeoutRef.current);
    setStatus("scanning");
    setMessage("Point the camera at a QR code");
  }, []);

  // Green result after the server allowed the entry. Let's Run = 1 person per
  // QR, so there is nothing to ask - just show the name and go on.
  const showEntryAllowed = useCallback((data) => {
    const name = data.attendee?.name || data.booking?.name;

    playBeep(880);
    setStatus("success");
    setMessage(`Entry allowed${name ? ` - ${name}` : ""}`);
    clearTimeout(resetTimeoutRef.current);
    resetTimeoutRef.current = setTimeout(resumeScanning, RESET_DELAY_MS);
  }, [resumeScanning]);

  // Red / amber result for a ticket that was NOT allowed in. Plays the beep AND
  // says it out loud:  already used -> "Already entered",  wrong / unknown QR ->
  // "Not recognised",  cancelled / other refusal -> "Entry not allowed".
  const showEntryDenied = useCallback((err) => {
    const serverMsg = err?.response?.data?.message;
    const status = err?.response?.status;
    const hasResponse = Boolean(err?.response);
    const msg = String(serverMsg || "");

    const isAlreadyUsed = /already.*(used|checked|scanned|entered)/i.test(msg);
    const isCancelled = /cancel/i.test(msg);
    const isWrongQr =
      !isAlreadyUsed &&
      !isCancelled &&
      hasResponse &&
      (status === 404 || status === 401 || /not found|invalid|expired/i.test(msg));

    const text =
      serverMsg ||
      (hasResponse
        ? "This ticket could not be checked in."
        : "No connection to the server. Check internet and scan again.");

    setStatus(isAlreadyUsed ? "warning" : "error");
    setMessage(text);
    playBeep(isAlreadyUsed ? 440 : 220);

    if (isAlreadyUsed) speak("Already entered");
    else if (isWrongQr) speak("Not recognised");
    else if (hasResponse) speak("Entry not allowed");
    else speak("No connection");

    setPopup({
      tone: isAlreadyUsed ? "warning" : "error",
      title: isAlreadyUsed
        ? "Already Scanned"
        : isWrongQr
        ? "Wrong QR"
        : isCancelled
        ? "Ticket Cancelled"
        : hasResponse
        ? "Entry Not Allowed"
        : "No Connection",
      text,
    });
    // Do NOT auto-resume: the popup's OK button resumes scanning.
  }, []);

  const handleDecodedText = useCallback(
    async (decodedText) => {
      if (hasScannedRef.current) return;
      hasScannedRef.current = true;

      // 1) QR was READ. It is NOT accepted yet, so the frame is neutral
      // (blue "Checking...") until the server confirms the ticket. Green is
      // shown only after a real "entry allowed" answer, so staff never see
      // green for a ticket that is invalid / already used / cancelled.
      setStatus("checking");
      setMessage("Checking ticket...");

      try {
        const qrToken = decodedText.trim();
        const res = await checkInQrApi(qrToken);
        showEntryAllowed(res?.data || {});
      } catch (err) {
        showEntryDenied(err);
      }
    },
    [showEntryAllowed, showEntryDenied]
  );

  // True only while the live camera video is really running.
  const isCameraAlive = () => {
    const video = document.querySelector(`#${SCANNER_ELEMENT_ID} video`);
    if (!video) return false;
    const track = video.srcObject?.getVideoTracks?.()[0];
    return Boolean(track) && track.readyState === "live" && !video.paused && !video.ended;
  };

  // Starts (or fully restarts) the camera. Safe to call any time.
  const startCamera = useCallback(async () => {
    if (!isMountedRef.current || startingRef.current) return;
    startingRef.current = true;
    try {
      const old = scannerRef.current;
      if (old) {
        try { await old.stop(); } catch { /* not running */ }
        try { old.clear(); } catch { /* ignore */ }
      }
      const html5QrCode = new Html5Qrcode(SCANNER_ELEMENT_ID);
      scannerRef.current = html5QrCode;
      await html5QrCode.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText) => handleDecodedText(decodedText),
        () => {}
      );
      if (isMountedRef.current) setCameraError(false);
    } catch {
      if (isMountedRef.current) setCameraError(true);
    } finally {
      startingRef.current = false;
    }
  }, [handleDecodedText]);

  useEffect(() => {
    isMountedRef.current = true;
    startCamera();

    // Android WebView can silently stop the camera (screen off, app in
    // background, idle for a while). Check regularly and restart it, so
    // staff never need to logout/login to get the camera back.
    const watchdog = setInterval(() => {
      if (document.visibilityState === "visible" && !startingRef.current && !isCameraAlive()) {
        startCamera();
      }
    }, 3000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && !isCameraAlive()) startCamera();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      isMountedRef.current = false;
      clearInterval(watchdog);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      clearTimeout(resetTimeoutRef.current);
      const instance = scannerRef.current;
      if (instance) {
        try {
          instance.stop().then(() => instance.clear()).catch(() => {});
        } catch {
          // ignore - scanner was never running
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closePopup = () => {
    setPopup(null);
    resumeScanning();
  };

  const frameClass =
    status === "success"
      ? "scanFrame scanFrame--green"
      : status === "checking"
      ? "scanFrame scanFrame--blue scanFrame--pulse"
      : status === "warning"
      ? "scanFrame scanFrame--amber scanFrame--pulse"
      : status === "error"
      ? "scanFrame scanFrame--red scanFrame--pulse"
      : "scanFrame scanFrame--red";

  return (
    <div className="scannerScreen">
      <div className="scannerHeader">
        <span className="scannerHeaderBrand">
          <img src={letsRunLogo} alt="Let's Run" className="scannerHeaderLogo" />
          <span className="scannerHeaderTitle">Scan Ticket QR</span>
        </span>
        <button className="scannerLogoutBtn" onClick={logout}>
          Logout
        </button>
      </div>

      <div className="scannerViewport">
        <div id={SCANNER_ELEMENT_ID} className="scannerVideoRegion" />
        <div className={frameClass}>
          <span className="scanFrame__corner scanFrame__corner--tl" />
          <span className="scanFrame__corner scanFrame__corner--tr" />
          <span className="scanFrame__corner scanFrame__corner--bl" />
          <span className="scanFrame__corner scanFrame__corner--br" />
        </div>

        {/* Big green TICK on a correct scan (entry allowed). */}
        {status === "success" && (
          <div className="scanResult scanResult--success" aria-hidden="true">
            <StatusIcon type="tick" />
          </div>
        )}
      </div>

      <div
        className={
          status === "success"
            ? "scannerMessage scannerMessage--green"
            : status === "checking"
            ? "scannerMessage scannerMessage--blue"
            : status === "warning"
            ? "scannerMessage scannerMessage--amber"
            : status === "error"
            ? "scannerMessage scannerMessage--red"
            : "scannerMessage scannerMessage--neutral"
        }
      >
        {message}
      </div>

      {cameraError && (
        <div className="editEntryBar">
          <button type="button" className="editEntryBar__next" onClick={startCamera}>
            Restart camera
          </button>
        </div>
      )}

      {popup && (
        <div className="scanAlreadyOverlay" role="alertdialog" aria-modal="true">
          <div className={`scanAlreadyBox scanAlreadyBox--${popup.tone}`}>
            <div className="scanAlreadyIcon">
              <StatusIcon type={popup.tone === "warning" ? "warn" : "cross"} />
            </div>
            <h3 className="scanAlreadyTitle">{popup.title}</h3>
            <p className="scanAlreadyText">{popup.text}</p>
            <button type="button" className="scanAlreadyOk" onClick={closePopup}>
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Scanner;