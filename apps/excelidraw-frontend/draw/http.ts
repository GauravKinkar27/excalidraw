import { api } from "@/lib/api";
import { foldShapes, parseShapeMessage } from "./shapes";
import { Shape } from "./types";

/**
 * Every shape in a room, oldest first. The database is an append-only log: an
 * edited text is saved again with the same id, and a deleted one as empty text,
 * so the log is replayed (foldShapes) to get what is on the board now.
 */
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
    return foldShapes(shapes);
}
