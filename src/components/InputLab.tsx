import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../bridge";
import { readWebGamepad } from "../hooks/useLiveGamepad";

type Sample = { left: number; right: number; changes: number; elapsed: number };
type Run = "drift" | "interval";
export function InputLab({
  slot,
  apply,
}: {
  slot: number;
  apply: (left: number, right: number) => void;
}) {
  const [run, start] = useState<Run | null>(null);
  const [note, setNote] = useState(
    "Rest both sticks to measure drift. Move them continuously to test timing.",
  );
  const [points, setPoints] = useState<number[]>([]);
  const [result, setResult] = useState<number[] | null>(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!run) return;
    let cancelled = false;
    const measure = async () => {
      let left = 0,
        right = 0,
        elapsed = 0,
        changes = 0;
      setResult(null);
      setPoints([]);
      try {
        while (elapsed < 5000 && !cancelled) {
          if (document.hidden)
            throw new Error("Return to Curves and run the test again.");
          const s = await (isTauriRuntime()
            ? invoke<Sample>("sample_input", { slot })
            : browserSample(slot));
          if (cancelled) return;
          elapsed += s.elapsed;
          changes += s.changes;
          left = Math.max(left, s.left);
          right = Math.max(right, s.right);
          const hz = (1000 * changes) / elapsed;
          const drift = run === "drift";
          const bar = drift
            ? Math.max(s.left, s.right) * 100
            : (s.changes * 1000) / s.elapsed;
          setPoints((prev) => [...prev, bar]);
          setNote(
            (elapsed < 5000
              ? ((5000 - elapsed) / 1000).toFixed(1) + " s  ·  "
              : "") +
              (drift
                ? "LS " +
                  Math.ceil(left * 100) +
                  "%   ·   RS " +
                  Math.ceil(right * 100) +
                  "%"
                : changes
                  ? Math.round(hz) +
                    " changes/s  ·  " +
                    (1000 / hz).toFixed(2) +
                    " ms mean interval"
                  : "No changes detected. Move both sticks."),
          );
        }
        if (!cancelled && run === "drift") {
          if (Math.max(left, right) > 0.25)
            setNote("Movement above 25%. Let the sticks rest and try again.");
          else
            setResult([Math.ceil(left * 100) + 1, Math.ceil(right * 100) + 1]);
        }
      } catch (e) {
        if (!cancelled) setNote(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled && active.current) start(null);
      }
    };
    void measure();
    return () => {
      cancelled = true;
    };
  }, [run, slot]);
  const peak = Math.max(1, ...points);
  return (
    <section
      className="hz-surface"
      style={{
        padding: 14,
        borderRadius: 16,
        fontSize: 12,
        display: "grid",
        gap: 8,
      }}
    >
      <strong>Stick drift &amp; input timing</strong>
      <svg
        role="img"
        aria-label="Five-second input samples"
        viewBox="0 0 300 36"
        preserveAspectRatio="none"
        width="100%"
        height="40"
      >
        {[9, 18, 27, 35].map((y) => (
          <path key={y} d={`M0 ${y}h300`} stroke="#93c5fd26" />
        ))}
        {points.map((x, i) => (
          <rect
            key={i}
            x={i * 6}
            width="4.5"
            rx="1"
            y={35 - (x * 33) / peak}
            height={Math.max(1, (x * 33) / peak)}
            fill="#77dcff"
          />
        ))}
      </svg>
      <span role="status">{note}</span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {run ? (
          <button
            className="ps5-frosted-pill"
            onClick={() => {
              start(null);
              setNote("Measurement stopped.");
            }}
          >
            Stop
          </button>
        ) : (
          <>
            <button className="ps5-frosted-pill" onClick={() => start("drift")}>
              Measure drift
            </button>
            <button
              className="ps5-frosted-pill"
              onClick={() => start("interval")}
            >
              Test timing
            </button>
            {result && (
              <button
                className="ps5-frosted-pill-primary"
                onClick={() => {
                  apply(result[0], result[1]);
                  setResult(null);
                  setNote(
                    "Deadzone draft updated. Choose Apply Changes to save.",
                  );
                }}
              >
                Use {result[0]}% / {result[1]}%
              </button>
            )}
          </>
        )}
      </div>
      <small style={{ color: "#afc6df" }}>
        Timing measures changes reported to Voltgeist. USB polling and display
        latency may differ.
      </small>
    </section>
  );
}

async function browserSample(slot: number): Promise<Sample> {
  const start = performance.now();
  let left = 0,
    right = 0,
    changes = 0,
    last: number | undefined;
  do {
    const s = readWebGamepad(slot);
    if (!s?.connected)
      throw new Error("Connect a controller and press a button first.");
    left = Math.max(left, Math.hypot(s.lx, s.ly));
    right = Math.max(right, Math.hypot(s.rx, s.ry));
    if (last !== undefined && last !== s.packetNumber) changes++;
    last = s.packetNumber;
    await new Promise((resolve) => setTimeout(resolve, 5));
  } while (performance.now() - start < 100);
  return { left, right, changes, elapsed: performance.now() - start };
}
