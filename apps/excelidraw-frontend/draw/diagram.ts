import * as dagre from "@dagrejs/dagre";
import type { DiagramNodeType, DiagramSpec } from "@repo/common/diagram";
import { LINE_HEIGHT, Measure } from "./text";
import { translateShapes } from "./shapes";
import { Point, Shape } from "./types";

/**
 * Turns a validated DiagramSpec (nodes + edges, no coordinates) into ordinary
 * canvas shapes: outlines, label text, arrows. Dagre decides where everything
 * goes. The result is plain data in the same format as hand-drawn shapes, so
 * it is saved, synced and editable like anything else.
 */

const LABEL_SIZE = 18;
const DESC_SIZE = 13;
const EDGE_LABEL_SIZE = 14;
const TITLE_SIZE = 30;

const MAX_TEXT_WIDTH = 220;
const PAD_X = 20;
const PAD_Y = 14;
const MIN_W = 130;
const MIN_H = 56;
const DESC_GAP = 4;

const COLORS = {
    chalk: "#f0ede6",
    muted: "#b9b5aa",
    start: "#8fd694",
    end: "#f78fb3",
    decision: "#f4d35e",
    process: "#f0ede6",
    edge: "#d8d4c8",
} as const;

type Size = { width: number; height: number };
type NodeLayout = {
    id: string;
    type: DiagramNodeType;
    labelLines: string[];
    descLines: string[];
    textW: number;
    labelH: number;
    descH: number;
    width: number;
    height: number;
};

/** Greedy word wrap so long labels become several short lines. */
export function wrapText(text: string, fontSize: number, bold: boolean, maxWidth: number, measure: Measure): string[] {
    const lines: string[] = [];
    let current = "";
    for (const word of text.split(/\s+/).filter(Boolean)) {
        const candidate = current ? `${current} ${word}` : word;
        if (current && measure(candidate, fontSize, bold) > maxWidth) {
            lines.push(current);
            current = word;
        } else {
            current = candidate;
        }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [""];
}

const widest = (lines: string[], size: number, bold: boolean, measure: Measure) =>
    Math.max(...lines.map((l) => measure(l, size, bold)), 0);

function measureNode(node: DiagramSpec["nodes"][number], measure: Measure): NodeLayout {
    const labelLines = wrapText(node.label, LABEL_SIZE, true, MAX_TEXT_WIDTH, measure);
    const descLines = node.description ? wrapText(node.description, DESC_SIZE, false, MAX_TEXT_WIDTH, measure) : [];

    const textW = Math.max(widest(labelLines, LABEL_SIZE, true, measure), widest(descLines, DESC_SIZE, false, measure));
    const labelH = labelLines.length * LABEL_SIZE * LINE_HEIGHT;
    const descH = descLines.length ? DESC_GAP + descLines.length * DESC_SIZE * LINE_HEIGHT : 0;
    const textH = labelH + descH;

    let width: number, height: number;
    if (node.type === "decision") {
        // A rectangle of text fits inside a diamond when w/W + h/H <= 1, so doubling both works.
        width = Math.max(170, 2 * (textW + 16));
        height = Math.max(96, 2 * (textH + 8));
    } else {
        width = Math.max(MIN_W, textW + PAD_X * 2);
        height = Math.max(MIN_H, textH + PAD_Y * 2);
    }

    return { id: node.id, type: node.type, labelLines, descLines, textW, labelH, descH, width, height };
}

/**
 * Where a line from the node's centre toward `toward` crosses the node's outline.
 * (Dagre treats every node as its bounding box, which leaves gaps at diamond corners.)
 */
function boundaryPoint(center: Point, size: Size, type: DiagramNodeType, toward: Point): Point {
    const dx = toward.x - center.x;
    const dy = toward.y - center.y;
    if (dx === 0 && dy === 0) return center;

    const hw = size.width / 2;
    const hh = size.height / 2;

    let t: number;
    if (type === "decision") {
        t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh); // |x|/hw + |y|/hh = 1
    } else {
        // Dividing by zero gives Infinity here, which is right: a perfectly vertical (or
        // horizontal) line only ever hits the top/bottom (or left/right) side.
        t = Math.min(hw / Math.abs(dx), hh / Math.abs(dy));
    }
    return { x: center.x + dx * t, y: center.y + dy * t };
}

function textShape(
    x: number,
    y: number,
    lines: string[],
    fontSize: number,
    bold: boolean,
    color: string,
    blockWidth: number
): Shape {
    // The renderer measures the real block width itself; centring on `blockWidth` keeps it centred on the node.
    return {
        type: "text",
        x: x - blockWidth / 2,
        y,
        text: lines.join("\n"),
        fontSize,
        bold,
        align: "center",
        color,
    };
}

export function layoutDiagram(spec: DiagramSpec, measure: Measure): Shape[] {
    const layouts = new Map(spec.nodes.map((n) => [n.id, measureNode(n, measure)]));

    const g = new dagre.graphlib.Graph();
    g.setGraph({
        rankdir: spec.direction,
        nodesep: 60,
        ranksep: 70,
        edgesep: 30,
        marginx: 0,
        marginy: 0,
    });
    g.setDefaultEdgeLabel(() => ({}));

    for (const n of layouts.values()) g.setNode(n.id, { width: n.width, height: n.height });

    const edgeLabelSize = new Map<string, Size>();
    for (const e of spec.edges) {
        if (e.label) {
            const size = {
                width: measure(e.label, EDGE_LABEL_SIZE, false) + 12,
                height: EDGE_LABEL_SIZE * LINE_HEIGHT + 6,
            };
            edgeLabelSize.set(`${e.from}>${e.to}`, size);
            // labelpos "r" keeps the label beside the line instead of on top of it.
            g.setEdge(e.from, e.to, { ...size, labelpos: "r", labeloffset: 10 });
        } else {
            g.setEdge(e.from, e.to, {});
        }
    }

    dagre.layout(g);

    const shapes: Shape[] = [];

    // --- nodes: outline first, then its text
    for (const n of layouts.values()) {
        const pos = g.node(n.id);
        const x = pos.x - n.width / 2;
        const y = pos.y - n.height / 2;
        const color = COLORS[n.type];

        if (n.type === "decision") {
            shapes.push({ type: "diamond", x, y, width: n.width, height: n.height, color });
        } else {
            shapes.push({
                type: "rect",
                x,
                y,
                width: n.width,
                height: n.height,
                radius: n.type === "start" || n.type === "end" ? n.height / 2 : 10,
                color,
            });
        }

        const top = pos.y - (n.labelH + n.descH) / 2;
        shapes.push(textShape(pos.x, top, n.labelLines, LABEL_SIZE, true, COLORS.chalk, n.textW));
        if (n.descLines.length) {
            shapes.push(textShape(pos.x, top + n.labelH + DESC_GAP, n.descLines, DESC_SIZE, false, COLORS.muted, n.textW));
        }
    }

    // --- edges: arrows, plus their labels
    for (const e of spec.edges) {
        const edge = g.edge(e.from, e.to);
        const from = g.node(e.from);
        const to = g.node(e.to);
        if (!edge?.points || edge.points.length < 2) continue;

        const points: Point[] = edge.points.map((p: Point) => ({ x: p.x, y: p.y }));
        const fromLayout = layouts.get(e.from)!;
        const toLayout = layouts.get(e.to)!;

        points[0] = boundaryPoint(from, fromLayout, fromLayout.type, points[1]!);
        points[points.length - 1] = boundaryPoint(
            to,
            toLayout,
            toLayout.type,
            points[points.length - 2]!
        );

        shapes.push({ type: "arrow", points, color: COLORS.edge });

        const labelSize = edgeLabelSize.get(`${e.from}>${e.to}`);
        if (e.label && labelSize && typeof edge.x === "number" && typeof edge.y === "number") {
            shapes.push(
                textShape(edge.x, edge.y - (EDGE_LABEL_SIZE * LINE_HEIGHT) / 2, [e.label], EDGE_LABEL_SIZE, false, COLORS.decision, labelSize.width - 12)
            );
        }
    }

    // --- optional title, centred above everything
    if (spec.title) {
        const bounds = boundsOf(shapes);
        const width = measure(spec.title, TITLE_SIZE, true);
        shapes.push(
            textShape((bounds.minX + bounds.maxX) / 2, bounds.minY - TITLE_SIZE * LINE_HEIGHT - 28, [spec.title], TITLE_SIZE, true, COLORS.chalk, width)
        );
    }

    return moveToOrigin(shapes);
}

// ---- helpers --------------------------------------------------------------

function boundsOf(shapes: Shape[]) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (x: number, y: number) => {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    };
    for (const s of shapes) {
        if (s.type === "rect" || s.type === "diamond") {
            add(s.x, s.y);
            add(s.x + s.width, s.y + s.height);
        } else if (s.type === "arrow") {
            s.points.forEach((p) => add(p.x, p.y));
        } else if (s.type === "text") {
            // Block width is only known to the renderer; the text always sits inside its node or label gap.
            add(s.x, s.y);
            add(s.x, s.y + s.text.split("\n").length * s.fontSize * LINE_HEIGHT);
        }
    }
    return { minX, minY, maxX, maxY };
}

/** Shift every shape so the diagram's top-left corner is (0, 0). */
function moveToOrigin(shapes: Shape[]): Shape[] {
    const { minX, minY } = boundsOf(shapes);
    return translateShapes(shapes, -minX, -minY);
}
