import { getExistingShapes } from "./http";
import { BOARD_COLOR, drawGrid, drawShape } from "./render";
import {
    boundsOfAll,
    isDeleted,
    makeId,
    parseShapeMessage,
    round1,
    shapeFromDrag,
    translateShapes,
} from "./shapes";
import {
    DEFAULT_TEXT_STYLE,
    HEX_COLOR,
    LINE_HEIGHT,
    MAX_TEXT_LENGTH,
    FONT_FAMILY,
    clampFontSize,
    measureTextBox,
} from "./text";
import { Point, Shape, TextAlign, TextShape, TextStyle, Tool, Viewport } from "./types";
import {
    ZOOM_STEP,
    fitBounds,
    panBy,
    screenToWorld,
    wheelZoomFactor,
    worldToScreen,
    zoomAt,
} from "./viewport";

export type TextEditState = { style: TextStyle; editing: boolean };

export type GameCallbacks = {
    /** Called whenever the pan/zoom changes (used for the zoom % in the UI). */
    onViewportChange?: (viewport: Viewport) => void;
    /** Something the user should be told about (not connected, load failed...). */
    onNotice?: (message: string) => void;
    /** The saved token was rejected: send the user back to sign in. */
    onUnauthorized?: () => void;
    /** The text style in use changed, or text editing started / stopped. */
    onTextEditChange?: (state: TextEditState) => void;
};

type Mode = "idle" | "pan" | "draw" | "pinch" | "text";

const WS_OPEN = 1;
// A drag shorter than this (in screen pixels) is treated as a click, not a shape.
const MIN_DRAG_PX = 3;
// Pencil samples closer than this (in screen pixels) are dropped to keep strokes small.
const PENCIL_MIN_DISTANCE_PX = 1.5;
// How far (screen pixels) a press may move and still count as a click for the text tool.
const TEXT_CLICK_SLOP_PX = 6;
// Extra reach around text when clicking it, in screen pixels.
const TEXT_HIT_PADDING_PX = 6;
const ACCENT = "#f4d35e";

function isInteractiveElement(target: EventTarget | null) {
    return (
        target instanceof HTMLElement &&
        !!target.closest("button, a, input, textarea, select, [contenteditable='true']")
    );
}

type Editing = {
    id: string;
    x: number;
    y: number;
    style: TextStyle;
    original: TextShape | null;
    el: HTMLTextAreaElement;
};

export class Game {
    private canvas: HTMLCanvasElement;
    private ctx: CanvasRenderingContext2D;
    private roomId: string;
    private socket: WebSocket | null = null;
    private callbacks: GameCallbacks;

    // Everything on the board, by id. A Map keeps insertion order (= stacking order) and
    // lets a re-saved shape replace its old version in place.
    private shapeMap = new Map<string, Shape>();
    private anonymousCount = 0;
    private draft: Shape | null = null;
    private preview: Shape[] | null = null;

    private tool: Tool;
    private viewport: Viewport = { x: 0, y: 0, scale: 1 };
    private width = 0;
    private height = 0;
    private dpr = 1;

    private mode: Mode = "idle";
    private pointers = new Map<number, Point>(); // active pointers, screen coordinates
    private dragStart: Point | null = null; // world coordinates
    private textClick: { pointerId: number; screen: Point } | null = null;
    private pinchLast: { distance: number; center: Point } | null = null;
    private spaceDown = false;

    private textStyle: TextStyle = { ...DEFAULT_TEXT_STYLE };
    private editing: Editing | null = null;

    private loaded = false;
    private loading = false;
    private touched: Set<string> | null = null; // ids changed while history was loading
    private destroyed = false;
    private rafId: number | null = null;

    constructor(
        canvas: HTMLCanvasElement,
        roomId: string,
        callbacks: GameCallbacks = {},
        options: { tool?: Tool; socket?: WebSocket | null } = {}
    ) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d")!;
        this.roomId = roomId;
        this.callbacks = callbacks;
        this.tool = options.tool ?? "pencil";

        this.resize();
        this.attachListeners();
        this.setSocket(options.socket ?? null);
        this.updateCursor();
        void this.loadHistory();
    }

    /** Everything currently on the board, bottom to top. */
    get shapes(): Shape[] {
        return Array.from(this.shapeMap.values());
    }

    // ------------------------------------------------------------------ public API

    destroy() {
        this.commitEdit(); // don't lose text that is half typed when leaving the page
        this.destroyed = true;
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        this.detachSocket();

        const c = this.canvas;
        c.removeEventListener("pointerdown", this.onPointerDown);
        c.removeEventListener("pointermove", this.onPointerMove);
        c.removeEventListener("pointerup", this.onPointerUp);
        c.removeEventListener("pointercancel", this.onPointerUp);
        c.removeEventListener("wheel", this.onWheel);
        c.removeEventListener("mousedown", this.onMouseDown);
        c.removeEventListener("dblclick", this.onDoubleClick);
        window.removeEventListener("keydown", this.onKeyDown);
        window.removeEventListener("keyup", this.onKeyUp);
        window.removeEventListener("blur", this.onBlur);
        window.removeEventListener("resize", this.resize);
    }

    setTool(tool: Tool) {
        this.commitEdit();
        this.tool = tool;
        this.cancelDraft();
        this.updateCursor();
    }

    /** Pass the live socket (or null while disconnected). Drawing is disabled without one. */
    setSocket(socket: WebSocket | null) {
        if (socket === this.socket) return;
        this.detachSocket();
        this.socket = socket;
        if (socket) {
            socket.addEventListener("message", this.onSocketMessage);
            // We may have missed shapes while offline: catch up (merged, no duplicates).
            if (this.loaded) void this.loadHistory();
        }
        this.updateCursor();
    }

    getViewport(): Viewport {
        return this.viewport;
    }

    zoomIn() {
        this.zoomBy(ZOOM_STEP);
    }

    zoomOut() {
        this.zoomBy(1 / ZOOM_STEP);
    }

    /** Zoom by a multiplier around `anchor` (screen coords); defaults to the screen centre. */
    zoomBy(factor: number, anchor: Point = this.center()) {
        this.setViewport(zoomAt(this.viewport, anchor, this.viewport.scale * factor));
    }

    /** Back to 100%, keeping the centre of the screen fixed. */
    resetZoom() {
        this.setViewport(zoomAt(this.viewport, this.center(), 1));
    }

    /** Show everything that has been drawn (or return to the origin if the board is empty). */
    zoomToFit() {
        const bounds = boundsOfAll(this.shapes);
        if (!bounds) {
            this.setViewport({ x: 0, y: 0, scale: 1 });
            return;
        }
        this.setViewport(fitBounds(bounds, { width: this.width, height: this.height }));
    }

    // ------------------------------------------------------------------ text style

    getTextStyle(): TextStyle {
        return this.editing ? this.editing.style : this.textStyle;
    }

    isEditingText() {
        return this.editing !== null;
    }

    /**
     * Change the text style. While a text box is open it changes that text right away;
     * either way it becomes the style used for the next new text.
     */
    setTextStyle(partial: Partial<TextStyle>) {
        const next: TextStyle = { ...this.getTextStyle() };
        if (partial.fontSize !== undefined) next.fontSize = clampFontSize(partial.fontSize);
        if (typeof partial.color === "string" && HEX_COLOR.test(partial.color)) next.color = partial.color;
        if (partial.bold !== undefined) next.bold = !!partial.bold;
        if (partial.align === "left" || partial.align === "center" || partial.align === "right") {
            next.align = partial.align as TextAlign;
        }

        this.textStyle = next;
        if (this.editing) {
            this.editing.style = next;
            this.positionEditor();
        }
        this.callbacks.onTextEditChange?.({ style: next, editing: this.editing !== null });
    }

    // ------------------------------------------------------------------ AI diagram preview

    /**
     * Show generated shapes (laid out around the origin) in the middle of the screen, as a
     * preview that is not saved. Zooms out if the diagram would not fit.
     */
    previewDiagram(shapes: Shape[]) {
        const b = boundsOfAll(shapes);
        if (!b) return;

        const centre = screenToWorld(this.viewport, this.center());
        const dx = centre.x - (b.minX + b.maxX) / 2;
        const dy = centre.y - (b.minY + b.maxY) / 2;
        this.preview = translateShapes(shapes, dx, dy);

        const w = (b.maxX - b.minX) * this.viewport.scale;
        const h = (b.maxY - b.minY) * this.viewport.scale;
        if (w > this.width * 0.85 || h > this.height * 0.85) {
            const placed = boundsOfAll(this.preview)!;
            this.setViewport(fitBounds(placed, { width: this.width, height: this.height }, 100));
        } else {
            this.requestRender();
        }
    }

    hasPreview() {
        return this.preview !== null;
    }

    clearPreview() {
        if (!this.preview) return;
        this.preview = null;
        this.requestRender();
    }

    /** Save the previewed diagram for real: it is added to the board and sent to everyone in the room. */
    commitPreview(): number {
        if (!this.preview) return 0;
        if (!this.canDraw()) {
            this.callbacks.onNotice?.("You're offline, so the diagram couldn't be added. Try again once you're reconnected.");
            return 0;
        }
        const shapes = this.preview;
        this.preview = null;
        for (const shape of shapes) this.commit({ ...shape, id: makeId() });
        this.requestRender();
        return shapes.length;
    }

    // ------------------------------------------------------------------ data

    private async loadHistory() {
        if (this.loading) return;
        this.loading = true;
        const touched = new Set<string>();
        this.touched = touched;
        try {
            const fetched = await getExistingShapes(this.roomId);
            if (this.destroyed) return;

            // Start from what the database has, then re-apply anything that changed while the
            // request was in flight (shapes that arrived live win over the older fetched copy).
            const next = new Map<string, Shape>();
            for (const shape of fetched) next.set(shape.id!, shape);
            for (const id of touched) {
                const local = this.shapeMap.get(id);
                if (local) next.set(id, local);
                else next.delete(id);
            }
            this.shapeMap = next;
            this.loaded = true;
            this.requestRender();
        } catch (e) {
            if (this.destroyed) return;
            const status = (e as { response?: { status?: number } })?.response?.status;
            if (status === 401) {
                this.callbacks.onUnauthorized?.();
            } else {
                this.callbacks.onNotice?.("Couldn't load the saved drawing. Check your connection and reload.");
            }
        } finally {
            this.touched = null;
            this.loading = false;
        }
    }

    /** Add a shape, or replace the shape that has the same id (or remove it if it is an emptied text). */
    private addShape(shape: Shape) {
        const id = shape.id ?? `anon-${this.anonymousCount++}`;
        this.touched?.add(id);
        if (isDeleted(shape)) this.shapeMap.delete(id);
        else this.shapeMap.set(id, shape.id ? shape : { ...shape, id });
        this.requestRender();
    }

    private canDraw() {
        return this.socket !== null && this.socket.readyState === WS_OPEN;
    }

    /** Apply a shape locally and send it to the server (which saves it and tells everyone else). */
    private commit(shape: Shape): boolean {
        if (!this.canDraw()) {
            this.callbacks.onNotice?.("You're offline, so that change wasn't saved. Reconnecting...");
            return false;
        }
        const saved: Shape = shape.id ? shape : { ...shape, id: makeId() };
        this.addShape(saved);
        this.socket!.send(
            JSON.stringify({
                type: "chat",
                message: JSON.stringify({ shape: saved }),
                roomId: this.roomId,
            })
        );
        return true;
    }

    private onSocketMessage = (event: MessageEvent) => {
        let message: { type?: string; message?: unknown; roomId?: unknown };
        try {
            message = JSON.parse(event.data);
        } catch {
            return;
        }

        if (message.type === "chat" && String(message.roomId) === String(this.roomId)) {
            const shape = parseShapeMessage(message.message);
            if (!shape) return;
            // Someone else changed the text we are editing: their version is saved, and
            // ours will replace it when we finish (last save wins), so just keep going.
            this.addShape(shape);
        } else if (message.type === "error" && typeof message.message === "string") {
            this.callbacks.onNotice?.(message.message);
        }
    };

    private detachSocket() {
        this.socket?.removeEventListener("message", this.onSocketMessage);
        this.socket = null;
    }

    // ------------------------------------------------------------------ viewport

    private center(): Point {
        return { x: this.width / 2, y: this.height / 2 };
    }

    private setViewport(next: Viewport) {
        this.viewport = next;
        this.positionEditor(); // the text box follows pan and zoom
        this.callbacks.onViewportChange?.(next);
        this.requestRender();
    }

    private resize = () => {
        const rect = this.canvas.getBoundingClientRect();
        this.width = rect.width || window.innerWidth;
        this.height = rect.height || window.innerHeight;
        this.dpr = window.devicePixelRatio || 1;
        // Back the canvas with real device pixels so lines stay sharp on retina screens.
        this.canvas.width = Math.round(this.width * this.dpr);
        this.canvas.height = Math.round(this.height * this.dpr);
        this.positionEditor();
        this.requestRender();
    };

    // ------------------------------------------------------------------ rendering

    requestRender() {
        if (this.rafId !== null || this.destroyed) return;
        this.rafId = requestAnimationFrame(() => {
            this.rafId = null;
            this.render();
        });
    }

    render() {
        const { ctx, viewport: v, dpr } = this;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = BOARD_COLOR;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        // Everything below is drawn in world coordinates.
        ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.x, dpr * v.y);
        drawGrid(ctx, v, { width: this.width, height: this.height });

        const hiddenId = this.editing?.id; // the text box on screen replaces the saved text while editing
        for (const shape of this.shapeMap.values()) {
            if (shape.id !== hiddenId) drawShape(ctx, shape, v.scale);
        }
        if (this.draft) drawShape(ctx, this.draft, v.scale);
        if (this.preview) this.drawPreview();
    }

    private drawPreview() {
        const { ctx, viewport: v } = this;
        const preview = this.preview!;

        ctx.globalAlpha = 0.9;
        for (const shape of preview) drawShape(ctx, shape, v.scale);
        ctx.globalAlpha = 1;

        // A dashed frame marks it as a not-yet-saved preview.
        const b = boundsOfAll(preview)!;
        const pad = 28;
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = Math.max(1.5, 1.5 / v.scale);
        ctx.setLineDash([8 / v.scale, 6 / v.scale]);
        ctx.strokeRect(b.minX - pad, b.minY - pad, b.maxX - b.minX + pad * 2, b.maxY - b.minY + pad * 2);
        ctx.setLineDash([]);
    }

    // ------------------------------------------------------------------ input

    private attachListeners() {
        const c = this.canvas;
        c.addEventListener("pointerdown", this.onPointerDown);
        c.addEventListener("pointermove", this.onPointerMove);
        c.addEventListener("pointerup", this.onPointerUp);
        c.addEventListener("pointercancel", this.onPointerUp);
        // Must be non-passive so we can stop the browser from zooming/scrolling the page.
        c.addEventListener("wheel", this.onWheel, { passive: false });
        c.addEventListener("mousedown", this.onMouseDown);
        c.addEventListener("dblclick", this.onDoubleClick);
        window.addEventListener("keydown", this.onKeyDown);
        window.addEventListener("keyup", this.onKeyUp);
        window.addEventListener("blur", this.onBlur);
        window.addEventListener("resize", this.resize);
    }

    private eventPoint(e: { clientX: number; clientY: number }): Point {
        const rect = this.canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    private updateCursor() {
        let cursor = "crosshair";
        if (this.mode === "pan") cursor = "grabbing";
        else if (this.tool === "hand" || this.spaceDown) cursor = "grab";
        else if (!this.canDraw()) cursor = "not-allowed";
        else if (this.tool === "text") cursor = "text";
        this.canvas.style.cursor = cursor;
    }

    // Stops the browser's middle-click auto-scroll so middle-drag can pan.
    private onMouseDown = (e: MouseEvent) => {
        if (e.button === 1) e.preventDefault();
    };

    private onPointerDown = (e: PointerEvent) => {
        // Left button / touch / pen draw or pan; middle button pans; right button is ignored.
        if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;

        // Pressing on the canvas while typing saves the text. (With the text tool the same
        // press then goes on to open a new text box; with other tools it just closes the box.)
        if (this.editing) {
            this.commitEdit();
            if (this.tool !== "text") return;
        }

        const p = this.eventPoint(e);
        this.pointers.set(e.pointerId, p);
        try {
            this.canvas.setPointerCapture(e.pointerId);
        } catch {
            /* not supported: dragging outside the canvas just stops tracking */
        }

        if (this.pointers.size === 2) {
            // A second finger turns whatever we were doing into a pinch-zoom + pan.
            this.cancelDraft();
            this.mode = "pinch";
            this.pinchLast = this.pinchState();
            this.updateCursor();
            return;
        }
        if (this.pointers.size > 2) return;

        const wantsPan = e.button === 1 || this.tool === "hand" || this.spaceDown;
        if (wantsPan) {
            this.mode = "pan";
            this.updateCursor();
            e.preventDefault();
            return;
        }

        if (!this.canDraw()) {
            this.callbacks.onNotice?.("You're offline. Drawing is paused until the connection is back.");
            return;
        }

        if (this.tool === "text") {
            // The text box opens when the press ends (see onPointerUp). Opening it now would
            // let the browser's own focus handling for this very click steal focus back.
            this.mode = "text";
            this.textClick = { pointerId: e.pointerId, screen: p };
            e.preventDefault();
            return;
        }

        this.mode = "draw";
        this.dragStart = screenToWorld(this.viewport, p);
        if (this.tool === "pencil") {
            this.draft = {
                type: "pencil",
                points: [{ x: round1(this.dragStart.x), y: round1(this.dragStart.y) }],
            };
            this.requestRender();
        }
    };

    private onPointerMove = (e: PointerEvent) => {
        const previous = this.pointers.get(e.pointerId);
        if (!previous) return; // plain hover: nothing is being dragged

        const p = this.eventPoint(e);
        this.pointers.set(e.pointerId, p);

        if (this.mode === "pinch") {
            this.updatePinch();
        } else if (this.mode === "pan") {
            this.setViewport(panBy(this.viewport, p.x - previous.x, p.y - previous.y));
        } else if (this.mode === "text") {
            const start = this.textClick?.screen;
            if (start && Math.hypot(p.x - start.x, p.y - start.y) > TEXT_CLICK_SLOP_PX) {
                this.textClick = null; // it was a drag, not a click: no text box
            }
        } else if (this.mode === "draw" && this.dragStart) {
            if (this.tool === "pencil") {
                // Coalesced events give every raw sample the browser saw between frames,
                // so fast strokes stay smooth.
                const samples = e.getCoalescedEvents?.() ?? [];
                const events = samples.length > 0 ? samples : [e];
                for (const sample of events) this.extendPencil(this.eventPoint(sample));
            } else if (this.tool === "rect" || this.tool === "circle") {
                this.draft = shapeFromDrag(this.tool, this.dragStart, screenToWorld(this.viewport, p));
            }
            this.requestRender();
        }
    };

    private onPointerUp = (e: PointerEvent) => {
        if (!this.pointers.has(e.pointerId)) return;

        const p = this.eventPoint(e);
        this.pointers.delete(e.pointerId);
        try {
            this.canvas.releasePointerCapture(e.pointerId);
        } catch {
            /* ignore */
        }

        if (this.mode === "draw") {
            if (e.type === "pointerup") this.finishDraw(p);
            else this.cancelDraft(); // pointercancel
        } else if (this.mode === "text") {
            const click = this.textClick;
            this.textClick = null;
            if (click && e.type === "pointerup" && click.pointerId === e.pointerId) {
                const world = screenToWorld(this.viewport, click.screen);
                this.startTextEdit(world, this.hitText(world) ?? undefined);
            }
        }

        // After a pinch the remaining finger does nothing until it is lifted, so it
        // can't accidentally start a stroke right after zooming.
        this.pinchLast = null;
        this.mode = "idle";
        this.dragStart = null;
        this.updateCursor();
    };

    private onDoubleClick = (e: MouseEvent) => {
        if (this.editing || !this.canDraw()) return;
        const world = screenToWorld(this.viewport, this.eventPoint(e));
        const hit = this.hitText(world);
        if (hit) {
            e.preventDefault();
            this.startTextEdit(world, hit);
        }
    };

    private onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const p = this.eventPoint(e);

        if (e.ctrlKey || e.metaKey) {
            // Ctrl/Cmd + scroll, or a trackpad pinch (browsers report it as ctrl + wheel).
            this.zoomBy(wheelZoomFactor(e.deltaY, e.deltaMode), p);
            return;
        }

        // Plain scroll pans (like Excalidraw); trackpads can pan in both axes.
        const unit = e.deltaMode === 1 ? 16 : 1;
        let dx = e.deltaX * unit;
        let dy = e.deltaY * unit;
        if (e.shiftKey && dx === 0) {
            dx = dy; // shift + wheel scrolls sideways
            dy = 0;
        }
        this.setViewport(panBy(this.viewport, -dx, -dy));
    };

    private onKeyDown = (e: KeyboardEvent) => {
        if (e.code === "Space" && !isInteractiveElement(e.target)) {
            e.preventDefault(); // don't scroll the page / click a focused button
            if (!this.spaceDown) {
                this.spaceDown = true;
                this.updateCursor();
            }
        }
        if (e.code === "Escape") {
            this.commitEdit(); // Escape saves the text
            this.cancelDraft();
        }
    };

    private onKeyUp = (e: KeyboardEvent) => {
        if (e.code === "Space" && this.spaceDown) {
            this.spaceDown = false;
            this.updateCursor();
        }
    };

    private onBlur = () => {
        // keyup never fires if the window loses focus while Space is held.
        this.spaceDown = false;
        this.updateCursor();
    };

    // ------------------------------------------------------------------ drawing helpers

    private extendPencil(screenPoint: Point) {
        if (this.draft?.type !== "pencil") return;
        const world = screenToWorld(this.viewport, screenPoint);
        const last = this.draft.points[this.draft.points.length - 1]!;
        const minDistance = PENCIL_MIN_DISTANCE_PX / this.viewport.scale;
        if (Math.hypot(world.x - last.x, world.y - last.y) < minDistance) return;
        this.draft.points.push({ x: round1(world.x), y: round1(world.y) });
    }

    private finishDraw(screenPoint: Point) {
        const start = this.dragStart;

        if (start && this.tool === "pencil") {
            this.extendPencil(screenPoint); // include the exact release position
            if (this.draft?.type === "pencil") {
                const isDot = this.draft.points.length === 1;
                // A plain click on top of some text (e.g. the first click of a double-click
                // that edits it) should not leave a dot on the text.
                if (!(isDot && this.hitText(start))) this.commit(this.draft);
            }
        } else if (start && (this.tool === "rect" || this.tool === "circle")) {
            const end = screenToWorld(this.viewport, screenPoint);
            const dragPx = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y)) * this.viewport.scale;
            if (dragPx >= MIN_DRAG_PX) {
                this.commit(shapeFromDrag(this.tool, start, end)); // shorter drags are just clicks
            }
        }

        this.draft = null;
        this.requestRender();
    }

    private cancelDraft() {
        if (this.draft || this.mode === "draw" || this.mode === "text") {
            this.draft = null;
            this.dragStart = null;
            this.textClick = null;
            if (this.mode === "draw" || this.mode === "text") this.mode = "idle";
            this.requestRender();
        }
    }

    // ------------------------------------------------------------------ text

    /** The top-most text shape under a world point, if any. */
    private hitText(world: Point): TextShape | null {
        const pad = TEXT_HIT_PADDING_PX / this.viewport.scale;
        const all = this.shapes;
        for (let i = all.length - 1; i >= 0; i--) {
            const s = all[i]!;
            if (s.type !== "text") continue;
            const box = measureTextBox(this.ctx, s);
            if (
                world.x >= box.x - pad && world.x <= box.x + box.width + pad &&
                world.y >= box.y - pad && world.y <= box.y + box.height + pad
            ) {
                return s;
            }
        }
        return null;
    }

    /** Open the text box: at `world` for new text, or on top of `existing` text to edit it. */
    private startTextEdit(world: Point, existing?: TextShape) {
        this.commitEdit();

        const style: TextStyle = existing
            ? { fontSize: existing.fontSize, color: existing.color, bold: existing.bold, align: existing.align }
            : { ...this.textStyle };
        this.textStyle = style;

        // New text is placed so the click lands in the middle of its first line.
        const x = existing ? existing.x : round1(world.x);
        const y = existing ? existing.y : round1(world.y - (style.fontSize * LINE_HEIGHT) / 2);

        const el = document.createElement("textarea");
        el.setAttribute("aria-label", "Text");
        el.setAttribute("data-text-editor", "true");
        el.spellcheck = false;
        el.wrap = "off";
        el.rows = 1;
        el.maxLength = MAX_TEXT_LENGTH;
        el.value = existing?.text ?? "";
        Object.assign(el.style, {
            position: "absolute",
            margin: "0",
            padding: "0",
            border: "0",
            outline: `1px dashed ${ACCENT}`,
            outlineOffset: "4px",
            background: "transparent",
            resize: "none",
            overflow: "hidden",
            whiteSpace: "pre",
            fontFamily: FONT_FAMILY,
            lineHeight: String(LINE_HEIGHT),
            boxSizing: "content-box",
            zIndex: "5",
        } satisfies Partial<CSSStyleDeclaration>);

        el.addEventListener("input", this.onEditorInput);
        el.addEventListener("keydown", this.onEditorKeyDown);
        el.addEventListener("blur", this.onEditorBlur);
        el.addEventListener("wheel", this.onWheel, { passive: false }); // keep pan/zoom working over the box

        this.editing = { id: existing?.id ?? makeId(), x, y, style, original: existing ?? null, el };
        (this.canvas.parentElement ?? document.body).appendChild(el);

        this.positionEditor();
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);

        this.callbacks.onTextEditChange?.({ style, editing: true });
        this.requestRender(); // hides the saved copy underneath
    }

    private onEditorInput = () => this.positionEditor();

    private onEditorKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
            e.preventDefault();
            this.commitEdit();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
            e.preventDefault();
            this.setTextStyle({ bold: !this.getTextStyle().bold });
        }
    };

    private onEditorBlur = (e: FocusEvent) => {
        // Clicking the text toolbar (font size, colour...) moves focus there; that is not "clicking outside".
        const next = e.relatedTarget;
        if (next instanceof HTMLElement && next.closest("[data-keep-text-editing]")) return;
        this.commitEdit();
    };

    /** Keeps the HTML text box exactly over the text, at the current pan and zoom. */
    private positionEditor() {
        const ed = this.editing;
        if (!ed) return;
        const { el, style } = ed;
        const scale = this.viewport.scale;
        const screen = worldToScreen(this.viewport, { x: ed.x, y: ed.y });
        const fontPx = style.fontSize * scale;

        el.style.left = `${screen.x}px`;
        el.style.top = `${screen.y}px`;
        el.style.fontSize = `${fontPx}px`;
        el.style.fontWeight = style.bold ? "700" : "400";
        el.style.color = style.color;
        el.style.caretColor = style.color;
        el.style.textAlign = style.align;

        // Fit the box to its text: measure the natural width first, then set it.
        el.style.width = "1px";
        const width = Math.max(el.scrollWidth, fontPx * 0.6);
        el.style.width = `${Math.ceil(width + fontPx * 0.2)}px`;
        el.style.height = `${el.value.split("\n").length * fontPx * LINE_HEIGHT}px`;
    }

    /** Close the text box and save what was typed (also used for Escape / clicking outside). */
    private commitEdit() {
        const ed = this.editing;
        if (!ed) return;
        this.editing = null; // first, because removing the box fires a blur that calls this again

        const text = ed.el.value.replace(/\r/g, "").replace(/\s+$/, "").slice(0, MAX_TEXT_LENGTH);
        ed.el.remove();

        const before = ed.original;
        const style = ed.style;
        let next: TextShape | null = null;

        if (before) {
            const changed =
                text !== before.text ||
                style.fontSize !== before.fontSize ||
                style.color !== before.color ||
                style.bold !== before.bold ||
                style.align !== before.align;
            // Emptying an existing text deletes it (saved as an empty text shape).
            if (changed) next = { ...before, text, ...style };
        } else if (text !== "") {
            next = { id: ed.id, type: "text", x: ed.x, y: ed.y, text, ...style };
        }

        if (next) this.commit(next);

        this.callbacks.onTextEditChange?.({ style: this.textStyle, editing: false });
        this.requestRender();
    }

    // ------------------------------------------------------------------ pinch

    private pinchState(): { distance: number; center: Point } | null {
        const [a, b] = [...this.pointers.values()];
        if (!a || !b) return null;
        return {
            distance: Math.hypot(b.x - a.x, b.y - a.y),
            center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        };
    }

    private updatePinch() {
        const now = this.pinchState();
        const last = this.pinchLast;
        if (!now || !last || last.distance === 0) return;

        // Zoom around the midpoint of the two fingers, then follow the midpoint (two-finger pan).
        let next = zoomAt(this.viewport, last.center, this.viewport.scale * (now.distance / last.distance));
        next = panBy(next, now.center.x - last.center.x, now.center.y - last.center.y);
        this.pinchLast = now;
        this.setViewport(next);
    }
}
