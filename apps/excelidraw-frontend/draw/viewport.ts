import { Point, Viewport } from "./types";

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 10;
export const ZOOM_STEP = 1.2;

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

export function screenToWorld(v: Viewport, p: Point): Point {
    return { x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale };
}

export function worldToScreen(v: Viewport, p: Point): Point {
    return { x: p.x * v.scale + v.x, y: p.y * v.scale + v.y };
}

export function panBy(v: Viewport, dx: number, dy: number): Viewport {
    return { ...v, x: v.x + dx, y: v.y + dy };
}

/**
 * Change the zoom level while keeping the world point under `anchor`
 * (a screen position, e.g. the mouse cursor) exactly where it is.
 */
export function zoomAt(v: Viewport, anchor: Point, nextScale: number): Viewport {
    const scale = clampScale(nextScale);
    const world = screenToWorld(v, anchor);
    return { scale, x: anchor.x - world.x * scale, y: anchor.y - world.y * scale };
}

/**
 * Turn a wheel event's deltaY into a zoom multiplier. Trackpad pinch gestures
 * send small deltas, mouse wheels send large steps, so the delta is capped to
 * stop a single notch from zooming wildly.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
    const pixels = deltaMode === 1 ? deltaY * 16 : deltaY; // 1 = "lines" (Firefox)
    const capped = Math.max(-30, Math.min(30, pixels));
    return Math.exp(-capped * 0.01);
}

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

/** A viewport that shows `bounds` fully, centred, with some padding. */
export function fitBounds(
    bounds: Bounds,
    size: { width: number; height: number },
    padding = 80
): Viewport {
    const w = Math.max(bounds.maxX - bounds.minX, 1);
    const h = Math.max(bounds.maxY - bounds.minY, 1);
    const availableW = Math.max(size.width - padding * 2, 1);
    const availableH = Math.max(size.height - padding * 2, 1);
    // Don't blow tiny drawings up past 100%.
    const scale = clampScale(Math.min(availableW / w, availableH / h, 1));
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    return { scale, x: size.width / 2 - cx * scale, y: size.height / 2 - cy * scale };
}
