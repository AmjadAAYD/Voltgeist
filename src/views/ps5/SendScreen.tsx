import { useRef, useEffect } from "react";
export function SendScreen({
  ready,
  busy,
  probe,
  send,
  close,
  note,
  animation,
}: {
  ready: boolean;
  busy: boolean;
  probe: () => Promise<void>;
  send: () => Promise<void>;
  close: () => void;
  note: string | null;
  animation: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="lcdSend"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <h2>Send {animation ? "animation" : "still frame"} to X20 Pro</h2>
      <p>
        Turn off the controller. Hold M while connecting the USB cable. Keep it connected until the transfer
        finishes.
      </p>
      <p>{ready ? "White Flash Mode detected" : "Waiting for White Flash Mode"}</p>
      <p role="status">{note}</p>
      <button disabled={busy} onClick={close}>
        Close
      </button>
      <button disabled={busy} onClick={() => void probe()}>
        Check USB
      </button>
      <button disabled={busy || !ready} onClick={() => void send()}>
        {busy ? "Sending…" : "Send now"}
      </button>
    </dialog>
  );
}
