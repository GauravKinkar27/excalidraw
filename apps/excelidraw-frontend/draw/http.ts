import { api } from "@/lib/api";
import { parseShapeMessage } from "./shapes";
import { Shape } from "./types";

/** Every shape ever drawn in a room, oldest first. */
export async function getExistingShapes(roomId: string): Promise<Shape[]> {
    const res = await api.get(`/chats/${encodeURIComponent(roomId)}`);
    const rows: { id: number; message: string }[] = res.data.messages ?? [];

    const shapes: Shape[] = [];
    for (const row of rows) {
        const shape = parseShapeMessage(row.message);
        if (!shape) continue; // skip rows we can't understand instead of crashing the whole canvas
        // Shapes saved before ids existed get a stable id from their database row.
        shapes.push(shape.id ? shape : { ...shape, id: `db-${row.id}` });
    }
    return shapes;
}
