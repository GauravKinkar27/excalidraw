export type Tool = "hand" | "pencil" | "rect" | "circle";

export type Point = { x: number; y: number };

/**
 * Viewport = how the infinite "world" maps onto the screen:
 *   screen = world * scale + (x, y)
 * Shapes are always stored in world coordinates, so panning/zooming never
 * changes saved data.
 */
export type Viewport = { x: number; y: number; scale: number };

export type Shape = { id?: string } & (
    | { type: "rect"; x: number; y: number; width: number; height: number }
    | { type: "circle"; centerX: number; centerY: number; radius: number }
    | { type: "pencil"; points: Point[] }
);
