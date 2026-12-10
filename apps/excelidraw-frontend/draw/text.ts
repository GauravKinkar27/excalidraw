import { TextShape, TextStyle } from "./types";

// A system font stack: it is the same for the canvas and the HTML editor, so
// text looks identical while you type and after you save it.
export const FONT_FAMILY = `"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`;
export const LINE_HEIGHT = 1.25;

export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 200;
export const MAX_TEXT_LENGTH = 5000;

export const FONT_SIZE_PRESETS = [
    { label: "S", name: "Small", size: 16 },
    { label: "M", name: "Medium", size: 24 },
    { label: "L", name: "Large", size: 36 },
] as const;

export const TEXT_COLORS = [
    { name: "Chalk", value: "#f0ede6" },
    { name: "Yellow", value: "#f4d35e" },
    { name: "Orange", value: "#f6a15c" },
    { name: "Pink", value: "#f78fb3" },
    { name: "Blue", value: "#7ec8e3" },
    { name: "Green", value: "#8fd694" },
] as const;

export const DEFAULT_TEXT_STYLE: TextStyle = {
    fontSize: 24,
    color: "#f0ede6",
    bold: false,
    align: "left",
};

export const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;

export const clampFontSize = (n: number) =>
    Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(Number.isFinite(n) ? n : 24)));

export const fontString = (t: { fontSize: number; bold: boolean }) =>
    `${t.bold ? 700 : 400} ${t.fontSize}px ${FONT_FAMILY}`;

export const textLines = (text: string) => text.split("\n");

export type TextBox = { x: number; y: number; width: number; height: number; lineHeight: number };

/** Rough size without a canvas (used for bounds and in tests). */
export function estimateTextBox(t: Pick<TextShape, "x" | "y" | "text" | "fontSize" | "bold">): TextBox {
    const lines = textLines(t.text);
    const longest = Math.max(...lines.map((l) => l.length), 1);
    const lineHeight = t.fontSize * LINE_HEIGHT;
    return {
        x: t.x,
        y: t.y,
        width: longest * t.fontSize * (t.bold ? 0.6 : 0.55),
        height: lines.length * lineHeight,
        lineHeight,
    };
}

/** Exact size, measured with the canvas's own font engine. */
export function measureTextBox(
    ctx: Pick<CanvasRenderingContext2D, "font" | "measureText">,
    t: Pick<TextShape, "x" | "y" | "text" | "fontSize" | "bold">
): TextBox {
    ctx.font = fontString(t);
    let width = 0;
    const lines = textLines(t.text);
    for (const line of lines) width = Math.max(width, ctx.measureText(line).width);
    const lineHeight = t.fontSize * LINE_HEIGHT;
    return { x: t.x, y: t.y, width, height: lines.length * lineHeight, lineHeight };
}

export type Measure = (text: string, fontSize: number, bold: boolean) => number;

/** Text-width function backed by an off-screen canvas (browser only). */
export function createCanvasMeasure(): Measure {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return estimateMeasure;
    return (text, fontSize, bold) => {
        ctx.font = fontString({ fontSize, bold });
        return ctx.measureText(text).width;
    };
}

export const estimateMeasure: Measure = (text, fontSize, bold) =>
    text.length * fontSize * (bold ? 0.6 : 0.55);
