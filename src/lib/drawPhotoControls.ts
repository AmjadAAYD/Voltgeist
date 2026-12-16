type Key = "ls" | "rs" | "dpad" | "a" | "b" | "x" | "y" | "view" | "menu" | "home";
type Layout = Record<Key, { x: number; y: number }> & {
  stickRadius: number;
  faceRadius: number;
  dpadRadius: number;
};

// Gamepad standard button positions. Axes are positive right and down.
// Work in the native pixel space of the active manufacturer view.
export function drawPhotoControls(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  g: Layout,
  axes: readonly number[],
  pressed: (index: number) => boolean,
) {
  const {naturalWidth:w,naturalHeight:h}=image;
  if (!image.complete || !w || !h) return;
  ctx.save();
  ctx.setTransform(ctx.canvas.width / w, 0, 0, ctx.canvas.height / h, 0, 0);
  ctx.imageSmoothingQuality = "high";

  function move(key: Key, radius: number, dx: number, dy: number, down: boolean) {
    const length = Math.hypot(dx, dy);
    if (!down && length < 0.025) return;
    const x = g[key].x * w, y = g[key].y * h;
    const cross = key === "dpad";
    const r = radius * w;
    const cap = new Path2D();
    if (cross) {
      cap.rect(-r, -r * .36, r * 2, r * .72);
      cap.rect(-r * .36, -r, r * .72, r * 2);
    } else {
      cap.arc(0, 0, r, 0, 2 * Math.PI);
    }
    ctx.save();
    ctx.translate(x, y);
    // Recess beneath the moving part. Idle controls remain entirely untouched.
    ctx.fillStyle = "rgba(8,9,12,.88)";
    ctx.fill(cap);
    const travel = r * (cross ? .09 : .29) / Math.max(1, length);
    ctx.translate(dx * travel, dy * travel + (down ? r * .09 : 0));
    const angle = Math.atan2(dy, dx);
    ctx.rotate(angle);
    const depth = down ? .87 : 1;
    ctx.scale(depth * (1 - .16 * Math.min(1, length)), depth);
    ctx.rotate(-angle);
    ctx.clip(cap);
    ctx.drawImage(image, x-r, y-r, r*2, r*2, -r, -r, r*2, r*2);
    if (down) {
      ctx.fillStyle = "rgba(0,0,0,.21)";
      ctx.fill(cap);
    }
    if (length > .025) {
      const shade = ctx.createLinearGradient(-r * dx, -r * dy, r * dx, r * dy);
      shade.addColorStop(0, "rgba(255,255,255,.14)");
      shade.addColorStop(.5, "rgba(0,0,0,0)");
      shade.addColorStop(1, "rgba(0,0,0,.38)");
      ctx.fillStyle = shade;
      ctx.fill(cap);
    }
    ctx.restore();
  }

  move("ls", g.stickRadius * .87, axes[0] || 0, axes[1] || 0, pressed(10));
  move("rs", g.stickRadius * .87, axes[2] || 0, axes[3] || 0, pressed(11));
  move("dpad", g.dpadRadius, +pressed(15) - +pressed(14), +pressed(13) - +pressed(12), false);
  for (const [i,key] of (["a","b","x","y"] as const).entries()) {
    if (pressed(i)) move(key, g.faceRadius, 0, 0, true);
  }
  if (pressed(8)) move("view", .022, 0, 0, true);
  if (pressed(9)) move("menu", .022, 0, 0, true);
  if (pressed(16)) move("home", .024, 0, 0, true);
  ctx.restore();
}
