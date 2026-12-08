import { getExistingShapes } from "./http";
import { BOARD_COLOR, drawGrid, drawShape } from "./render";
import { boundsOfAll, makeId, parseShapeMessage, round1, shapeFromDrag } from "./shapes";
import { Point, Shape, Tool, Viewport } from "./types";
import {
    ZOOM_STEP,
    fitBounds,
    panBy,
    screenToWorld,
    wheelZoomFactor,
    zoomAt,
} from "./viewport";

export type GameCallbacks = {
    /** Called whenever the pan/zoom changes (used for the zoom % in the UI). */
    onViewportChange?: (viewport: Viewport) => void;
    /** Something the user should be told about (not connected, load failed...). */
    onNotice?: (message: string) => void;
    /** The saved token was rejected: send the user back to sign in. */
    onUnauthorized?: () => void;
};

type Mode = "idle" | "pan" | "draw" | "pinch";

const WS_OPEN = 1;
// A drag shorter than this (in screen pixels) is treated as a click, not a shape.
const MIN_DRAG_PX = 3;
// Pencil samples closer than this (in screen pixels) are dropped to keep strokes small.
const PENCIL_MIN_DISTANCE_PX = 1.5;

function isInteractiveElement(target: EventTarget | null) {
    return (
        target instanceof HTMLElement &&
        !!target.closest("button, a, input, textarea, select, [contenteditable='true']")
    );
}

export class Game {
    private canvas: HTMLCanvasElement;
    private ctx: CanvasRenderingContext2D;
    private roomId: string;
    private socket: WebSocket | null = null;
    private callbacks: GameCallbacks;

    private shapes: Shape[] = [];
    private knownIds = new Set<string>();
    private draft: Shape | null = null;

    private tool: Tool;
    private viewport: Viewport = { x: 0, y: 0, scale: 1 };
    private width = 0;
    private height = 0;
    private dpr = 1;

    private mode: Mode = "idle";
    private pointers = new Map<number, Point>(); // active pointers, screen coordinates
    private dragStart: Point | null = null; // world coordinates
    private pinchLast: { distance: number; center: Point } | null = null;
    private spaceDown = false;

    private loaded = false;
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

    // ------------------------------------------------------------------ public API

    destroy() {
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
        window.removeEventListener("keydown", this.onKeyDown);
        window.removeEventListener("keyup", this.onKeyUp);
        window.removeEventListener("blur", this.onBlur);
        window.removeEventListener("resize", this.resize);
    }

    setTool(tool: Tool) {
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

    // ------------------------------------------------------------------ data

    private async loadHistory() {
        try {
            const fetched = await getExistingShapes(this.roomId);
            if (this.destroyed) return;

            // Keep shapes that arrived over the socket / were drawn locally but are
            // not in the fetched list (yet), then dedupe by id.
            const fetchedIds = new Set(fetched.map((s) => s.id));
            const extra = this.shapes.filter((s) => s.id && !fetchedIds.has(s.id));
            this.shapes = [...fetched, ...extra];
            this.knownIds = new Set(this.shapes.map((s) => s.id).filter((id): id is string => !!id));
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
        }
    }

    private addShape(shape: Shape) {
        if (shape.id) {
            if (this.knownIds.has(shape.id)) return;
            this.knownIds.add(shape.id);
        }
        this.shapes.push(shape);
        this.requestRender();
    }

    private canDraw() {
        return this.socket !== null && this.socket.readyState === WS_OPEN;
    }

    private commit(shape: Shape) {
        if (!this.canDraw()) {
            this.callbacks.onNotice?.("You're offline, so that shape wasn't saved. Reconnecting...");
            return;
        }
        const saved: Shape = { ...shape, id: makeId() };
        this.addShape(saved);
        this.socket!.send(
            JSON.stringify({
                type: "chat",
                message: JSON.stringify({ shape: saved }),
                roomId: this.roomId,
            })
        );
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
            if (shape) this.addShape(shape);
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

        for (const shape of this.shapes) drawShape(ctx, shape, v.scale);
        if (this.draft) drawShape(ctx, this.draft, v.scale);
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
        this.canvas.style.cursor = cursor;
    }

    // Stops the browser's middle-click auto-scroll so middle-drag can pan.
    private onMouseDown = (e: MouseEvent) => {
        if (e.button === 1) e.preventDefault();
    };

    private onPointerDown = (e: PointerEvent) => {
        // Left button / touch / pen draw or pan; middle button pans; right button is ignored.
        if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;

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
        }

        // After a pinch the remaining finger does nothing until it is lifted, so it
        // can't accidentally start a stroke right after zooming.
        this.pinchLast = null;
        this.mode = "idle";
        this.dragStart = null;
        this.updateCursor();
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
        if (e.code === "Escape") this.cancelDraft();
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
                this.commit(this.draft); // a single point is drawn as a dot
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
        if (this.draft || this.mode === "draw") {
            this.draft = null;
            this.dragStart = null;
            if (this.mode === "draw") this.mode = "idle";
            this.requestRender();
        }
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
