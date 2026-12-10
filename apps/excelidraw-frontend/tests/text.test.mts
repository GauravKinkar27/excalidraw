import test from "node:test";
import { FakeSocket, S, assert, click, editor, key, near, ptr, pressInEditor, row, setHistory, setup, tick, type, w } from "./helpers.mts";

const textShape = (over: Record<string, unknown> = {}) => ({
    type: "text", id: "t1", x: 100, y: 100, text: "Hello", fontSize: 24, color: "#f0ede6", bold: false, align: "left", ...over,
});

// ---- 1-5: placing and writing text
test("TEXT 1-4: click with the text tool opens an editable box right where you clicked", async () => {
    const { canvas, socket } = setup({ tool: "text" });
    await tick();
    assert.equal(editor(), null);
    click(canvas, 300, 200);
    const ta = editor();
    assert.ok(ta, "a text box appears");
    assert.equal(ta.style.left, "300px");
    assert.equal(ta.style.top, `${200 - 15}px`); // the click lands in the middle of the first line
    assert.equal(w.document.activeElement, ta, "it is focused so you can type straight away");
    assert.equal(socket.sent.length, 0, "nothing is saved until you finish");
});
test("TEXT 5: multiple lines and paragraphs are kept", async () => {
    const { canvas, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 50, 50);
    type("First line\nSecond line\n\nNew paragraph");
    pressInEditor("Escape");
    assert.equal(socket.shape().text, "First line\nSecond line\n\nNew paragraph");
});
test("TEXT 5: a drag with the text tool does not open a box (so panning-by-mistake doesn't litter the board)", async () => {
    const { canvas } = setup({ tool: "text" });
    await tick();
    ptr(canvas, "pointerdown", 10, 10);
    ptr(canvas, "pointermove", 80, 80);
    ptr(canvas, "pointerup", 80, 80);
    assert.equal(editor(), null);
});

// ---- 6: style
test("TEXT 6: defaults are medium, chalk white, normal weight, left aligned", async () => {
    const { canvas, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 10, 10);
    type("x");
    pressInEditor("Escape");
    const s = socket.shape();
    assert.deepEqual([s.fontSize, s.color, s.bold, s.align], [24, "#f0ede6", false, "left"]);
});
test("TEXT 6: size, colour, weight and alignment change the open box immediately and are saved", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 10, 10);
    type("Styled");
    game.setTextStyle({ fontSize: 36, color: "#f78fb3", bold: true, align: "center" });
    const ta = editor()!;
    assert.equal(ta.style.fontSize, "36px");
    assert.equal(ta.style.fontWeight, "700");
    assert.equal(ta.style.textAlign, "center");
    assert.equal(ta.style.color, "rgb(247, 143, 179)");
    pressInEditor("Escape");
    const s = socket.shape();
    assert.deepEqual([s.fontSize, s.color, s.bold, s.align], [36, "#f78fb3", true, "center"]);
});
test("TEXT 6: custom sizes are clamped and unsafe colours are rejected", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 10, 10);
    type("x");
    game.setTextStyle({ fontSize: 5000 });
    assert.equal(game.getTextStyle().fontSize, 200);
    game.setTextStyle({ fontSize: 2 });
    assert.equal(game.getTextStyle().fontSize, 8);
    game.setTextStyle({ fontSize: 17.6 });
    assert.equal(game.getTextStyle().fontSize, 18);
    game.setTextStyle({ color: "red; background:url(x)" });
    game.setTextStyle({ color: "javascript:alert(1)" });
    assert.equal(game.getTextStyle().color, "#f0ede6");
    pressInEditor("Escape");
    assert.equal(socket.shape().fontSize, 18);
});
test("TEXT 6: the last style is remembered for the next text; Ctrl+B toggles bold", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 10, 10);
    type("one");
    game.setTextStyle({ fontSize: 16, color: "#7ec8e3" });
    pressInEditor("b", { ctrlKey: true });
    pressInEditor("Escape");
    click(canvas, 10, 200);
    type("two");
    pressInEditor("Escape");
    const s = socket.shape();
    assert.deepEqual([s.fontSize, s.color, s.bold], [16, "#7ec8e3", true]);
});

// ---- 7: saving
test("TEXT 7: Escape saves", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 100, 100);
    type("saved by escape");
    pressInEditor("Escape");
    assert.equal(editor(), null, "the box closes");
    assert.equal(socket.sent.length, 1);
    assert.equal(game.shapes[0].text, "saved by escape");
});
test("TEXT 7: clicking outside saves (and, with the text tool, starts the next text there)", async () => {
    const { canvas, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 100, 100);
    type("first");
    click(canvas, 400, 400);
    assert.equal(socket.sent.length, 1);
    assert.equal(socket.shape().text, "first");
    assert.ok(editor(), "a new box opened at the second click");
    assert.equal(editor()!.style.left, "400px");
});
test("TEXT 7: clicking outside with another tool just saves; switching tools saves too", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 100, 100);
    type("a");
    game.setTool("pencil");
    assert.equal(socket.sent.length, 1);
    assert.equal(editor(), null);
    game.setTool("text");
    click(canvas, 100, 300);
    type("b");
    ptr(canvas, "pointerdown", 500, 500); // pointerdown on the canvas while typing, then draw something else
    assert.equal(socket.sent.length, 2);
});
test("TEXT 7: blur saves, but moving focus into the text toolbar does not close the box", async () => {
    const { canvas, socket } = setup({ tool: "text" });
    await tick();
    const bar = w.document.createElement("div");
    bar.setAttribute("data-keep-text-editing", "true");
    const btn = w.document.createElement("button");
    bar.appendChild(btn);
    w.document.body.appendChild(bar);

    click(canvas, 100, 100);
    type("hello");
    editor()!.dispatchEvent(new w.FocusEvent("blur", { relatedTarget: btn }));
    assert.ok(editor(), "still editing after using the toolbar");
    assert.equal(socket.sent.length, 0);
    editor()!.dispatchEvent(new w.FocusEvent("blur", { relatedTarget: null }));
    assert.equal(editor(), null);
    assert.equal(socket.shape().text, "hello");
    bar.remove();
});
test("TEXT 7: empty text is never saved; leaving the page keeps half-typed text", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 100, 100);
    type("   \n  ");
    pressInEditor("Escape");
    assert.equal(socket.sent.length, 0);
    click(canvas, 100, 100);
    type("unfinished");
    game.destroy(); // e.g. navigating away
    assert.equal(socket.shape().text, "unfinished");
});

// ---- 8: collaboration
test("TEXT 8: text shows up for other users straight away, and edits and deletes follow", async () => {
    const { game, socket } = setup();
    await tick();
    socket.emit({ type: "chat", roomId: "7", message: JSON.stringify({ shape: textShape() }) });
    assert.equal(game.shapes.length, 1);
    socket.emit({ type: "chat", roomId: "7", message: JSON.stringify({ shape: textShape({ text: "Hello, edited", bold: true }) }) });
    assert.equal(game.shapes.length, 1, "same id replaces, it doesn't add");
    assert.equal(game.shapes[0].text, "Hello, edited");
    socket.emit({ type: "chat", roomId: "7", message: JSON.stringify({ shape: textShape({ text: "" }) }) });
    assert.equal(game.shapes.length, 0, "emptied text means deleted");
});
test("TEXT 8: what we send is exactly what the server stores and relays (and passes validation)", async () => {
    const { canvas, socket } = setup({ tool: "text" });
    await tick();
    click(canvas, 100, 100);
    type("hi");
    pressInEditor("Escape");
    const msg = socket.sent[0];
    assert.equal(msg.type, "chat");
    assert.equal(msg.roomId, "7");
    assert.ok(S.isShape(JSON.parse(msg.message).shape));
});

// ---- 9: persistence
test("TEXT 9: after a refresh the latest version of each text is shown, in its original stacking position", async () => {
    setHistory([
        row(1, textShape({ id: "a", text: "A v1" })),
        row(2, { type: "rect", x: 0, y: 0, width: 10, height: 10, id: "r" }),
        row(3, textShape({ id: "b", text: "B v1", x: 300 })),
        row(4, textShape({ id: "a", text: "A v2" })), // edited later
        row(5, textShape({ id: "b", text: "" })), // deleted later
    ]);
    const { game } = setup();
    await tick();
    assert.deepEqual(game.shapes.map((s: any) => [s.id, s.text ?? null]), [["a", "A v2"], ["r", null]]);
    setHistory([]);
});
test("TEXT 9: foldShapes", () => {
    const folded = S.foldShapes([textShape({ id: "x", text: "1" }), textShape({ id: "y", text: "y" }), textShape({ id: "x", text: "2" })]);
    assert.deepEqual(folded.map((s: any) => s.text), ["2", "y"]);
});

// ---- 10: pan & zoom
test("TEXT 10: text is stored in world coordinates (pan)", async () => {
    const { canvas, game, socket } = setup({ tool: "hand" });
    await tick();
    ptr(canvas, "pointerdown", 0, 0);
    ptr(canvas, "pointermove", 100, 50);
    ptr(canvas, "pointerup", 100, 50);
    game.setTool("text");
    click(canvas, 300, 250);
    type("moved");
    pressInEditor("Escape");
    const s = socket.shape();
    assert.deepEqual([s.x, s.y], [200, 200 - 15]);
});
test("TEXT 10: text scales with zoom, and the open box follows pan and zoom", async () => {
    const { canvas, game, texts } = setup({ tool: "text" });
    await tick();
    click(canvas, 100, 100);
    type("zoom me");
    const ta = editor()!;
    assert.equal(ta.style.fontSize, "24px");
    game.zoomBy(2, { x: 0, y: 0 });
    assert.equal(ta.style.fontSize, "48px");
    assert.equal(ta.style.left, "200px");
    pressInEditor("Escape");

    game.resetZoom();
    game.zoomBy(2, { x: 0, y: 0 });
    texts.length = 0;
    game.render();
    assert.ok(texts.some((t) => t.text === "zoom me"));
});
test("TEXT 10: zoomed in far (size stays crisp: drawn as vector text, not a bitmap)", async () => {
    const { game, texts, calls } = setup();
    await tick();
    game.shapeMap.set("t", textShape());
    game.zoomBy(8, { x: 0, y: 0 });
    calls.length = 0;
    game.render();
    const set = calls.filter((c) => c[0] === "setTransform").at(-1);
    near(set[1], 16); // dpr 2 * scale 8
    assert.ok(texts.some((t) => t.text === "Hello"));
});

// ---- editing existing text
test("EDIT: double-clicking existing text reopens it; saving replaces it (same id)", async () => {
    const { canvas, game, socket } = setup({ tool: "pencil" });
    await tick();
    socket.emit({ type: "chat", roomId: "7", message: JSON.stringify({ shape: textShape({ id: "orig", x: 100, y: 100, text: "Edit me" }) }) });
    canvas.dispatchEvent(new w.MouseEvent("dblclick", { clientX: 110, clientY: 110, bubbles: true, cancelable: true }));
    const ta = editor();
    assert.ok(ta, "box opened on the existing text");
    assert.equal(ta.value, "Edit me");
    type("Edited!");
    pressInEditor("Escape");
    assert.equal(game.shapes.length, 1);
    const s = socket.shape();
    assert.equal(s.id, "orig");
    assert.equal(s.text, "Edited!");
    assert.deepEqual([s.x, s.y], [100, 100]);
});
test("EDIT: the old text is hidden while its replacement is being edited (no double vision)", async () => {
    const { canvas, game, texts } = setup({ tool: "text" });
    await tick();
    game.shapeMap.set("t1", textShape());
    game.render();
    assert.ok(texts.some((t) => t.text === "Hello"));
    texts.length = 0;
    click(canvas, 105, 112); // text tool: clicking existing text edits it
    assert.equal(editor()!.value, "Hello");
    game.render();
    assert.equal(texts.length, 0);
    pressInEditor("Escape");
});
test("EDIT: an unchanged text sends nothing; changing only the style counts as a change", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    game.shapeMap.set("t1", textShape());
    click(canvas, 105, 112);
    pressInEditor("Escape");
    assert.equal(socket.sent.length, 0);
    click(canvas, 105, 112);
    game.setTextStyle({ color: "#8fd694" });
    pressInEditor("Escape");
    assert.equal(socket.shape().color, "#8fd694");
    assert.equal(socket.shape().text, "Hello");
});
test("EDIT: clearing an existing text deletes it for everyone", async () => {
    const { canvas, game, socket } = setup({ tool: "text" });
    await tick();
    game.shapeMap.set("t1", textShape());
    click(canvas, 105, 112);
    type("");
    pressInEditor("Escape");
    assert.equal(game.shapes.length, 0);
    assert.equal(socket.shape().text, "");
    assert.equal(socket.shape().id, "t1");
});
test("EDIT: a plain click on text with the pencil does not leave a dot on it", async () => {
    const { canvas, game, socket } = setup({ tool: "pencil" });
    await tick();
    game.shapeMap.set("t1", textShape());
    click(canvas, 105, 112);
    assert.equal(socket.sent.length, 0);
});

// ---- rendering
test("RENDER: every line is drawn, in the saved colour, weight and alignment", async () => {
    const { game, texts } = setup();
    await tick();
    game.shapeMap.set("l", textShape({ id: "l", text: "ab\nabcd", align: "left", x: 100, color: "#7ec8e3", bold: true }));
    game.shapeMap.set("c", textShape({ id: "c", text: "ab\nabcd", align: "center", x: 100 }));
    game.shapeMap.set("r", textShape({ id: "r", text: "ab\nabcd", align: "right", x: 100 }));
    game.render();
    const by = (align: string) => texts.filter((t) => t.textAlign === align);
    assert.deepEqual(by("left").map((t) => t.text), ["ab", "abcd"]);
    assert.equal(by("left")[0]!.fillStyle, "#7ec8e3");
    assert.match(by("left")[0]!.font, /^700 24px/);
    // Block width = widest line (4 chars * 12px = 48): left starts at x, centre at x+24, right at x+48.
    assert.deepEqual([by("left")[0]!.x, by("center")[0]!.x, by("right")[0]!.x], [100, 124, 148]);
    // Lines are stacked 24 * 1.25 = 30px apart.
    near(by("left")[1]!.y - by("left")[0]!.y, 30);
});

// ---- validation
test("VALIDATION: bad text objects from the network are rejected", () => {
    assert.ok(S.isShape(textShape()));
    for (const bad of [
        textShape({ color: "red" }),
        textShape({ color: "#fff; background:url(x)" }),
        textShape({ fontSize: 1000 }),
        textShape({ fontSize: 2 }),
        textShape({ fontSize: NaN }),
        textShape({ align: "justify" }),
        textShape({ bold: "yes" }),
        textShape({ text: 42 }),
        textShape({ text: "x".repeat(5001) }),
        textShape({ x: "1" }),
    ]) {
        assert.equal(S.isShape(bad), false, JSON.stringify(bad).slice(0, 80));
    }
});
test("OFFLINE: the text tool does not open a box while disconnected", async () => {
    const notices: string[] = [];
    const { canvas } = setup({ tool: "text", socket: null, notices });
    await tick();
    click(canvas, 100, 100);
    assert.equal(editor(), null);
    assert.ok(notices.length > 0);
    key("keydown", "Escape");
});
test("COLLAB: two clients converge on the same text after concurrent edits (last save wins)", async () => {
    const a = setup({ socket: new FakeSocket() });
    const b = setup({ socket: new FakeSocket() });
    await tick();
    const relay = (from: FakeSocket, to: FakeSocket) => to.emit({ type: "chat", roomId: "7", message: from.sent.at(-1).message });
    for (const g of [a, b]) g.game.shapeMap.set("t1", textShape());
    // A edits, then B edits (B's save is last); both messages reach both clients in the same order.
    a.game.setTool("text");
    b.game.setTool("text");
    click(a.canvas, 105, 112);
    type("from A");
    pressInEditor("Escape");
    relay(a.socket, b.socket);
    click(b.canvas, 105, 112);
    type("from B");
    pressInEditor("Escape");
    relay(b.socket, a.socket);
    assert.equal(a.game.shapes[0].text, "from B");
    assert.equal(b.game.shapes[0].text, "from B");
});
