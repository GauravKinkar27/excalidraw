import { DiagramSpec, sanitizeDiagram } from "@repo/common/diagram";
import { api } from "./api";

/**
 * Ask the server to turn a plain-English description into diagram data.
 * The server validates the model's output, and we clean it again here:
 * nothing from the network is ever trusted to be well-formed.
 */
export async function requestDiagram(prompt: string): Promise<DiagramSpec> {
    const res = await api.post("/ai/diagram", { prompt }, { timeout: 90_000 });
    return sanitizeDiagram(res.data?.diagram);
}
