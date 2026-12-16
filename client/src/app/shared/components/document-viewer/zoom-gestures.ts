/** The viewer's zoom range and button step, in percent of the fit-to-width size. */
export const ZOOM_MIN = 25;
export const ZOOM_MAX = 300;
export const ZOOM_STEP = 25;

/** A double tap toggles between these two (R5.4). */
export const ZOOM_DOUBLE_TAP = 200;

/** Two taps count as a double tap within this time and distance. */
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_PX = 24;

export interface Point {
  x: number;
  y: number;
}

export interface Tap extends Point {
  time: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A zoom in whole percent, within the limits. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 100;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(zoom)));
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * The zoom while two fingers pinch: the zoom when they touched, scaled by how far apart they are
 * now against then.
 */
export function pinchZoom(startZoom: number, startDistance: number, currentDistance: number) {
  if (startDistance <= 0) return clampZoom(startZoom);
  return clampZoom((startZoom * currentDistance) / startDistance);
}

/** A double tap: 100% goes to 200%, any other zoom back to 100%. */
export function doubleTapZoom(zoom: number): number {
  return zoom === 100 ? ZOOM_DOUBLE_TAP : 100;
}

export function isDoubleTap(previous: Tap | null, current: Tap): boolean {
  return (
    !!previous &&
    current.time - previous.time <= DOUBLE_TAP_MS &&
    distance(previous, current) <= DOUBLE_TAP_PX
  );
}

/**
 * How far to scroll after a zoom so the point under the fingers stays under them: the point keeps
 * its place as a fraction of the zoomed box. Add the result to scrollLeft and scrollTop (this
 * holds in RTL too: a larger scrollLeft moves the content left either way).
 */
export function anchorScroll(before: Box, after: Box, anchor: Point): Point {
  // A box with no size yet (the image not laid out): nothing to keep in place.
  if (!before.width || !before.height) return { x: 0, y: 0 };
  const fx = (anchor.x - before.left) / before.width;
  const fy = (anchor.y - before.top) / before.height;
  return {
    x: after.left + fx * after.width - anchor.x,
    y: after.top + fy * after.height - anchor.y,
  };
}
