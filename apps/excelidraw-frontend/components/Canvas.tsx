"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Circle, Hand, Maximize, Minus, Pencil, Plus, Sparkles, Square, Type } from "lucide-react";
import { Game, TextEditState } from "@/draw/Game";
import { DEFAULT_TEXT_STYLE } from "@/draw/text";
import { TextStyle, Tool } from "@/draw/types";
import { clearSession } from "@/lib/api";
import { AiPanel } from "./AiPanel";
import { IconButton } from "./IconButton";
import type { ConnectionStatus } from "./RoomCanvas";
import { TextPanel } from "./TextPanel";

export type { Tool } from "@/draw/types";

const TOOLS: { tool: Tool; label: string; shortcut: string; icon: React.ReactNode }[] = [
    { tool: "hand", label: "Hand (pan)", shortcut: "H", icon: <Hand size={20} /> },
    { tool: "pencil", label: "Pencil", shortcut: "P", icon: <Pencil size={20} /> },
    { tool: "rect", label: "Rectangle", shortcut: "R", icon: <Square size={20} /> },
    { tool: "circle", label: "Circle", shortcut: "O", icon: <Circle size={20} /> },
    { tool: "text", label: "Text", shortcut: "T", icon: <Type size={20} /> },
];

const KEY_TO_TOOL: Record<string, Tool> = { h: "hand", p: "pencil", r: "rect", o: "circle", c: "circle", t: "text" };

const STATUS_LABEL: Record<ConnectionStatus, string> = {
    connecting: "Connecting",
    open: "Live",
    reconnecting: "Reconnecting",
};

function isEditable(target: EventTarget | null) {
    return (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
    );
}

export function Canvas({
    roomId,
    socket,
    status,
}: {
    roomId: string;
    socket: WebSocket | null;
    status: ConnectionStatus;
}) {
    const router = useRouter();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const gameRef = useRef<Game | null>(null);
    const getGame = useCallback(() => gameRef.current, []);

    const [tool, setTool] = useState<Tool>("pencil");
    const [zoom, setZoom] = useState(100);
    const [notice, setNotice] = useState<string | null>(null);
    const [text, setText] = useState<TextEditState>({ style: DEFAULT_TEXT_STYLE, editing: false });
    const [aiOpen, setAiOpen] = useState(false);

    // Latest values for the effect that creates the Game, without re-creating it on every change.
    const toolRef = useRef(tool);
    const socketRef = useRef(socket);
    toolRef.current = tool;
    socketRef.current = socket;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const game = new Game(
            canvas,
            roomId,
            {
                onViewportChange: (v) => setZoom(Math.round(v.scale * 100)),
                onNotice: setNotice,
                onTextEditChange: setText,
                onUnauthorized: () => {
                    clearSession();
                    router.replace("/signin");
                },
            },
            { tool: toolRef.current, socket: socketRef.current }
        );
        gameRef.current = game;

        return () => {
            game.destroy();
            gameRef.current = null;
        };
    }, [roomId, router]);

    useEffect(() => {
        gameRef.current?.setTool(tool);
    }, [tool]);

    useEffect(() => {
        gameRef.current?.setSocket(socket);
    }, [socket]);

    // Notices disappear on their own.
    useEffect(() => {
        if (!notice) return;
        const t = setTimeout(() => setNotice(null), 4000);
        return () => clearTimeout(t);
    }, [notice]);

    // Keyboard shortcuts: tools, and zoom (which would otherwise zoom the whole browser page).
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (isEditable(e.target)) return; // typing in the text box / prompt: no shortcuts
            const game = gameRef.current;

            if (e.ctrlKey || e.metaKey) {
                if (e.key === "=" || e.key === "+") {
                    e.preventDefault();
                    game?.zoomIn();
                } else if (e.key === "-" || e.key === "_") {
                    e.preventDefault();
                    game?.zoomOut();
                } else if (e.key === "0") {
                    e.preventDefault();
                    game?.resetZoom();
                }
                return;
            }
            if (e.altKey) return;

            if (e.shiftKey && e.code === "Digit1") {
                e.preventDefault();
                game?.zoomToFit();
                return;
            }

            const next = KEY_TO_TOOL[e.key.toLowerCase()];
            if (next && !e.shiftKey) {
                e.preventDefault(); // "t" must not end up typed into the text box that is about to open
                setTool(next);
            }
        };

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const changeTextStyle = useCallback((partial: Partial<TextStyle>) => {
        gameRef.current?.setTextStyle(partial);
    }, []);

    const showTextPanel = !aiOpen && (tool === "text" || text.editing);

    return (
        <div className="fixed inset-0 overflow-hidden bg-background">
            <canvas ref={canvasRef} className="block h-full w-full touch-none" />

            <Link
                href="/dashboard"
                className="fixed left-4 top-4 z-10 flex h-10 items-center gap-2 rounded-xl border border-border bg-card/95 px-3 text-sm text-foreground/80 shadow-lg backdrop-blur transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <ArrowLeft size={16} aria-hidden="true" />
                <span className="hidden sm:inline">Your rooms</span>
            </Link>

            <div
                role="toolbar"
                aria-label="Drawing tools"
                className="fixed left-1/2 top-4 z-10 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-card/95 p-1 shadow-lg backdrop-blur"
            >
                {TOOLS.map((t) => (
                    <IconButton
                        key={t.tool}
                        icon={t.icon}
                        label={t.label}
                        shortcut={t.shortcut}
                        toggle
                        activated={tool === t.tool}
                        onClick={() => setTool(t.tool)}
                    />
                ))}
                <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />
                <IconButton
                    icon={<Sparkles size={20} />}
                    label="Generate a diagram with AI"
                    toggle
                    activated={aiOpen}
                    onClick={() => setAiOpen((open) => !open)}
                />
            </div>

            <div
                role="status"
                className="fixed right-4 top-4 z-10 flex h-10 items-center gap-2 rounded-xl border border-border bg-card/95 px-3 text-sm text-foreground/80 shadow-lg backdrop-blur"
            >
                <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${status === "open" ? "bg-emerald-400" : "animate-pulse bg-amber-400"}`}
                />
                {STATUS_LABEL[status]}
            </div>

            {showTextPanel && <TextPanel style={text.style} editing={text.editing} onChange={changeTextStyle} />}

            {aiOpen && <AiPanel getGame={getGame} online={status === "open"} onClose={() => setAiOpen(false)} />}

            <div
                role="group"
                aria-label="Zoom"
                className="fixed bottom-4 left-4 z-10 flex items-center gap-1 rounded-xl border border-border bg-card/95 p-1 shadow-lg backdrop-blur"
            >
                <IconButton icon={<Minus size={18} />} label="Zoom out" shortcut="Ctrl -" onClick={() => gameRef.current?.zoomOut()} />
                <button
                    type="button"
                    title="Reset zoom to 100% (Ctrl 0)"
                    aria-label={`Zoom ${zoom}%. Reset to 100%`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => gameRef.current?.resetZoom()}
                    className="h-10 min-w-14 rounded-lg px-2 text-sm tabular-nums text-foreground/80 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {zoom}%
                </button>
                <IconButton icon={<Plus size={18} />} label="Zoom in" shortcut="Ctrl +" onClick={() => gameRef.current?.zoomIn()} />
                <IconButton icon={<Maximize size={18} />} label="Zoom to fit everything" shortcut="Shift 1" onClick={() => gameRef.current?.zoomToFit()} />
            </div>

            <p className="pointer-events-none fixed bottom-6 right-4 z-10 hidden max-w-xs text-right text-xs text-muted-foreground md:block">
                Hold Space and drag to pan. Hold Ctrl and scroll to zoom.
            </p>

            {notice && (
                <div
                    role="alert"
                    className="fixed bottom-20 left-1/2 z-30 max-w-[90vw] -translate-x-1/2 rounded-xl border border-border bg-card px-4 py-2 text-sm text-foreground shadow-lg md:bottom-6"
                >
                    {notice}
                </div>
            )}
        </div>
    );
}
