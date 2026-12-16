// Bound both work and storage. Preserve the source aspect ratio so the LCD
// editor can change framing without cropping the original twice.
export async function videoToScreen(file: File, signal: AbortSignal, progress: (percent: number) => void) {
  const { GIFEncoder, quantize, applyPalette } = await import("gifenc");
  const v = document.createElement("video"),
    url = URL.createObjectURL(file);
  v.muted = true;
  v.preload = "auto";
  v.playsInline = true;
  const wait = (event: string) =>
    new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      const stop = () => {
        clearTimeout(timeout);
        v.removeEventListener("error", fail);
        v.removeEventListener(event, done);
        signal.removeEventListener("abort", fail);
      };
      const done = () => {
        stop();
        resolve();
      };
      const fail = () => {
        stop();
        reject(Error("Could not decode this video. Try WebM or H.264 MP4."));
      };
      const timeout = window.setTimeout(fail, 12000);
      v.addEventListener(event, done);
      v.addEventListener("error", fail);
      signal.addEventListener("abort", fail);
    });
  try {
    const ready = wait("loadeddata");
    v.src = url;
    await ready;
    if (!Number.isFinite(v.duration) || v.duration <= 0 || !v.videoWidth)
      throw Error("Video has no usable frames.");
    const seconds = Math.min(8, v.duration),
      n = Math.max(1, Math.round(seconds * 16));
    const ratio = Math.min(1, 320 / v.videoWidth, 240 / v.videoHeight),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(v.videoWidth * ratio));
    canvas.height = Math.max(1, Math.round(v.videoHeight * ratio));
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!,
      gif = GIFEncoder();
    for (let i = 0; i < n; i++) {
      if (i) {
        const seek = wait("seeked");
        v.currentTime = (i * seconds) / n;
        await seek;
      }
      signal.throwIfAborted();
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const palette = quantize(px, 128);
      gif.writeFrame(applyPalette(px, palette), canvas.width, canvas.height, {
        palette,
        delay: Math.round((seconds * 1000) / n),
        repeat: 0,
      });
      progress(Math.round(((i + 1) * 100) / n));
    }
    gif.finish();
    const blob = new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });
    return new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(Error("Cannot read clip"));
      r.onload = () => resolve(String(r.result));
      r.readAsDataURL(blob);
    });
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}
