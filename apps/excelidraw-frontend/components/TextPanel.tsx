"use client";

import { useEffect, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, Bold } from "lucide-react";
import { TextStyle, TextAlign } from "@/draw/types";
import { FONT_SIZE_PRESETS, MAX_FONT_SIZE, MIN_FONT_SIZE, TEXT_COLORS } from "@/draw/text";
import { IconButton } from "./IconButton";

const ALIGNMENTS: { value: TextAlign; label: string; icon: React.ReactNode }[] = [
    { value: "left", label: "Align left", icon: <AlignLeft size={18} /> },
    { value: "center", label: "Align center", icon: <AlignCenter size={18} /> },
    { value: "right", label: "Align right", icon: <AlignRight size={18} /> },
];

const divider = <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />;

/**
 * Font size, weight, alignment and colour for text. While a text box is open the
 * changes apply to it right away; otherwise they are used for the next text.
 *
 * `data-keep-text-editing` tells the editor that moving focus in here is not
 * "clicking outside", so the box stays open (see Game.onEditorBlur).
 */
export function TextPanel({
    style,
    editing,
    onChange,
}: {
    style: TextStyle;
    editing: boolean;
    onChange: (partial: Partial<TextStyle>) => void;
}) {
    // The custom size is typed freely ("1", then "12"); only valid numbers are applied.
    const [sizeText, setSizeText] = useState(String(style.fontSize));
    useEffect(() => setSizeText(String(style.fontSize)), [style.fontSize]);

    function onSizeInput(value: string) {
        setSizeText(value);
        const n = Number(value);
        if (Number.isFinite(n) && n >= MIN_FONT_SIZE && n <= MAX_FONT_SIZE) onChange({ fontSize: Math.round(n) });
    }

    return (
        <div
            role="toolbar"
            aria-label="Text options"
            data-keep-text-editing="true"
            className="fixed left-1/2 top-[4.5rem] z-10 flex max-w-[94vw] -translate-x-1/2 flex-col items-center gap-2 rounded-xl border border-border bg-card/95 p-2 shadow-lg backdrop-blur"
        >
            <div className="flex flex-wrap items-center justify-center gap-1">
                {FONT_SIZE_PRESETS.map((p) => (
                    <IconButton
                        key={p.label}
                        icon={<span className="text-sm font-semibold">{p.label}</span>}
                        label={`${p.name} text (${p.size}px)`}
                        toggle
                        activated={style.fontSize === p.size}
                        onClick={() => onChange({ fontSize: p.size })}
                    />
                ))}
                <label className="flex items-center gap-1 pl-1 text-xs text-muted-foreground">
                    <span className="sr-only">Custom font size in pixels</span>
                    <input
                        type="number"
                        inputMode="numeric"
                        min={MIN_FONT_SIZE}
                        max={MAX_FONT_SIZE}
                        value={sizeText}
                        onChange={(e) => onSizeInput(e.target.value)}
                        onBlur={() => setSizeText(String(style.fontSize))}
                        className="h-10 w-16 rounded-lg border border-input bg-background px-2 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    px
                </label>

                {divider}

                <IconButton
                    icon={<Bold size={18} />}
                    label="Bold"
                    shortcut="Ctrl B"
                    toggle
                    activated={style.bold}
                    onClick={() => onChange({ bold: !style.bold })}
                />

                {divider}

                {ALIGNMENTS.map((a) => (
                    <IconButton
                        key={a.value}
                        icon={a.icon}
                        label={a.label}
                        toggle
                        activated={style.align === a.value}
                        onClick={() => onChange({ align: a.value })}
                    />
                ))}

                {divider}

                <div role="group" aria-label="Text colour" className="flex items-center gap-1.5 px-1">
                    {TEXT_COLORS.map((c) => (
                        <button
                            key={c.value}
                            type="button"
                            aria-label={c.name}
                            aria-pressed={style.color.toLowerCase() === c.value}
                            title={c.name}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => onChange({ color: c.value })}
                            style={{ backgroundColor: c.value }}
                            className={`h-7 w-7 rounded-full border border-black/30 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                style.color.toLowerCase() === c.value ? "ring-2 ring-foreground ring-offset-2 ring-offset-card" : ""
                            }`}
                        />
                    ))}
                </div>
            </div>

            <p className="text-xs text-muted-foreground">
                {editing
                    ? "Press Esc or click outside to save. Enter adds a new line."
                    : "Click anywhere to type. Double-click existing text to edit it."}
            </p>
        </div>
    );
}
