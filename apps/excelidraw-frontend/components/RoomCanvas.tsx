"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { WS_URL } from "@/config";
import { clearSession, getToken } from "@/lib/api";
import { Canvas } from "./Canvas";

export type ConnectionStatus = "connecting" | "open" | "reconnecting";

const MAX_RETRY_DELAY_MS = 10_000;

export function RoomCanvas({ roomId }: { roomId: string }) {
    const router = useRouter();
    const [socket, setSocket] = useState<WebSocket | null>(null);
    const [status, setStatus] = useState<ConnectionStatus>("connecting");
    const [authorised, setAuthorised] = useState(false);

    useEffect(() => {
        // The token used to be hard-coded here, so everyone joined as the same user.
        const token = getToken();
        if (!token) {
            router.replace("/signin");
            return;
        }
        setAuthorised(true);

        let disposed = false;
        let current: WebSocket | null = null;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let attempts = 0;

        const connect = () => {
            const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
            current = ws;

            ws.onopen = () => {
                attempts = 0;
                ws.send(JSON.stringify({ type: "join_room", roomId }));
                setSocket(ws);
                setStatus("open");
            };

            ws.onclose = (event) => {
                if (disposed) return;
                setSocket(null);

                // The server closes with 4401 when the token is invalid or expired.
                if (event.code === 4401) {
                    clearSession();
                    router.replace("/signin");
                    return;
                }

                setStatus("reconnecting");
                const delay = Math.min(1000 * 2 ** attempts, MAX_RETRY_DELAY_MS);
                attempts += 1;
                timer = setTimeout(connect, delay);
            };
        };

        connect();

        return () => {
            disposed = true;
            clearTimeout(timer);
            current?.close();
        };
    }, [roomId, router]);

    if (!authorised) {
        return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Opening room...</div>;
    }

    return <Canvas roomId={roomId} socket={socket} status={status} />;
}
