// Renders the real React components in a fake browser and clicks through them.
import test from "node:test";
// The fake browser must exist before React is loaded (React inspects the DOM when it is first imported).
import { api, assert, tick, w } from "./helpers.mts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { TextPanel } from "../components/TextPanel.tsx";
import { AiPanel } from "../components/AiPanel.tsx";
import { DEFAULT_TEXT_STYLE } from "../draw/text.ts";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
w.HTMLCanvasElement.prototype.getContext = () => null; // jsdom has no canvas; the app then falls back to estimated text widths
const Event = w.MouseEvent;

async function mount(el: any) {
    const host = w.document.createElement("div");
    w.document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(el));
    return { host, unmount: () => act(async () => root.unmount()), rerender: (e: any) => act(async () => root.render(e)) };
}
const $ = (host: Element, sel: string) => host.querySelector(sel) as HTMLElement | null;
const byLabel = (host: Element, label: string) => $(host, `[aria-label="${label}"]`)!;
const byText = (host: Element, text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLElement;
const click = (el: Element) => act(async () => void el.dispatchEvent(new Event("click", { bubbles: true, cancelable: true })));
const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
    act(async () => {
        const proto = el instanceof w.HTMLTextAreaElement ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
        el.dispatchEvent(new w.Event("input", { bubbles: true }));
    });

// ------------------------------------------------------------------ text options
test("TextPanel: every control reports the right change", async () => {
    const changes: any[] = [];
    const { host, unmount } = await mount(createElement(TextPanel, { style: DEFAULT_TEXT_STYLE, editing: false, onChange: (c: any) => changes.push(c) }));

    await click(byLabel(host, "Small text (16px)"));
    await click(byLabel(host, "Large text (36px)"));
    await click(byLabel(host, "Bold"));
    await click(byLabel(host, "Align center"));
    await click(byLabel(host, "Align right"));
    await click(byLabel(host, "Pink"));
    assert.deepEqual(changes, [{ fontSize: 16 }, { fontSize: 36 }, { bold: true }, { align: "center" }, { align: "right" }, { color: "#f78fb3" }]);
    await unmount();
});
test("TextPanel: the current style is shown as selected", async () => {
    const { host, unmount } = await mount(createElement(TextPanel, { style: { fontSize: 36, color: "#7ec8e3", bold: true, align: "center" }, editing: true, onChange: () => {} }));
    const pressed = (l: string) => byLabel(host, l).getAttribute("aria-pressed");
    assert.equal(pressed("Large text (36px)"), "true");
    assert.equal(pressed("Small text (16px)"), "false");
    assert.equal(pressed("Bold"), "true");
    assert.equal(pressed("Align center"), "true");
    assert.equal(pressed("Align left"), "false");
    assert.equal(pressed("Blue"), "true");
    assert.equal(pressed("Pink"), "false");
    assert.equal(($(host, "input[type=number]") as HTMLInputElement).value, "36");
    assert.match(host.textContent!, /Esc/, "tells you how to save while editing");
    await unmount();
});
test("TextPanel: custom size accepts only sensible numbers, typed freely", async () => {
    const changes: any[] = [];
    const { host, unmount } = await mount(createElement(TextPanel, { style: DEFAULT_TEXT_STYLE, editing: true, onChange: (c: any) => changes.push(c) }));
    const input = $(host, "input[type=number]") as HTMLInputElement;
    await setValue(input, "1"); // on the way to typing 12: not valid yet, must not apply (or clamp the field)
    assert.deepEqual(changes, []);
    assert.equal(input.value, "1", "the field isn't rewritten under your fingers");
    await setValue(input, "12");
    await setValue(input, "250"); // too big
    await setValue(input, "abc");
    await setValue(input, "64");
    assert.deepEqual(changes, [{ fontSize: 12 }, { fontSize: 64 }]);
    await unmount();
});
test("TextPanel: it is marked so that using it doesn't count as 'clicking outside', and clicks don't steal focus", async () => {
    const { host, unmount } = await mount(createElement(TextPanel, { style: DEFAULT_TEXT_STYLE, editing: true, onChange: () => {} }));
    assert.equal($(host, "[data-keep-text-editing]")!.getAttribute("data-keep-text-editing"), "true");
    const down = new Event("mousedown", { bubbles: true, cancelable: true });
    byLabel(host, "Bold").dispatchEvent(down);
    assert.equal(down.defaultPrevented, true, "mousedown on a button is cancelled so the text box keeps focus");
    await unmount();
});

// ------------------------------------------------------------------ AI panel
const diagramReply = {
    direction: "TB",
    nodes: [{ id: "n1", label: "Start", type: "start" }, { id: "n2", label: "Work", type: "process" }, { id: "n3", label: "Done", type: "end" }],
    edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n3" }],
};
function fakeGame() {
    const calls: string[] = [];
    return {
        calls,
        previewed: [] as any[][],
        previewDiagram(s: any[]) { this.previewed.push(s); calls.push("preview"); },
        commitPreview() { calls.push("commit"); return this.previewed.at(-1)?.length ?? 0; },
        clearPreview() { calls.push("clear"); },
    };
}
let requests: any[] = [];
const answer = (status: number, body: unknown, delay = 0) => {
    requests = [];
    api.defaults.adapter = async (config: any) => {
        requests.push(JSON.parse(config.data));
        await new Promise((r) => setTimeout(r, delay));
        if (status >= 400) { const e: any = new Error("x"); e.isAxiosError = true; e.response = { status, data: body }; throw e; }
        return { data: body, status, statusText: "OK", headers: {}, config };
    };
};
const mountAi = (game: any, extra: Record<string, unknown> = {}) => {
    const onClose = () => ((onClose as any).n = ((onClose as any).n ?? 0) + 1);
    return mount(createElement(AiPanel, { getGame: () => game, online: true, onClose, ...extra })).then((m) => ({ ...m, onClose: onClose as any }));
};

test("AiPanel: Generate needs a real description; examples fill the box", async () => {
    const game = fakeGame();
    const { host, unmount } = await mountAi(game);
    const generate = byText(host, "Generate") as HTMLButtonElement;
    assert.equal(generate.disabled, true);
    await setValue($(host, "textarea") as HTMLTextAreaElement, "hey");
    assert.equal(generate.disabled, true);
    await setValue($(host, "textarea") as HTMLTextAreaElement, "");
    await click(host.querySelectorAll("button[type=button]")[1]!.parentElement!.querySelector("button.rounded-full")!);
    assert.ok(($(host, "textarea") as HTMLTextAreaElement).value.length > 20, "an example was inserted");
    assert.equal(generate.disabled, false);
    await unmount();
});
test("AiPanel: describe -> preview -> add to board", async () => {
    answer(200, { diagram: diagramReply });
    const game = fakeGame();
    const { host, unmount, onClose } = await mountAi(game);
    await setValue($(host, "textarea") as HTMLTextAreaElement, "a simple three step flow");
    await click(byText(host, "Generate"));
    await act(async () => void (await tick(50)));

    assert.deepEqual(requests, [{ prompt: "a simple three step flow" }]);
    assert.deepEqual(game.calls, ["preview"], "shown on the canvas, nothing saved");
    assert.ok(game.previewed[0]!.length >= 3 + 2, "outlines, labels and arrows were laid out");
    assert.match(host.textContent!, /Preview only/);
    assert.equal($(host, "textarea"), null, "the prompt box is out of the way so you can see the canvas");

    await click(byText(host, "Add to board"));
    assert.deepEqual(game.calls, ["preview", "commit"]);
    assert.equal(onClose.n, 1);
    await unmount();
    assert.ok(game.calls.at(-1) === "clear", "an unsaved preview is always cleaned up on close");
});
test("AiPanel: discard returns to the prompt and keeps what you typed", async () => {
    answer(200, { diagram: diagramReply });
    const game = fakeGame();
    const { host, unmount } = await mountAi(game);
    await setValue($(host, "textarea") as HTMLTextAreaElement, "keep this text");
    await click(byText(host, "Generate"));
    await act(async () => void (await tick(50)));
    await click(byText(host, "Discard"));
    assert.equal(game.calls.at(-1), "clear");
    assert.equal(($(host, "textarea") as HTMLTextAreaElement).value, "keep this text");
    await unmount();
});
test("AiPanel: server and AI errors are shown to the person, and they can try again", async () => {
    for (const [status, message] of [[429, "You've reached the limit of 8 AI diagrams per 10 minutes."], [503, "AI diagrams aren't set up on this server yet."], [502, "The AI service is temporarily unavailable."]] as const) {
        answer(status, { message });
        const game = fakeGame();
        const { host, unmount } = await mountAi(game);
        await setValue($(host, "textarea") as HTMLTextAreaElement, "some process to draw");
        await click(byText(host, "Generate"));
        await act(async () => void (await tick(40)));
        assert.equal($(host, "[role=alert]")!.textContent, message);
        assert.deepEqual(game.calls, []);
        assert.equal((byText(host, "Generate") as HTMLButtonElement).disabled, false, "can retry");
        await unmount();
    }
});
test("AiPanel: a garbage answer from the server is reported, not drawn", async () => {
    answer(200, { diagram: { nodes: "nope" } });
    const game = fakeGame();
    const { host, unmount } = await mountAi(game);
    await setValue($(host, "textarea") as HTMLTextAreaElement, "some process to draw");
    await click(byText(host, "Generate"));
    await act(async () => void (await tick(40)));
    assert.ok($(host, "[role=alert]"));
    assert.deepEqual(game.calls, []);
    await unmount();
});
test("AiPanel: shows progress while waiting, and closing the panel ignores a late answer", async () => {
    answer(200, { diagram: diagramReply }, 120);
    const game = fakeGame();
    const { host, unmount } = await mountAi(game);
    await setValue($(host, "textarea") as HTMLTextAreaElement, "slow request please");
    await click(byText(host, "Generate…") ?? byText(host, "Generate"));
    assert.match(host.textContent!, /Generating/);
    assert.equal(($(host, "textarea") as HTMLTextAreaElement).disabled, true);
    await unmount(); // user closes the panel while the AI is thinking
    await tick(200);
    assert.equal(game.calls.includes("preview"), false, "no surprise diagram appears after closing");
});
test("AiPanel: offline you can still preview, but Add to board is disabled until reconnected", async () => {
    answer(200, { diagram: diagramReply });
    const game = fakeGame();
    const { host, unmount, rerender, onClose } = await mountAi(game, { online: false });
    await setValue($(host, "textarea") as HTMLTextAreaElement, "a simple three step flow");
    await click(byText(host, "Generate"));
    await act(async () => void (await tick(50)));
    const add = byText(host, "Add to board") as HTMLButtonElement;
    assert.equal(add.disabled, true);
    await rerender(createElement(AiPanel, { getGame: () => game, online: true, onClose }));
    assert.equal((byText(host, "Add to board") as HTMLButtonElement).disabled, false);
    await unmount();
});
test("AiPanel: Escape closes it; Ctrl+Enter generates", async () => {
    answer(200, { diagram: diagramReply });
    const game = fakeGame();
    const { host, unmount, onClose } = await mountAi(game);
    const ta = $(host, "textarea") as HTMLTextAreaElement;
    await setValue(ta, "generate with the keyboard");
    await act(async () => void ta.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })));
    await act(async () => void (await tick(50)));
    assert.equal(requests.length, 1);
    await click(byText(host, "Discard"));
    await act(async () => void $(host, "[role=dialog]")!.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    assert.equal(onClose.n, 1);
    await unmount();
});
