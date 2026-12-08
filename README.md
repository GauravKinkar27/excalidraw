# Excalidraw clone

A collaborative whiteboard: sign up, create a room, share its name, and draw together in real time.

- **Tools:** pencil (freehand), rectangle, circle, hand
- **Pan:** hand tool, hold `Space` and drag, middle mouse drag, scroll wheel / trackpad, two-finger drag on touch
- **Zoom:** `Ctrl`/`Cmd` + scroll, trackpad pinch, two-finger pinch on touch, the `-` / `+` buttons, `Ctrl` `+` / `-` / `0`, and `Shift` `1` to fit everything
- **Shortcuts:** `H` hand, `P` pencil, `R` rectangle, `O` circle, `Esc` cancels the current stroke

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

## How drawing works

- Shapes are stored in **world coordinates**. Pan and zoom only change the *viewport*
  (`screen = world * scale + offset`, see `draw/viewport.ts`), so they never alter saved data.
- Each finished shape is sent over the WebSocket as `{ shape }` with a unique `id`, saved by the
  WS server, and broadcast to everyone else in the room. Ids let the client ignore duplicates.
- When a room opens, the client loads all saved shapes from `GET /chats/:roomId`, then merges
  live shapes on top. After a reconnect it re-fetches to catch up on anything it missed.
