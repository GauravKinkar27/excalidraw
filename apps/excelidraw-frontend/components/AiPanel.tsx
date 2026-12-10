"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { createCanvasMeasure } from "@/draw/text";
import { layoutDiagram } from "@/draw/diagram";
import type { Game } from "@/draw/Game";
import { errorMessage } from "@/lib/api";
import { requestDiagram } from "@/lib/ai";

const EXAMPLES = [
    "Flowchart for an online shopping app: login, product selection, add to cart, payment, order confirmation",
    "How a web request travels from browser to database and back",
    "User sign-up flow with email verification",
];

type Phase = "idle" | "loading" | "preview";

export function AiPanel({
    getGame,
    online,
    onClose,
}: {
    getGame: () => Game | null;
    online: boolean;
    onClose: () => void;
}) {
    const [prompt, setPrompt] = useState("");
    const [phase, setPhase] = useState<Phase>("idle");
    const [error, setError] = useState<string | null>(null);
    const request = useRef(0); // lets a closed panel ignore a response that arrives late
    const promptRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        promptRef.current?.focus();
        return () => {
            // `request` is a plain counter (not a DOM node), so reading its latest value here is intended.
            // eslint-disable-next-line react-hooks/exhaustive-deps
            request.current++;
            getGame()?.clearPreview(); // an unsaved preview never outlives the panel
        };
    }, [getGame]);

    async function generate() {
        const id = ++request.current;
        setError(null);
        setPhase("loading");
        try {
            const spec = await requestDiagram(prompt);
            if (id !== request.current) return;
            const game = getGame();
            if (!game) return;
            game.previewDiagram(layoutDiagram(spec, createCanvasMeasure()));
            setPhase("preview");
        } catch (e) {
            if (id !== request.current) return;
            setError(errorMessage(e, "The AI's answer couldn't be turned into a diagram. Try rephrasing."));
            setPhase("idle");
        }
    }

    function discard() {
        getGame()?.clearPreview();
        setPhase("idle");
        setTimeout(() => promptRef.current?.focus(), 0);
    }

    function addToBoard() {
        const added = getGame()?.commitPreview() ?? 0;
        if (added > 0) onClose();
    }

    if (phase === "preview") {
        return (
            <div
                role="region"
                aria-label="Diagram preview"
                className="fixed bottom-20 left-1/2 z-20 flex w-[min(94vw,34rem)] -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 shadow-lg md:bottom-6"
            >
                <p className="text-sm text-foreground/90">
                    Preview only. Add it to the board for everyone in the room, or discard it.
                </p>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={discard}
                        className="rounded-lg border border-border px-3 py-2 text-sm text-foreground/80 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        Discard
                    </button>
                    <button
                        type="button"
                        onClick={addToBoard}
                        disabled={!online}
                        title={online ? undefined : "Reconnecting. You can add it once you're back online."}
                        className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                        Add to board
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div
            role="dialog"
            aria-label="Generate a diagram with AI"
            className="fixed left-1/2 top-[4.5rem] z-20 w-[min(94vw,34rem)] -translate-x-1/2 rounded-xl border border-border bg-card p-4 shadow-lg"
            onKeyDown={(e) => {
                if (e.key === "Escape") onClose();
            }}
        >
            <div className="flex items-start justify-between gap-4">
                <div>
                    <h2 className="flex items-center gap-2 font-display text-3xl font-bold leading-none">
                        <Sparkles size={20} aria-hidden="true" className="text-primary" />
                        Generate a diagram
                    </h2>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                        Describe a process or system. You&apos;ll see a preview before anything is added.
                    </p>
                </div>
                <button
                    type="button"
                    aria-label="Close"
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-foreground/70 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <X size={18} />
                </button>
            </div>

            <label htmlFor="ai-prompt" className="sr-only">
                Diagram description
            </label>
            <textarea
                id="ai-prompt"
                ref={promptRef}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && prompt.trim().length >= 5 && phase === "idle") {
                        e.preventDefault();
                        void generate();
                    }
                }}
                rows={4}
                maxLength={1000}
                disabled={phase === "loading"}
                placeholder="e.g. Create a flowchart for an online shopping application: user login, product selection, adding to cart, payment processing and order confirmation."
                className="mt-3 w-full resize-none rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />

            {phase === "idle" && prompt.trim() === "" && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                    {EXAMPLES.map((ex) => (
                        <button
                            key={ex}
                            type="button"
                            onClick={() => setPrompt(ex)}
                            className="rounded-full border border-border px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {ex.length > 52 ? ex.slice(0, 50).trimEnd() + "…" : ex}
                        </button>
                    ))}
                </div>
            )}

            {error && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                    {error}
                </p>
            )}

            <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs tabular-nums text-muted-foreground">{prompt.length}/1000</span>
                <button
                    type="button"
                    onClick={() => void generate()}
                    disabled={phase === "loading" || prompt.trim().length < 5}
                    className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-60"
                >
                    {phase === "loading" ? (
                        <>
                            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                            Generating…
                        </>
                    ) : (
                        "Generate"
                    )}
                </button>
            </div>
        </div>
    );
}
