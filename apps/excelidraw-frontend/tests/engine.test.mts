import test from "node:test";
import { FakeSocket, S, V, assert, click, key, near, ptr, row, setHistory, setHistoryStatus, setup, tick, w, wheel } from "./helpers.mts";

// ---------- pure math
test("zoomAt keeps the anchor's world point fixed", () => {
    const v = { x: 30, y: -20, scale: 1.3 };
    const anchor = { x: 400, y: 300 };
    const before = V.screenToWorld(v, anchor);
    const after = V.zoomAt(v, anchor, 2.7);
    const wp = V.screenToWorld(after, anchor);
    near(before.x, wp.x);
    near(before.y, wp.y);
});
test("scale is clamped", () => {
    near(V.zoomAt({ x: 0, y: 0, scale: 1 }, { x: 0, y: 0 }, 9999).scale, V.MAX_SCALE);
    near(V.zoomAt({ x: 0, y: 0, scale: 1 }, { x: 0, y: 0 }, 0.00001).scale, V.MIN_SCALE);
});
test("fitBounds shows everything and never zooms in past 100%", () => {
    const vp = V.fitBounds({ minX: 0, minY: 0, maxX: 4000, maxY: 2000 }, { width: 1000, height: 800 });
    const tl = V.worldToScreen(vp, { x: 0, y: 0 }), br = V.worldToScreen(vp, { x: 4000, y: 2000 });
    assert.ok(tl.x >= 0 && tl.y >= 0 && br.x <= 1000 && br.y <= 800);
    assert.equal(V.fitBounds({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { width: 1000, height: 800 }).scale, 1);
});
test("shapeFromDrag works in all four directions", () => {
    assert.deepEqual(S.shapeFromDrag("rect", { x: 100, y: 100 }, { x: 40, y: 20 }), { type: "rect", x: 40, y: 20, width: 60, height: 80 });
    const c: any = S.shapeFromDrag("circle", { x: 100, y: 100 }, { x: 40, y: 20 });
    near(c.radius, 40);
    near(c.centerX, 60);
    near(c.centerY, 60);
});
test("isShape rejects garbage", () => {
    assert.equal(S.isShape({ type: "rect", x: 1, y: 2, width: NaN, height: 1 }), false);
    assert.equal(S.isShape({ type: "pencil", points: [] }), false);
    assert.equal(S.isShape({ type: "nope" }), false);
    assert.equal(S.parseShapeMessage("{not json"), null);
});

// ---------- history
test("history: loads valid rows in order, skips malformed, gives legacy shapes stable ids", async () => {
    setHistory([
        row(1, { type: "rect", x: 0, y: 0, width: 10, height: 10 }),
        { id: 2, message: "garbage" },
        row(3, { type: "pencil", id: "abc", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }),
    ]);
    const { game } = setup();
    await tick();
    assert.deepEqual(game.shapes.map((s: any) => s.id), ["db-1", "abc"]);
    setHistory([]);
});
test("history: a 401 signs the user out", async () => {
    setHistoryStatus(401);
    let called = 0;
    setup({ unauth: () => called++ });
    await tick();
    setHistoryStatus(200);
    assert.equal(called, 1);
});

// ---------- pencil
test("PENCIL: draws a stroke, sends one message, stores world coordinates", async () => {
    const { canvas, game, socket } = setup();
    await tick();
    ptr(canvas, "pointerdown", 100, 100);
    for (let i = 1; i <= 10; i++) ptr(canvas, "pointermove", 100 + i * 10, 100 + i * 5);
    assert.equal(game.draft.type, "pencil");
    ptr(canvas, "pointerup", 200, 150);
    assert.equal(socket.sent.length, 1);
    const shape = socket.shape();
    assert.equal(shape.type, "pencil");
    assert.ok(shape.points.length >= 10 && shape.id);
    assert.deepEqual(shape.points.at(-1), { x: 200, y: 150 });
    assert.equal(game.shapes.length, 1);
});
test("PENCIL: jitter is dropped, a click makes a dot", async () => {
    const { canvas, socket } = setup();
    await tick();
    ptr(canvas, "pointerdown", 50, 50);
    for (let i = 0; i < 20; i++) ptr(canvas, "pointermove", 50 + (i % 2) * 0.5, 50);
    ptr(canvas, "pointerup", 50, 50);
    assert.equal(socket.shape().points.length, 1);
});
test("RECT / CIRCLE: dragging up-left is normalised, a click is ignored", async () => {
    const { canvas, game, socket } = setup({ tool: "rect" });
    await tick();
    ptr(canvas, "pointerdown", 300, 300);
    ptr(canvas, "pointermove", 200, 250);
    ptr(canvas, "pointerup", 200, 250);
    const r = socket.shape();
    assert.deepEqual([r.x, r.y, r.width, r.height], [200, 250, 100, 50]);
    click(canvas, 10, 10);
    assert.equal(socket.sent.length, 1);
    game.setTool("circle");
    ptr(canvas, "pointerdown", 300, 300);
    ptr(canvas, "pointermove", 200, 250);
    ptr(canvas, "pointerup", 200, 250);
    const c = socket.shape();
    near(c.radius, 50);
    near(c.centerX, 250);
});

// ---------- pan
test("PAN: hand tool moves the viewport and sends nothing", async () => {
    const { canvas, game, socket } = setup({ tool: "hand" });
    await tick();
    ptr(canvas, "pointerdown", 200, 200);
    assert.equal(canvas.style.cursor, "grabbing");
    ptr(canvas, "pointermove", 250, 230);
    ptr(canvas, "pointerup", 250, 230);
    assert.deepEqual([game.viewport.x, game.viewport.y, game.viewport.scale], [50, 30, 1]);
    assert.equal(socket.sent.length, 0);
});
test("PAN: after panning, a stroke lands at the right world position", async () => {
    const { canvas, game, socket } = setup({ tool: "hand" });
    await tick();
    ptr(canvas, "pointerdown", 0, 0);
    ptr(canvas, "pointermove", 50, 30);
    ptr(canvas, "pointerup", 50, 30);
    game.setTool("pencil");
    click(canvas, 150, 130);
    assert.deepEqual(socket.shape().points[0], { x: 100, y: 100 });
});
test("PAN: Space + drag pans instead of drawing; releasing Space restores drawing", async () => {
    const { canvas, game, socket } = setup();
    await tick();
    key("keydown", "Space");
    ptr(canvas, "pointerdown", 10, 10);
    ptr(canvas, "pointermove", 60, 10);
    ptr(canvas, "pointerup", 60, 10);
    assert.equal(game.viewport.x, 50);
    assert.equal(socket.sent.length, 0);
    key("keyup", "Space");
    click(canvas, 100, 100);
    assert.equal(socket.sent.length, 1);
});
test("PAN: middle mouse pans, right button does nothing; wheel pans and prevents page scroll", async () => {
    const { canvas, game, socket } = setup();
    await tick();
    ptr(canvas, "pointerdown", 0, 0, { button: 1 });
    ptr(canvas, "pointermove", -40, 25, { button: 1 });
    ptr(canvas, "pointerup", -40, 25, { button: 1 });
    assert.deepEqual([game.viewport.x, game.viewport.y], [-40, 25]);
    click(canvas, 5, 5); // sanity: left click still draws
    ptr(canvas, "pointerdown", 0, 0, { button: 2 });
    ptr(canvas, "pointerup", 0, 0, { button: 2 });
    assert.equal(socket.sent.length, 1);
    const ev = new w.WheelEvent("wheel", { deltaX: 10, deltaY: 40, cancelable: true, bubbles: true });
    canvas.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true);
    assert.deepEqual([game.viewport.x, game.viewport.y], [-50, -15]);
});

// ---------- zoom
test("ZOOM: ctrl+wheel zooms around the cursor and blocks browser zoom", async () => {
    const { canvas, game } = setup();
    await tick();
    const before = V.screenToWorld(game.viewport, { x: 400, y: 300 });
    const ev = new w.WheelEvent("wheel", { deltaY: -30, ctrlKey: true, clientX: 400, clientY: 300, cancelable: true, bubbles: true });
    canvas.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true);
    near(game.viewport.scale, Math.exp(0.3), 1e-9);
    const after = V.screenToWorld(game.viewport, { x: 400, y: 300 });
    near(before.x, after.x);
    near(before.y, after.y);
});
test("ZOOM: buttons, reset and clamping", async () => {
    const { game } = setup();
    await tick();
    game.zoomIn();
    near(game.viewport.scale, 1.2);
    for (let i = 0; i < 100; i++) game.zoomIn();
    near(game.viewport.scale, V.MAX_SCALE);
    for (let i = 0; i < 200; i++) game.zoomOut();
    near(game.viewport.scale, V.MIN_SCALE);
    game.resetZoom();
    near(game.viewport.scale, 1);
});
test("ZOOM: two-finger pinch zooms and pans, never draws", async () => {
    const { canvas, game, socket } = setup();
    await tick();
    ptr(canvas, "pointerdown", 400, 400, { id: 1, type: "touch" });
    ptr(canvas, "pointerdown", 600, 400, { id: 2, type: "touch" });
    ptr(canvas, "pointermove", 300, 400, { id: 1, type: "touch" });
    ptr(canvas, "pointermove", 700, 400, { id: 2, type: "touch" });
    near(game.viewport.scale, 2, 1e-6);
    ptr(canvas, "pointerup", 300, 400, { id: 1, type: "touch" });
    ptr(canvas, "pointermove", 650, 420, { id: 2, type: "touch" });
    ptr(canvas, "pointerup", 650, 420, { id: 2, type: "touch" });
    assert.equal(socket.sent.length, 0);
});
test("ZOOM TO FIT frames all shapes", async () => {
    const { canvas, game } = setup({ tool: "rect" });
    await tick();
    ptr(canvas, "pointerdown", 0, 0);
    ptr(canvas, "pointermove", 100, 100);
    ptr(canvas, "pointerup", 100, 100);
    game.setTool("hand");
    ptr(canvas, "pointerdown", 0, 0);
    ptr(canvas, "pointermove", 5000, 5000);
    ptr(canvas, "pointerup", 5000, 5000);
    game.zoomToFit();
    const tl = V.worldToScreen(game.viewport, { x: 0, y: 0 }), br = V.worldToScreen(game.viewport, { x: 100, y: 100 });
    assert.ok(tl.x >= 0 && tl.y >= 0 && br.x <= 1000 && br.y <= 800);
});

// ---------- rendering
test("RENDER: uses a dpr * scale transform and strokes shapes", async () => {
    const { game, calls, canvas } = setup({ tool: "rect" });
    await tick();
    assert.equal(canvas.width, 2000); // devicePixelRatio 2 => sharp on retina screens
    game.shapeMap.set("a", { id: "a", type: "pencil", points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }] });
    game.shapeMap.set("b", { id: "b", type: "circle", centerX: 5, centerY: 5, radius: -4 });
    game.zoomBy(2, { x: 0, y: 0 });
    calls.length = 0;
    game.render();
    assert.deepEqual(calls.filter((c) => c[0] === "setTransform").at(-1).slice(1), [4, 0, 0, 4, 0, 0]);
    assert.ok(calls.find((c) => c[0] === "arc")[3] >= 0, "a negative radius from old data must not throw");
});

// ---------- sync
test("SYNC: own echo is ignored, remote shapes appear, other rooms are ignored, server errors surface", async () => {
    const notices: string[] = [];
    const { canvas, game, socket } = setup({ notices });
    await tick();
    ptr(canvas, "pointerdown", 10, 10);
    ptr(canvas, "pointermove", 50, 50);
    ptr(canvas, "pointerup", 50, 50);
    const own = socket.shape();
    socket.emit({ type: "chat", roomId: "7", message: JSON.stringify({ shape: own }) });
    assert.equal(game.shapes.length, 1);
    const remote = { type: "rect", x: 1, y: 2, width: 3, height: 4, id: "remote-1" };
    socket.emit({ type: "chat", roomId: "7", message: JSON.stringify({ shape: remote }) });
    socket.emit({ type: "chat", roomId: "8", message: JSON.stringify({ shape: { ...remote, id: "other-room" } }) });
    socket.emit({ type: "chat", roomId: "7", message: JSON.stringify({ shape: { type: "evil" } }) });
    assert.equal(game.shapes.length, 2);
    socket.emit({ type: "error", message: "Room not found" });
    assert.deepEqual(notices, ["Room not found"]);
});
test("OFFLINE: no drawing without an open socket; pan and zoom still work; reconnect re-enables", async () => {
    const notices: string[] = [];
    const { canvas, game } = setup({ socket: null, notices });
    await tick();
    assert.equal(canvas.style.cursor, "not-allowed");
    ptr(canvas, "pointerdown", 10, 10);
    ptr(canvas, "pointerup", 90, 90);
    assert.equal(game.shapes.length, 0);
    assert.ok(notices.length >= 1);
    game.zoomIn();
    const s = new FakeSocket();
    game.setSocket(s);
    click(canvas, 10, 10);
    assert.equal(s.sent.length, 1);
    s.readyState = 3;
    click(canvas, 20, 20);
    assert.equal(s.sent.length, 1);
});
test("DESTROY removes every listener", async () => {
    const { canvas, game, socket } = setup();
    await tick();
    game.destroy();
    assert.equal(socket.listeners.size, 0);
    click(canvas, 10, 10);
    wheel(canvas, 0, 0, { deltaY: 50 });
    assert.equal(socket.sent.length, 0);
    assert.equal(game.viewport.y, 0);
});
