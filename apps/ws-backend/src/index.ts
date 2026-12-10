import { RawData, WebSocket, WebSocketServer } from "ws";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "@repo/backend-common/config";
import { prismaClient } from "@repo/db/client";

const PORT = Number(process.env.WS_PORT ?? 8080);
const MAX_MESSAGE_BYTES = 1_000_000; // a long pencil stroke is well below this

const wss = new WebSocketServer({ port: PORT, maxPayload: MAX_MESSAGE_BYTES });

interface User {
    ws: WebSocket;
    rooms: Set<string>;
    userId: string;
}

// Global in-memory state: which socket belongs to which user / rooms.
const users = new Map<WebSocket, User>();

function checkUser(token: string): string | null {
    try {
        const decoded = jwt.verify(token, JWT_SECRET);

        if (typeof decoded === "string" || !decoded.userId) {
            return null;
        }

        return decoded.userId as string;
    } catch {
        return null;
    }
}

function send(ws: WebSocket, payload: unknown) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
    }
}

// Room ids arrive as strings from the URL but could be numbers from other
// clients. Normalising keeps `rooms.has(roomId)` reliable.
function normaliseRoomId(value: unknown): string | null {
    const s = typeof value === "number" ? String(value) : value;
    if (typeof s !== "string" || !/^\d+$/.test(s)) return null;
    return s;
}

// Cheap sanity check so junk can't be stored in the database. The frontend does the
// detailed validation of each shape type when it receives one.
function looksLikeShape(message: string): boolean {
    try {
        const shape = JSON.parse(message)?.shape;
        return typeof shape === "object" && shape !== null && typeof shape.type === "string";
    } catch {
        return false;
    }
}

wss.on("connection", function connection(ws, request) {
    const url = new URL(request.url ?? "/", "http://localhost");
    const token = url.searchParams.get("token") ?? "";
    const userId = checkUser(token);

    if (userId == null) {
        // 4401 lets the browser tell "bad token" apart from "server is down".
        ws.close(4401, "Unauthorized");
        return;
    }

    const user: User = { ws, userId, rooms: new Set() };
    users.set(ws, user);

    ws.on("close", () => {
        // Previously sockets were never removed, so every disconnect leaked memory.
        users.delete(ws);
    });

    ws.on("error", () => {
        users.delete(ws);
    });

    // Messages from one socket are handled strictly one after another. Without this, two
    // quick messages (e.g. two edits of the same text, or a whole AI diagram being
    // inserted) could be saved out of order, because each one awaits the database.
    const handle = async (data: RawData) => {
        try {
            let parsedData: any;
            try {
                parsedData = JSON.parse(data.toString());
            } catch {
                send(ws, { type: "error", message: "Invalid message" });
                return;
            }

            const roomId = normaliseRoomId(parsedData?.roomId);
            if (roomId === null) {
                send(ws, { type: "error", message: "Invalid room id" });
                return;
            }

            if (parsedData.type === "join_room") {
                const room = await prismaClient.room.findUnique({ where: { id: Number(roomId) } });
                if (!room) {
                    send(ws, { type: "error", message: "Room not found" });
                    return;
                }
                user.rooms.add(roomId);
                return;
            }

            if (parsedData.type === "leave_room") {
                // Bug fix: this used to filter on `parsedData.room` (never set)
                // with `===`, which kept only the room being left.
                user.rooms.delete(roomId);
                return;
            }

            if (parsedData.type === "chat") {
                const message = parsedData.message;

                if (!user.rooms.has(roomId)) {
                    send(ws, { type: "error", message: "Join the room before drawing" });
                    return;
                }
                if (typeof message !== "string" || !looksLikeShape(message)) {
                    send(ws, { type: "error", message: "Invalid message" });
                    return;
                }

                // Store first so a shape that other people saw is never lost on reload.
                await prismaClient.chat.create({
                    data: {
                        roomId: Number(roomId),
                        message,
                        userId,
                    },
                });

                // Everyone else in the room. The sender already drew the shape
                // locally; echoing it back used to draw every shape twice.
                for (const other of users.values()) {
                    if (other.ws !== ws && other.rooms.has(roomId)) {
                        send(other.ws, { type: "chat", message, roomId });
                    }
                }
            }
        } catch (e) {
            console.error("ws message handler failed", e);
            send(ws, { type: "error", message: "Server error" });
        }
    };

    let queue: Promise<void> = Promise.resolve();
    ws.on("message", (data) => {
        queue = queue.then(() => handle(data));
    });
});

console.log(`ws-backend listening on ws://localhost:${PORT}`);
