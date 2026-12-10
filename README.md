# Excalidraw clone

A collaborative whiteboard: sign up, create a room, share its name, and draw together in real time.

- **Tools:** pencil (freehand), rectangle, circle, **text**, hand, and **AI diagram generator**
- **Pan:** hand tool, hold `Space` and drag, middle mouse drag, scroll wheel / trackpad, two-finger drag on touch
- **Zoom:** `Ctrl`/`Cmd` + scroll, trackpad pinch, two-finger pinch on touch, the `-` / `+` buttons, `Ctrl` `+` / `-` / `0`, and `Shift` `1` to fit everything
- **Shortcuts:** `H` hand, `P` pencil, `R` rectangle, `O` circle, `T` text, `Esc` cancels the current stroke (or saves the text you are typing)

## Structure

| Path | What it is |
| --- | --- |
| `apps/excelidraw-frontend` | Next.js app (landing, sign in/up, dashboard, canvas) |
| `apps/http-backend` | Express API: auth, rooms, saved drawings |
| `apps/ws-backend` | WebSocket server: live drawing between users |
| `packages/db` | Prisma schema and client (PostgreSQL) |
| `packages/common` | Zod schemas shared by frontend and backends |
| `packages/backend-common` | Shared backend config (`JWT_SECRET`) |

## Setup

You need Node 18+ and a PostgreSQL database.

```bash
npm install

# 1. Environment files (copy, then edit DATABASE_URL and JWT_SECRET)
cp packages/db/.env.example packages/db/.env
cp apps/http-backend/.env.example apps/http-backend/.env
cp apps/ws-backend/.env.example apps/ws-backend/.env
cp apps/excelidraw-frontend/.env.example apps/excelidraw-frontend/.env.local

# 2. Database
cd packages/db
npx prisma generate
npx prisma migrate deploy
cd ../..

# 3. Run everything
npm run dev
```

The frontend runs on http://localhost:3000, the API on :3001 and the WebSocket server on :8080.
`JWT_SECRET` must be the same in `http-backend` and `ws-backend`.

## Text tool

Pick **T**, click anywhere, and type. Enter adds a new line. Press `Esc` or click outside to save.
The options bar sets font size (S / M / L or any size from 8 to 200 px), bold (`Ctrl B`),
alignment and colour; changes apply to the open box immediately and become the default for the next one.
Double-click any text (with any tool) to edit it; clearing the text deletes it. Text is stored in world
coordinates, so it pans and zooms with everything else.

Under the hood nothing new is needed in the database: the `Chat` table is an append-only log, and an
edit is saved as a new message with the **same shape id**. When a room loads, later messages replace
earlier ones with the same id (`foldShapes` in `draw/shapes.ts`), and an empty text means "deleted".

## AI diagram generator

Click the sparkle button, describe a process or system, and a preview appears on your canvas.
**Add to board** saves it and shows it to everyone in the room; **Discard** throws it away.
Generated labels and shapes are ordinary board objects, so you can edit the text by double-clicking.

How it works (`POST /ai/diagram` on `http-backend`):

1. The server sends your description to Gemini with a JSON schema and a system prompt that treats your text as data.
2. The reply is validated and cleaned (`sanitizeDiagram`, `packages/common/src/diagram.ts`): at most 30 nodes,
   unknown node types become plain process boxes, broken or duplicate edges are dropped, text is sanitised.
   It is only ever data: nothing from the model is executed or rendered as HTML.
3. The browser lays the graph out with Dagre (`draw/diagram.ts`), draws it as a preview, and on confirmation
   sends each shape through the normal WebSocket path, so it is saved and synchronised like any drawing.

The API key lives only in the backend `.env`. Each user is limited to 8 diagrams per 10 minutes, one at a time.

```
# apps/http-backend/.env
GEMINI_API_KEY=your-key-from-https://aistudio.google.com/apikey
GEMINI_MODEL=gemini-3.8-flash        # optional; any Gemini model that supports JSON output
```

Without a key everything else works; the AI panel just says AI isn't set up.

## Tests

```bash
npm test        # frontend (drawing engine, text, diagrams, UI components) and backend (Gemini client, rate limit)
```

## How drawing works

- Shapes are stored in **world coordinates**. Pan and zoom only change the *viewport*
  (`screen = world * scale + offset`, see `draw/viewport.ts`), so they never alter saved data.
- Each finished shape is sent over the WebSocket as `{ shape }` with a unique `id`, saved by the
  WS server, and broadcast to everyone else in the room. Ids let the client ignore duplicates.
- When a room opens, the client loads all saved shapes from `GET /chats/:roomId`, then merges
  live shapes on top. After a reconnect it re-fetches to catch up on anything it missed.
