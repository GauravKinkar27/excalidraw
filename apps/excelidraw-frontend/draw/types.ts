export type Tool = "hand" | "pencil" | "rect" | "circle" | "text";

export type Point = { x: number; y: number };

/**
 * Viewport = how the infinite "world" maps onto the screen:
 *   screen = world * scale + (x, y)
 * Shapes are always stored in world coordinates, so panning/zooming never
 * changes saved data.
 */
export type Viewport = { x: number; y: number; scale: number };

export type TextAlign = "left" | "center" | "right";

export type TextStyle = {
    fontSize: number;
    color: string;
    bold: boolean;
    align: TextAlign;
};

/**
 * Every shape has an `id`. Saving a shape again with the same id REPLACES the
 * old version (that is how text editing works); a text shape with `text: ""`
 * means "deleted".
 */
type Base = { id?: string; color?: string };

export type Shape = Base &
    (
        | { type: "rect"; x: number; y: number; width: number; height: number; radius?: number }
        | { type: "circle"; centerX: number; centerY: number; radius: number }
        | { type: "pencil"; points: Point[] }
        | { type: "diamond"; x: number; y: number; width: number; height: number }
        /** A line through `points` with an arrowhead at the last point. */
        | { type: "arrow"; points: Point[] }
        /** (x, y) is the top-left of the text block; lines are aligned inside the block. */
        | ({ type: "text"; x: number; y: number; text: string } & TextStyle)
    );

export type TextShape = Extract<Shape, { type: "text" }>;
