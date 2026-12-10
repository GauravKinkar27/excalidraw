import { Point, Shape, TextShape, Viewport } from "./types";
import { fontString, measureTextBox, textLines } from "./text";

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

const ARROW_HEAD_LENGTH = 12;
const ARROW_HEAD_ANGLE = 0.45; // radians, about 26 degrees

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
    // Works for negative widths/heights, and clamps the radius so corners never overlap.
    const left = Math.min(x, x + w), top = Math.min(y, y + h);
    const width = Math.abs(w), height = Math.abs(h);
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(left + r, top);
    ctx.arcTo(left + width, top, left + width, top + height, r);
    ctx.arcTo(left + width, top + height, left, top + height, r);
    ctx.arcTo(left, top + height, left, top, r);
    ctx.arcTo(left, top, left + width, top, r);
    ctx.closePath();
}

function drawArrowHead(ctx: CanvasRenderingContext2D, from: Point, tip: Point) {
    const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
    ctx.beginPath();
    ctx.moveTo(tip.x - ARROW_HEAD_LENGTH * Math.cos(angle - ARROW_HEAD_ANGLE), tip.y - ARROW_HEAD_LENGTH * Math.sin(angle - ARROW_HEAD_ANGLE));
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(tip.x - ARROW_HEAD_LENGTH * Math.cos(angle + ARROW_HEAD_ANGLE), tip.y - ARROW_HEAD_LENGTH * Math.sin(angle + ARROW_HEAD_ANGLE));
    ctx.stroke();
}

export function drawText(ctx: CanvasRenderingContext2D, shape: TextShape) {
    if (shape.text === "") return; // an emptied text shape means "deleted"

    const box = measureTextBox(ctx, shape);
    ctx.font = fontString(shape);
    ctx.fillStyle = shape.color;
    ctx.textBaseline = "middle";
    ctx.textAlign = shape.align;

    // Lines are aligned inside the block whose width is the longest line.
    const anchorX = shape.align === "left" ? shape.x : shape.align === "center" ? shape.x + box.width / 2 : shape.x + box.width;
    textLines(shape.text).forEach((line, i) => {
        ctx.fillText(line, anchorX, shape.y + (i + 0.5) * box.lineHeight);
    });

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
}

export function drawShape(ctx: CanvasRenderingContext2D, shape: Shape, scale: number) {
    if (shape.type === "text") {
        drawText(ctx, shape);
        return;
    }

    ctx.strokeStyle = shape.color ?? CHALK_COLOR;
    ctx.lineWidth = Math.max(2, 1 / scale); // never thinner than 1 screen pixel
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    switch (shape.type) {
        case "rect":
            if (shape.radius) {
                roundedRectPath(ctx, shape.x, shape.y, shape.width, shape.height, shape.radius);
                ctx.stroke();
            } else {
                ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
            }
            break;
        case "diamond": {
            const cx = shape.x + shape.width / 2, cy = shape.y + shape.height / 2;
            ctx.beginPath();
            ctx.moveTo(cx, shape.y);
            ctx.lineTo(shape.x + shape.width, cy);
            ctx.lineTo(cx, shape.y + shape.height);
            ctx.lineTo(shape.x, cy);
            ctx.closePath();
            ctx.stroke();
            break;
        }
        case "circle":
            ctx.beginPath();
            ctx.arc(shape.centerX, shape.centerY, Math.abs(shape.radius), 0, Math.PI * 2);
            ctx.stroke();
            break;
        case "pencil":
            tracePencil(ctx, shape.points);
            ctx.stroke();
            break;
        case "arrow": {
            tracePencil(ctx, shape.points);
            ctx.stroke();
            const tip = shape.points[shape.points.length - 1]!;
            // Aim the head along the final stretch of the line, ignoring points that sit on top of the tip.
            const from = [...shape.points].reverse().find((p) => Math.hypot(p.x - tip.x, p.y - tip.y) > 1);
            if (from) drawArrowHead(ctx, from, tip);
            break;
        }
    }
}
