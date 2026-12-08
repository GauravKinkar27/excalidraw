import { Point, Shape } from "./types";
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

/** Runtime check for shapes that come from the network / database. */
export function isShape(value: unknown): value is Shape {
    if (typeof value !== "object" || value === null) return false;
    const s = value as Record<string, unknown>;
    if (s.id !== undefined && typeof s.id !== "string") return false;

    switch (s.type) {
        case "rect":
            return isNum(s.x) && isNum(s.y) && isNum(s.width) && isNum(s.height);
        case "circle":
            return isNum(s.centerX) && isNum(s.centerY) && isNum(s.radius);
        case "pencil":
            return (
                Array.isArray(s.points) &&
                s.points.length > 0 &&
                s.points.length <= MAX_POINTS &&
                s.points.every(
                    (p) => typeof p === "object" && p !== null && isNum((p as Point).x) && isNum((p as Point).y)
                )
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

export function shapeBounds(shape: Shape): Bounds {
    switch (shape.type) {
        case "rect":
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
        case "pencil": {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const p of shape.points) {
                if (p.x < minX) minX = p.x;
                if (p.x > maxX) maxX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.y > maxY) maxY = p.y;
            }
            return { minX, minY, maxX, maxY };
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
