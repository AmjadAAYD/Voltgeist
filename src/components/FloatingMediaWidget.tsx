import {uiText} from "../uiText";
import { useEffect, useRef, useState } from "react";
import { Disc3, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { backend, type LiveMediaSession } from "../bridge";
import { playCue } from "../audio";

interface FloatingMediaWidgetProps {
  open: boolean;
}

function getSourceAccent(sourceApp: string): string {
  const lower = sourceApp.toLowerCase();
  if (lower.includes("spotify")) return "#1ED760";
  if (lower.includes("apple")) return "#FA2D48";
  if (lower.includes("vlc")) return "#FB923C";
  if (lower.includes("tidal")) return "#38BDF8";
  if (
    lower.includes("brave") ||
    lower.includes("chrome") ||
    lower.includes("edge") ||
    lower.includes("firefox") ||
    lower.includes("opera")
  ) {
    return "#FB7185";
  }
  return "#93C5FD";
}

/**
 * PlayStation 5 Control Center compact Media Mini-Bar.
 * Anchored cleanly in the bottom-right footer slot beneath the Controller Dock,
 * aligned horizontally with the bottom-left key guide hints.
 */
export function FloatingMediaWidget({ open }: FloatingMediaWidgetProps) {
  const [session, setSession] = useState<LiveMediaSession | null>(null);
  const [displayPos, setDisplayPos] = useState(0);
  const [thumbFailed, setThumbFailed] = useState(false);
  const timelineAnchorRef = useRef<{
    basePos: number;
    syncedAtMs: number;
    rate: number;
    durationSecs: number;
    playing: boolean;
  }>({
    basePos: 0,
    syncedAtMs: 0,
    rate: 1,
    durationSecs: 0,
    playing: false,
  });

  const syncFromSession = (next: LiveMediaSession) => {
    const rate =
      typeof next.playback_rate === "number" &&
      Number.isFinite(next.playback_rate) &&
      next.playback_rate >= 0.1
        ? next.playback_rate
        : 1.0;
    const clampedPos =
      next.duration_secs > 0
        ? Math.max(0, Math.min(next.duration_secs, next.position_secs))
        : Math.max(0, next.position_secs);
    timelineAnchorRef.current = {
      basePos: clampedPos,
      syncedAtMs: performance.now(),
      rate,
      durationSecs: next.duration_secs,
      playing: Boolean(next.active && next.playing),
    };
    setDisplayPos(clampedPos);
  };

  // Poll Windows SMTC / Linux MPRIS lightly when collapsed (2.5s), faster when expanded/playing (1s)
  useEffect(() => {
    let alive = true;
    const poll = () => {
      if (!alive || (typeof document !== "undefined" && document.hidden)) return;
      void backend
        .getLiveMediaSession()
        .then((next) => {
          if (!alive) return;
          setSession((prev) => {
            if (prev?.thumbnail_data_uri !== next.thumbnail_data_uri) {
              setThumbFailed(false);
            }
            return next;
          });
          syncFromSession(next);
        })
        .catch(() => {});
    };
    poll();
    const cadenceMs = open || session?.playing ? 1200 : 2800;
    const id = window.setInterval(poll, cadenceMs);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [open, session?.playing]);

  useEffect(() => {
    if (!session?.active || !session.playing) return;
    const id = window.setInterval(() => {
      const anchor = timelineAnchorRef.current;
      if (!anchor.playing) return;
      const elapsedSecs = Math.max(0, (performance.now() - anchor.syncedAtMs) / 1000);
      const nextPos = anchor.basePos + elapsedSecs * anchor.rate;
      setDisplayPos(
        anchor.durationSecs > 0 ? Math.min(anchor.durationSecs, nextPos) : nextPos
      );
    }, 450);
    return () => window.clearInterval(id);
  }, [session?.active, session?.playing]);

  const handleControl = (action: "prev" | "play_pause" | "next") => {
    playCue("button");
    if (action === "play_pause" && session?.active) {
      const nextPlaying = !session.playing;
      timelineAnchorRef.current = {
        ...timelineAnchorRef.current,
        basePos: displayPos,
        syncedAtMs: performance.now(),
        playing: nextPlaying,
      };
      setSession((prev) => (prev ? { ...prev, playing: nextPlaying } : prev));
    }
    void backend
      .controlLiveMedia(action)
      .then(() => {
        window.setTimeout(() => {
          void backend
            .getLiveMediaSession()
            .then((next) => {
              setSession(next);
              syncFromSession(next);
            })
            .catch(() => {});
        }, 180);
      })
      .catch(() => {});
  };

  const active = Boolean(session?.active);
  const playing = Boolean(session?.active && session?.playing);
  const accent = getSourceAccent(session?.source_app ?? "");
  const hasDuration = active && (session?.duration_secs ?? 0) > 1;
  const progressPct = hasDuration
    ? Math.max(0, Math.min(100, (displayPos / (session?.duration_secs || 1)) * 100))
    : 0;
  const showThumb = Boolean(active && session?.thumbnail_data_uri && !thumbFailed);

  const trackLine = active
    ? session?.artist
      ? `${session.title || "Playing Media"} · ${session.artist}`
      : session?.title || "Playing Media"
    : "Media Standby · Spotify or Browser";

  return (
    <div
      data-testid="detached-media-widget"
      className="vg-ps5-media-bar"
      style={{
        pointerEvents: "auto",
        position: "relative",
        width: 396,
        maxWidth: "calc(100vw - 48px)",
        height: 48,
        padding: "0 9px 0 8px",
        borderRadius: 999,
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        gap: 10,
      }}
    >
      {/* Subtle bottom hairline progress track when active */}
      {active && progressPct > 0 && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 16,
            right: 16,
            bottom: 0,
            height: 2,
            borderRadius: 999,
            background: "rgba(255, 255, 255, 0.08)",
            pointerEvents: "none",
          }}
        >
          <span
            style={{
              display: "block",
              height: "100%",
              width: `${progressPct}%`,
              borderRadius: 999,
              background: `linear-gradient(90deg, ${accent}, #FFFFFF)`,
              transition: "width 400ms linear",
            }}
          />
        </span>
      )}

      {/* Rounded album art thumbnail or standby disc */}
      <div
        style={{
          width: 32,
          height: 32,
          borderRadius: 8,
          overflow: "hidden",
          flexShrink: 0,
          background: "rgba(255, 255, 255, 0.08)",
          border: "1px solid rgba(255, 255, 255, 0.14)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {showThumb ? (
          <img
            src={session!.thumbnail_data_uri!}
            alt=""
            onError={() => setThumbFailed(true)}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        ) : (
          <Disc3
            size={14}
            strokeWidth={1.9}
            color={active ? accent : "rgba(216, 226, 240, 0.58)"}
          />
        )}
      </div>

      {/* Single-line Track + Artist */}
      <div
        data-testid="media-widget-title"
        title={trackLine}
        style={{
          flex: 1,
          minWidth: 0,
          fontFamily: "var(--font-display)",
          fontSize: 12.5,
          fontWeight: active ? 500 : 400,
          color: active ? "#F8FAFC" : "rgba(212, 222, 236, 0.64)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          letterSpacing: "-0.005em",
        }}
      >
        {active ? (
          <>
            <span style={{ color: "#FFFFFF", fontWeight: 600 }}>
              {session!.title || "Playing Media"}
            </span>
            {session!.artist && (
              <span style={{ color: "rgba(210, 220, 235, 0.70)", fontWeight: 400 }}>
                {" · "}
                {session!.artist}
              </span>
            )}
          </>
        ) : (
          uiText("Media standby")+" · Spotify / YouTube"
        )}
      </div>

      {/* Minimalist PS5 Circular Transport Controls */}
      <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
        <button
          type="button"
          data-testid="media-prev-btn"
          aria-label="Previous track"
          disabled={!active}
          onClick={() => handleControl("prev")}
          className="vg-ps5-media-btn"
        >
          <SkipBack size={12} fill="currentColor" strokeWidth={1.8} />
        </button>
        <button
          type="button"
          data-testid="media-play-pause-btn"
          aria-label={playing ? "Pause media" : "Play media"}
          disabled={!active}
          onClick={() => handleControl("play_pause")}
          className={`vg-ps5-media-btn ${active ? "vg-ps5-media-btn-main" : ""}`}
        >
          {playing ? (
            <Pause size={12} fill="currentColor" strokeWidth={1.8} />
          ) : (
            <Play size={12} fill="currentColor" strokeWidth={1.8} style={{ marginLeft: 1 }} />
          )}
        </button>
        <button
          type="button"
          data-testid="media-next-btn"
          aria-label="Next track"
          disabled={!active}
          onClick={() => handleControl("next")}
          className="vg-ps5-media-btn"
        >
          <SkipForward size={12} fill="currentColor" strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}
