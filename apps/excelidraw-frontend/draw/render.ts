import { Point, Shape, Viewport } from "./types";

// Chalkboard palette: matches the CSS tokens in globals.css.
export const BOARD_COLOR = "#1b2220";
export const CHALK_COLOR = "#f0ede6";
const GRID_COLOR = "rgba(240, 237, 230, 0.10)";

const GRID_SPACING = 24; // world units
const MIN_GRID_SCREEN_SPACING = 16; // never draw denser than this on screen

export function drawGrid(
    ctx: CanvasRenderingContext2D,
    v: Viewport,
    size: { width: number; height: number }
) {
    let spacing = GRID_SPACING;
    while (spacing * v.scale < MIN_GRID_SCREEN_SPACING) spacing *= 2;

    const left = -v.x / v.scale;
    const top = -v.y / v.scale;
    const right = left + size.width / v.scale;
    const bottom = top + size.height / v.scale;

    const dot = 1.6 / v.scale;
    ctx.fillStyle = GRID_COLOR;
    ctx.beginPath();
    for (let x = Math.floor(left / spacing) * spacing; x <= right; x += spacing) {
        for (let y = Math.floor(top / spacing) * spacing; y <= bottom; y += spacing) {
            ctx.rect(x - dot / 2, y - dot / 2, dot, dot);
        }
    }
    ctx.fill();
}

/** Smooth freehand line: quadratic curves through the midpoints of the samples. */
export function tracePencil(ctx: CanvasRenderingContext2D, points: Point[]) {
    const first = points[0];
    if (!first) return;

    ctx.beginPath();
    ctx.moveTo(first.x, first.y);

    if (points.length === 1) {
        // A single click: draw a dot (zero-length line with round caps).
        ctx.lineTo(first.x, first.y);
        return;
    }

    for (let i = 1; i < points.length - 1; i++) {
        const p = points[i]!;
        const next = points[i + 1]!;
        ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
    }
    const last = points[points.length - 1]!;
    ctx.lineTo(last.x, last.y);
}

export function drawShape(ctx: CanvasRenderingContext2D, shape: Shape, scale: number) {
    ctx.strokeStyle = CHALK_COLOR;
    ctx.lineWidth = Math.max(2, 1 / scale); // never thinner than 1 screen pixel
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    switch (shape.type) {
        case "rect":
            ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
            break;
        case "circle":
            ctx.beginPath();
            ctx.arc(shape.centerX, shape.centerY, Math.abs(shape.radius), 0, Math.PI * 2);
            ctx.stroke();
            break;
        case "pencil":
            tracePencil(ctx, shape.points);
            ctx.stroke();
            break;
    }
}
