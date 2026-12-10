import { z } from "zod";

/**
 * The AI never draws anything. It only returns this small, validated
 * description of a diagram (nodes + connections). The frontend turns it into
 * canvas shapes with its own layout code.
 */

export const NODE_TYPES = ["start", "end", "process", "decision"] as const;
export type DiagramNodeType = (typeof NODE_TYPES)[number];

export const MAX_NODES = 30;
export const MAX_EDGES = 60;
export const MAX_LABEL = 60;
export const MAX_DESCRIPTION = 120;
export const MAX_EDGE_LABEL = 30;
export const MAX_TITLE = 60;

// ---- What the client sends -------------------------------------------------

export const AiDiagramRequestSchema = z.object({
    prompt: z
        .string()
        .trim()
        .min(5, "Describe the diagram in a few words (at least 5 characters)")
        .max(1000, "Keep the description under 1000 characters"),
});

// ---- What the server returns (strict; the frontend re-validates it) --------

export const DiagramNodeSchema = z.object({
    id: z.string().min(1).max(20),
    label: z.string().min(1).max(MAX_LABEL),
    type: z.enum(NODE_TYPES),
    description: z.string().max(MAX_DESCRIPTION).optional(),
});

export const DiagramEdgeSchema = z.object({
    from: z.string().min(1).max(20),
    to: z.string().min(1).max(20),
    label: z.string().max(MAX_EDGE_LABEL).optional(),
});

export const DiagramSpecSchema = z.object({
    title: z.string().max(MAX_TITLE).optional(),
    direction: z.enum(["TB", "LR"]),
    nodes: z.array(DiagramNodeSchema).min(2).max(MAX_NODES),
    edges: z.array(DiagramEdgeSchema).max(MAX_EDGES),
});

export type DiagramSpec = z.infer<typeof DiagramSpecSchema>;

// ---- Cleaning up raw model output ------------------------------------------

export class DiagramError extends Error {}

/** Control characters / newlines out, whitespace collapsed, length capped. */
function cleanText(value: unknown, max: number): string {
    if (typeof value !== "string") return "";
    // eslint-disable-next-line no-control-regex
    const flat = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    return flat.length > max ? flat.slice(0, max - 1).trimEnd() + "\u2026" : flat;
}

/**
 * Turns whatever the model produced into a DiagramSpec that is safe to draw,
 * or throws DiagramError. It is deliberately forgiving: bad pieces are
 * dropped (unknown node types become "process", edges to missing nodes are
 * removed, duplicates are merged, sizes are capped) instead of failing the
 * whole request.
 */
export function sanitizeDiagram(raw: unknown): DiagramSpec {
    if (typeof raw !== "object" || raw === null) {
        throw new DiagramError("Diagram is not an object");
    }
    const input = raw as Record<string, unknown>;
    if (!Array.isArray(input.nodes)) {
        throw new DiagramError("Diagram has no nodes");
    }

    // Nodes get fresh internal ids (n1, n2, ...), so odd ids from the model can't cause trouble.
    const idMap = new Map<string, string>();
    const nodes: DiagramSpec["nodes"] = [];

    for (const item of input.nodes) {
        if (nodes.length >= MAX_NODES) break;
        if (typeof item !== "object" || item === null) continue;
        const n = item as Record<string, unknown>;

        const originalId = typeof n.id === "string" || typeof n.id === "number" ? String(n.id).trim() : "";
        const label = cleanText(n.label, MAX_LABEL);
        if (!originalId || !label || idMap.has(originalId)) continue;

        const id = `n${nodes.length + 1}`;
        idMap.set(originalId, id);

        const type = (NODE_TYPES as readonly string[]).includes(n.type as string)
            ? (n.type as DiagramNodeType)
            : "process";
        const description = cleanText(n.description, MAX_DESCRIPTION);

        nodes.push({ id, label, type, ...(description ? { description } : {}) });
    }

    if (nodes.length < 2) {
        throw new DiagramError("Diagram needs at least two usable nodes");
    }

    const edges: DiagramSpec["edges"] = [];
    const seen = new Set<string>();

    if (Array.isArray(input.edges)) {
        for (const item of input.edges) {
            if (edges.length >= MAX_EDGES) break;
            if (typeof item !== "object" || item === null) continue;
            const e = item as Record<string, unknown>;

            const from = idMap.get(String(e.from ?? "").trim());
            const to = idMap.get(String(e.to ?? "").trim());
            if (!from || !to || from === to) continue;

            const key = `${from}>${to}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const label = cleanText(e.label, MAX_EDGE_LABEL);
            edges.push({ from, to, ...(label ? { label } : {}) });
        }
    }

    const title = cleanText(input.title, MAX_TITLE);

    return {
        ...(title ? { title } : {}),
        direction: input.direction === "LR" ? "LR" : "TB",
        nodes,
        edges,
    };
}

/**
 * Plain JSON Schema sent to the LLM so its output has the right shape.
 * (The result is still run through sanitizeDiagram: a schema is a request,
 * not a guarantee.) Kept to the simple subset that Gemini supports.
 */
export const diagramJsonSchema = {
    type: "object",
    properties: {
        title: { type: "string", description: "Short title for the diagram" },
        direction: {
            type: "string",
            enum: ["TB", "LR"],
            description: "TB = top to bottom, LR = left to right",
        },
        nodes: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    id: { type: "string", description: "Short unique id such as n1, n2" },
                    label: { type: "string", description: `Short step name, at most ${MAX_LABEL} characters` },
                    type: {
                        type: "string",
                        enum: [...NODE_TYPES],
                        description: "start/end for terminators, decision for yes/no questions, process otherwise",
                    },
                    description: { type: "string", description: "Optional one-line detail" },
                },
                required: ["id", "label", "type"],
            },
        },
        edges: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    from: { type: "string", description: "id of the source node" },
                    to: { type: "string", description: "id of the target node" },
                    label: { type: "string", description: "Optional, e.g. Yes or No on decision branches" },
                },
                required: ["from", "to"],
            },
        },
    },
    required: ["direction", "nodes", "edges"],
} as const;
