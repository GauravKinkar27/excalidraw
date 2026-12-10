// Shared test setup: a fake browser (jsdom), a fake WebSocket, and a canvas that records what is drawn.
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true, url: "http://localhost/" });
export const w = dom.window as any;
Object.assign(globalThis, {
    window: w,
    document: w.document,
    HTMLElement: w.HTMLElement,
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
    localStorage: w.localStorage,
});
w.devicePixelRatio = 2;

export class FakeSocket {
    readyState = 1;
    sent: any[] = [];
    listeners = new Set<(e: any) => void>();
    send(d: string) {
        this.sent.push(JSON.parse(d));
    }
    addEventListener(_t: string, fn: any) {
        this.listeners.add(fn);
    }
    removeEventListener(_t: string, fn: any) {
        this.listeners.delete(fn);
    }
    emit(obj: unknown) {
        for (const l of [...this.listeners]) l({ data: JSON.stringify(obj) });
    }
    /** The shape inside the n-th chat message this client sent. */
    shape(n = -1) {
        const msg = n < 0 ? this.sent[this.sent.length + n] : this.sent[n];
        return JSON.parse(msg.message).shape;
    }
}

export const { Game } = await import("../draw/Game.ts");
export const { api } = await import("../lib/api.ts");
export const V = await import("../draw/viewport.ts");
export const S = await import("../draw/shapes.ts");

let history: any[] = [];
let historyStatus = 200;
export const setHistory = (rows: any[]) => {
    history = rows;
};
export const setHistoryStatus = (n: number) => {
    historyStatus = n;
};
export const row = (id: number, shape: unknown) => ({ id, message: JSON.stringify({ shape }) });

// The real app talks to the backend with axios; tests answer from memory instead.
api.defaults.adapter = async (config: any) => {
    if (historyStatus !== 200) {
        const err: any = new Error("request failed");
        err.isAxiosError = true;
        err.response = { status: historyStatus };
        throw err;
    }
    return { data: { messages: history }, status: 200, statusText: "OK", headers: {}, config };
};

export const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

export type TextDraw = { text: string; x: number; y: number; fillStyle: string; font: string; textAlign: string };

export function setup(opts: { socket?: any; tool?: any; notices?: string[]; unauth?: () => void } = {}) {
    const canvas = w.document.createElement("canvas") as HTMLCanvasElement;
    w.document.body.appendChild(canvas);
    (canvas as any).getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800 });

    const calls: any[] = [];
    const texts: TextDraw[] = [];
    const state: any = {};
    const ctx: any = new Proxy(
        {},
        {
            get: (_t, name: string) => {
                if (name === "measureText") {
                    // Deterministic stand-in for real font metrics: 0.5em per character.
                    return (text: string) => ({ width: text.length * parseFloat(/([\d.]+)px/.exec(state.font ?? "")?.[1] ?? "10") * 0.5 });
                }
                if (name in state) return state[name];
                return (...a: any[]) => {
                    calls.push([name, ...a]);
                    if (name === "fillText") {
                        texts.push({ text: a[0], x: a[1], y: a[2], fillStyle: state.fillStyle, font: state.font, textAlign: state.textAlign });
                    }
                };
            },
            set: (_t, name: string, v) => {
                state[name] = v;
                return true;
            },
        }
    );
    (canvas as any).getContext = () => ctx;

    const viewports: any[] = [];
    const socket = opts.socket === undefined ? new FakeSocket() : opts.socket;
    const game: any = new Game(
        canvas,
        "7",
        {
            onViewportChange: (v: any) => viewports.push(v),
            onNotice: (m: string) => opts.notices?.push(m),
            onUnauthorized: opts.unauth,
        },
        { tool: opts.tool ?? "pencil", socket }
    );
    return { canvas, game, socket, calls, texts, viewports, state };
}

export function ptr(canvas: any, type: string, x: number, y: number, o: any = {}) {
    const ev: any = new w.MouseEvent(type, { clientX: x, clientY: y, button: o.button ?? 0, bubbles: true, cancelable: true });
    Object.defineProperty(ev, "pointerId", { value: o.id ?? 1 });
    Object.defineProperty(ev, "pointerType", { value: o.type ?? "mouse" });
    canvas.dispatchEvent(ev);
    return ev;
}

export const click = (canvas: any, x: number, y: number) => {
    ptr(canvas, "pointerdown", x, y);
    ptr(canvas, "pointerup", x, y);
};

export const wheel = (canvas: any, x: number, y: number, o: any) =>
    canvas.dispatchEvent(new w.WheelEvent("wheel", { clientX: x, clientY: y, cancelable: true, bubbles: true, ...o }));

export const key = (type: string, code: string) =>
    w.dispatchEvent(new w.KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));

export const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not close to ${b}`);

// ---- text editor helpers
export const editor = (): HTMLTextAreaElement | null => w.document.querySelector("textarea[data-text-editor]");

export function type(text: string) {
    const ta = editor();
    assert.ok(ta, "a text box should be open");
    ta.value = text;
    ta.dispatchEvent(new w.Event("input", { bubbles: true }));
}

export const pressInEditor = (k: string, o: any = {}) =>
    editor()!.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));

export { assert };
