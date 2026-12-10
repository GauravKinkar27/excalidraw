import { Point, Shape } from "./types";
import { HEX_COLOR, MAX_FONT_SIZE, MAX_TEXT_LENGTH, MIN_FONT_SIZE, estimateTextBox } from "./text";
import { Bounds } from "./viewport";

export function makeId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    // crypto.randomUUID is only available in secure contexts (https / localhost).
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const MAX_POINTS = 20000;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const isPoint = (p: unknown): p is Point =>
    typeof p === "object" && p !== null && isNum((p as Point).x) && isNum((p as Point).y);

const isPointList = (v: unknown, min: number): v is Point[] =>
    Array.isArray(v) && v.length >= min && v.length <= MAX_POINTS && v.every(isPoint);

/** Runtime check for shapes that come from the network / database. */
export function isShape(value: unknown): value is Shape {
    if (typeof value !== "object" || value === null) return false;
    const s = value as Record<string, unknown>;
    if (s.id !== undefined && typeof s.id !== "string") return false;
    // Colours end up in canvas / CSS strings, so only plain hex values are accepted.
    if (s.color !== undefined && !(typeof s.color === "string" && HEX_COLOR.test(s.color))) return false;

    switch (s.type) {
        case "rect":
            return (
                isNum(s.x) && isNum(s.y) && isNum(s.width) && isNum(s.height) &&
                (s.radius === undefined || (isNum(s.radius) && s.radius >= 0 && s.radius <= 10000))
            );
        case "diamond":
            return isNum(s.x) && isNum(s.y) && isNum(s.width) && isNum(s.height);
        case "circle":
            return isNum(s.centerX) && isNum(s.centerY) && isNum(s.radius);
        case "pencil":
            return isPointList(s.points, 1);
        case "arrow":
            return isPointList(s.points, 2);
        case "text":
            return (
                isNum(s.x) && isNum(s.y) &&
                typeof s.text === "string" && s.text.length <= MAX_TEXT_LENGTH &&
                isNum(s.fontSize) && s.fontSize >= MIN_FONT_SIZE && s.fontSize <= MAX_FONT_SIZE &&
                typeof s.bold === "boolean" &&
                (s.align === "left" || s.align === "center" || s.align === "right") &&
                typeof s.color === "string" && HEX_COLOR.test(s.color)
            );
        default:
            return false;
    }
}

/** Parse the `message` column of a chat row: `{"shape": {...}}`. */
export function parseShapeMessage(raw: unknown): Shape | null {
    if (typeof raw !== "string") return null;
    try {
        const data = JSON.parse(raw);
        return isShape(data?.shape) ? data.shape : null;
    } catch {
        return null;
    }
}

function pointBounds(points: Point[]): Bounds {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
}

export function shapeBounds(shape: Shape): Bounds {
    switch (shape.type) {
        case "rect":
        case "diamond":
            return {
                minX: Math.min(shape.x, shape.x + shape.width),
                maxX: Math.max(shape.x, shape.x + shape.width),
                minY: Math.min(shape.y, shape.y + shape.height),
                maxY: Math.max(shape.y, shape.y + shape.height),
            };
        case "circle": {
            const r = Math.abs(shape.radius);
            return {
                minX: shape.centerX - r,
                maxX: shape.centerX + r,
                minY: shape.centerY - r,
                maxY: shape.centerY + r,
            };
        }
        case "pencil":
        case "arrow":
            return pointBounds(shape.points);
        case "text": {
            const box = estimateTextBox(shape);
            return { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height };
        }
    }
}

export function boundsOfAll(shapes: Shape[]): Bounds | null {
    if (shapes.length === 0) return null;
    const total: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const shape of shapes) {
        const b = shapeBounds(shape);
        total.minX = Math.min(total.minX, b.minX);
        total.minY = Math.min(total.minY, b.minY);
        total.maxX = Math.max(total.maxX, b.maxX);
        total.maxY = Math.max(total.maxY, b.maxY);
    }
    return total;
}

/**
 * Build the rect / circle for a drag from `start` to `end` (world coords).
 * Works for drags in any direction (the old code produced wrong circles when
 * dragging up or left).
 */
export function shapeFromDrag(tool: "rect" | "circle", start: Point, end: Point): Shape {
    const dx = end.x - start.x;
    const dy = end.y - start.y;

    if (tool === "rect") {
        return {
            type: "rect",
            x: Math.min(start.x, end.x),
            y: Math.min(start.y, end.y),
            width: Math.abs(dx),
            height: Math.abs(dy),
        };
    }

    // Circle inscribed in the square that sits on the drag's longer side.
    const radius = Math.max(Math.abs(dx), Math.abs(dy)) / 2;
    return {
        type: "circle",
        radius,
        centerX: start.x + Math.sign(dx || 1) * radius,
        centerY: start.y + Math.sign(dy || 1) * radius,
    };
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Replays a list of saved shapes in the order they were stored. A later shape
 * with the same id replaces the earlier one (keeping its stacking position),
 * and an emptied text shape removes it.
 */
export function foldShapes(shapes: Shape[]): Shape[] {
    const byId = new Map<string, Shape>();
    let anonymous = 0;
    for (const shape of shapes) {
        const key = shape.id ?? `anon-${anonymous++}`;
        if (isDeleted(shape)) byId.delete(key);
        else byId.set(key, shape); // Map keeps the original position when a key is re-set
    }
    return [...byId.values()];
}

/** An emptied text shape is how a deletion is stored. */
export const isDeleted = (shape: Shape) => shape.type === "text" && shape.text === "";

/** Move every shape by (dx, dy). */
export function translateShapes(shapes: Shape[], dx: number, dy: number): Shape[] {
    const r = (n: number) => Math.round(n * 10) / 10;
    return shapes.map((s): Shape => {
        switch (s.type) {
            case "rect":
            case "diamond":
            case "text":
                return { ...s, x: r(s.x + dx), y: r(s.y + dy) };
            case "circle":
                return { ...s, centerX: r(s.centerX + dx), centerY: r(s.centerY + dy) };
            case "pencil":
            case "arrow":
                return { ...s, points: s.points.map((p) => ({ x: r(p.x + dx), y: r(p.y + dy) })) };
        }
    });
}
