/**
 * Draws a call (their video, big + yours, small) into ONE picture.
 * Used for both the snapshot and every frame of a recording.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Something drawable plus its real size (a `<video>`'s `videoWidth/videoHeight`). */
export interface FrameSource {
  source: CanvasImageSource;
  width: number;
  height: number;
}

/** The inset's width, as a share of the canvas's SHORTER side. */
export const INSET_SHARE = 0.25;
/** The inset's margin, as a share of the canvas's shorter side. */
const MARGIN_SHARE = 0.03;

/**
 * The biggest rect with the source's aspect ratio that fits in the box,
 * centred ("letterbox", like CSS `object-fit: contain`): never cropped, so a
 * shared screen or a portrait phone is always shown whole.
 */
export function containRect(srcW: number, srcH: number, boxW: number, boxH: number): Rect {
  const scale = Math.min(boxW / srcW, boxH / srcH);
  const width = Math.round(srcW * scale);
  const height = Math.round(srcH * scale);
  return { x: Math.round((boxW - width) / 2), y: Math.round((boxH - height) / 2), width, height };
}

/** Where your own video goes: bottom-right corner, keeping its aspect ratio. */
export function insetRect(srcW: number, srcH: number, canvasW: number, canvasH: number): Rect {
  const short = Math.min(canvasW, canvasH);
  const margin = Math.round(short * MARGIN_SHARE);
  const width = Math.round(short * INSET_SHARE);
  const height = Math.round((width * srcH) / srcW);
  return { x: canvasW - width - margin, y: canvasH - height - margin, width, height };
}

/**
 * One frame: black background, their video (contained), then yours as an inset
 * with a thin border. A source without a frame yet (size 0) is skipped.
 *
 * Your video is drawn UNMIRRORED: that's how the other person sees you. The
 * mirrored preview is only a convenience for looking at yourself.
 */
export function drawCallFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  remote: FrameSource | null,
  local: FrameSource | null,
): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  if (hasFrame(remote)) {
    const r = containRect(remote.width, remote.height, width, height);
    ctx.drawImage(remote.source, r.x, r.y, r.width, r.height);
  }

  if (hasFrame(local)) {
    const r = insetRect(local.width, local.height, width, height);
    const border = Math.max(1, Math.round(Math.min(width, height) / 360));
    ctx.fillStyle = '#fff';
    ctx.fillRect(r.x - border, r.y - border, r.width + border * 2, r.height + border * 2);
    ctx.drawImage(local.source, r.x, r.y, r.width, r.height);
  }
}

function hasFrame(s: FrameSource | null): s is FrameSource {
  return !!s && s.width > 0 && s.height > 0;
}
