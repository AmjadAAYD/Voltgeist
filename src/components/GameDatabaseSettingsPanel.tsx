import { useEffect, useState } from "react";
import { backend, type GameDbProviderConfig, type GameDbStatus } from "../bridge";
import { playCue } from "../audio";

export function GameDatabaseSettingsPanel() {
  const [status, setStatus] = useState<GameDbStatus | null>(null);
  const [cfg, setCfg] = useState<GameDbProviderConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    void backend
      .getGameDbStatus()
      .then((st) => {
        setStatus(st);
        setCfg(st.config);
      })
      .catch(() => {});
  }, []);

  async function handleSave() {
    if (!cfg || saving) return;
    playCue("button");
    setSaving(true);
    setFeedback(null);
    try {
      const next = await backend.saveGameDbConfig(cfg);
      setStatus(next);
      setCfg(next.config);
      window.dispatchEvent(new Event("voltgeist-gallery-refresh"));
      setFeedback("Saved game database provider settings.");
    } catch (e) {
      setFeedback(String(e));
    } finally {
      setSaving(false);
    }
  }

  const inputStyle = {
    width: "100%",
    height: 36,
    padding: "0 12px",
    borderRadius: 10,
    border: "1px solid rgba(255, 255, 255, 0.14)",
    background: "rgba(6, 10, 20, 0.78)",
    color: "#F8FAFC",
    fontSize: 12.5,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Live Index Summary + 1-Click LaunchBox Sync */}
      <div
        style={{
          padding: 18,
          borderRadius: 6,
          background: "rgba(12, 18, 32, 0.74)",
          border: "1px solid rgba(96, 165, 250, 0.24)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "#FFFFFF" }}>
              Voltgeist game catalog
            </div>
            <div style={{fontSize:13,color:"#c8d2de",marginTop:6}}>
              138,983 titles online · {status?.launchbox_indexed_games.toLocaleString()??"…"} indexed locally
            </div>
          </div>
        </div>
        <div style={{fontSize:14,lineHeight:1.6,color:"#bcc8db"}}>
          Search loads a small group of matching titles from Cloudflare. Common games and recent results stay on this device. Artwork loads separately, with a 500 MiB cache limit.
        </div>
      </div>

      {/* Optional Multi-Provider API Keys & Sync Directory */}
      {cfg && (
        <div
          style={{
            padding: 18,
            borderRadius: 6,
            background: "rgba(10, 14, 24, 0.68)",
            border: "1px solid rgba(255, 255, 255, 0.10)",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: 14,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: "#E2E8F0" }}>
              SteamGridDB API v2 Key
            </label>
            <input
              type="password"
              value={cfg.steamgriddb_api_key}
              onChange={(e) => setCfg({ ...cfg, steamgriddb_api_key: e.target.value })}
              placeholder="Optional Bearer token from steamgriddb.com"
              style={inputStyle}
            />
            <span style={{ fontSize: 11, color: "rgba(148, 163, 184, 0.85)" }}>
              Unlocks SteamGridDB heroes, 600x900 grids, transparent logos, and icons.
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: "#E2E8F0" }}>
              TheGamesDB API v1 Key
            </label>
            <input
              type="password"
              value={cfg.thegamesdb_api_key}
              onChange={(e) => setCfg({ ...cfg, thegamesdb_api_key: e.target.value })}
              placeholder="Optional public API key from thegamesdb.net"
              style={inputStyle}
            />
            <span style={{ fontSize: 11, color: "rgba(148, 163, 184, 0.85)" }}>
              Adds fanart backdrops, banners, box art, and clear logos across PC and retro systems.
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: "#E2E8F0" }}>
              IGDB (Twitch) Client ID
            </label>
            <input
              type="text"
              value={cfg.igdb_client_id}
              onChange={(e) => setCfg({ ...cfg, igdb_client_id: e.target.value })}
              placeholder="Optional Twitch Developer Client ID"
              style={inputStyle}
            />
            <label style={{ fontSize: 12.5, fontWeight: 600, color: "#E2E8F0", marginTop: 4 }}>
              IGDB Client Secret
            </label>
            <input
              type="password"
              value={cfg.igdb_client_secret}
              onChange={(e) => setCfg({ ...cfg, igdb_client_secret: e.target.value })}
              placeholder="Optional Twitch Developer Client Secret"
              style={inputStyle}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: "#E2E8F0" }}>
              EmuMovies Sync Media Folder
            </label>
            <input
              type="text"
              value={cfg.emumovies_sync_dir}
              onChange={(e) => setCfg({ ...cfg, emumovies_sync_dir: e.target.value })}
              placeholder="e.g. D:\EmuMovies\Media"
              style={inputStyle}
            />
            <label style={{ fontSize: 12.5, fontWeight: 600, color: "#E2E8F0", marginTop: 4 }}>
              EmuMovies API Token (Optional)
            </label>
            <input
              type="password"
              value={cfg.emumovies_api_key}
              onChange={(e) => setCfg({ ...cfg, emumovies_api_key: e.target.value })}
              placeholder="Optional EmuMovies bearer token"
              style={inputStyle}
            />
          </div>
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button
          type="button"
          data-testid="save-gamedb-config-btn"
          disabled={saving || !cfg}
          onClick={() => void handleSave()}
          className="ps5-frosted-pill-primary"
          style={{ height: 38, padding: "0 20px", fontSize: 12.5 }}
        >
          {saving ? "Saving..." : "Save Provider Settings"}
        </button>
        {feedback && (
          <span style={{ fontSize: 12.5, color: "#93C5FD" }}>{feedback}</span>
        )}
      </div>
    </div>
  );
}
