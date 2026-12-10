import express, { NextFunction, Request, RequestHandler, Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import cors from "cors";
import { JWT_SECRET } from "@repo/backend-common/config";
import { CreateUserSchema, SigninSchema, CreateRoomSchema } from "@repo/common/types";
import { AiDiagramRequestSchema } from "@repo/common/diagram";
import { prismaClient } from "@repo/db/client";
import { middleware } from "./middleware";
import { AiError, generateDiagram, isAiConfigured } from "./ai/gemini";
import { acquire } from "./ai/rateLimit";

const PORT = Number(process.env.PORT ?? 3001);
const MAX_CHATS_PER_ROOM = 20000;

const app = express();
app.use(express.json({ limit: "100kb" }));
app.use(cors());

// Express 4 does not forward rejected promises to the error handler on its own.
const wrap =
    (fn: (req: Request, res: Response) => Promise<void>): RequestHandler =>
    (req, res, next) => {
        fn(req, res).catch(next);
    };

const firstIssue = (error: { issues: { message: string }[] }) =>
    error.issues[0]?.message ?? "Incorrect inputs";

const isUniqueViolation = (e: unknown) =>
    typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

app.get("/health", (_req, res) => {
    res.json({ ok: true });
});

app.post(
    "/signup",
    wrap(async (req, res) => {
        const parsed = CreateUserSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: firstIssue(parsed.error) });
            return;
        }

        try {
            const user = await prismaClient.user.create({
                data: {
                    email: parsed.data.username,
                    password: await bcrypt.hash(parsed.data.password, 10),
                    name: parsed.data.name,
                },
            });
            res.status(201).json({ userId: user.id });
        } catch (e) {
            if (isUniqueViolation(e)) {
                res.status(409).json({ message: "An account with this email already exists" });
                return;
            }
            throw e;
        }
    })
);

app.post(
    "/signin",
    wrap(async (req, res) => {
        const parsed = SigninSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: firstIssue(parsed.error) });
            return;
        }

        const user = await prismaClient.user.findUnique({
            where: { email: parsed.data.username },
        });

        let ok = false;
        if (user) {
            if (user.password.startsWith("$2")) {
                ok = await bcrypt.compare(parsed.data.password, user.password);
            } else if (user.password === parsed.data.password) {
                // Account created before passwords were hashed: accept it once
                // and upgrade the stored password to a bcrypt hash.
                ok = true;
                await prismaClient.user.update({
                    where: { id: user.id },
                    data: { password: await bcrypt.hash(parsed.data.password, 10) },
                });
            }
        }

        if (!user || !ok) {
            res.status(403).json({ message: "Incorrect email or password" });
            return;
        }

        const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "7d" });

        res.json({ token, name: user.name });
    })
);

app.post(
    "/room",
    middleware,
    wrap(async (req, res) => {
        const parsed = CreateRoomSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: firstIssue(parsed.error) });
            return;
        }

        try {
            const room = await prismaClient.room.create({
                data: {
                    slug: parsed.data.name,
                    adminId: req.userId!,
                },
            });
            res.status(201).json({ roomId: room.id });
        } catch (e) {
            if (isUniqueViolation(e)) {
                res.status(409).json({ message: "A room with this name already exists" });
                return;
            }
            throw e;
        }
    })
);

// Rooms created by the signed-in user (used by the dashboard).
app.get(
    "/rooms",
    middleware,
    wrap(async (req, res) => {
        const rooms = await prismaClient.room.findMany({
            where: { adminId: req.userId! },
            orderBy: { createdAt: "desc" },
            select: { id: true, slug: true, createdAt: true },
        });
        res.json({ rooms });
    })
);

// Old shapes are loaded through this endpoint when someone opens a room; new
// ones arrive over the WebSocket server.
app.get(
    "/chats/:roomId",
    middleware,
    wrap(async (req, res) => {
        const roomId = Number(req.params.roomId);
        if (!Number.isInteger(roomId)) {
            res.status(400).json({ message: "Invalid room id" });
            return;
        }

        // Oldest first: shapes must be replayed in the order they were drawn.
        // (This used to be `desc` + `take: 100`, which reversed the stacking
        // order and silently dropped everything older than the last 100 shapes.)
        const messages = await prismaClient.chat.findMany({
            where: { roomId },
            orderBy: { id: "asc" },
            take: MAX_CHATS_PER_ROOM,
        });

        res.json({ messages });
    })
);

app.get(
    "/room/:slug",
    middleware,
    wrap(async (req, res) => {
        const room = await prismaClient.room.findUnique({
            where: { slug: req.params.slug as string },
        });

        if (!room) {
            res.status(404).json({ message: "Room not found" });
            return;
        }

        res.json({ room });
    })
);

// Describe a diagram in plain English -> validated diagram data. The API key
// never leaves the server, and the model's output is validated and cleaned
// before it is returned (it is data only, never code).
app.post(
    "/ai/diagram",
    middleware,
    wrap(async (req, res) => {
        const parsed = AiDiagramRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: firstIssue(parsed.error) });
            return;
        }

        if (!isAiConfigured()) {
            res.status(503).json({
                message: "AI diagrams aren't set up on this server yet. Add GEMINI_API_KEY to apps/http-backend/.env.",
            });
            return;
        }

        const slot = acquire(req.userId!);
        if (!slot.ok) {
            res.setHeader("Retry-After", String(slot.retryAfterSec));
            res.status(429).json({ message: slot.message });
            return;
        }

        try {
            const diagram = await generateDiagram(parsed.data.prompt);
            res.json({ diagram });
        } catch (e) {
            if (e instanceof AiError) {
                res.status(e.status).json({ message: e.message });
                return;
            }
            throw e;
        } finally {
            slot.done();
        }
    })
);

// Last-resort error handler so one failing query never takes the server down.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if ((err as { type?: string })?.type === "entity.parse.failed") {
        res.status(400).json({ message: "Request body must be valid JSON" });
        return;
    }
    console.error(err);
    res.status(500).json({ message: "Something went wrong" });
});

app.listen(PORT, () => {
    console.log(`http-backend listening on http://localhost:${PORT}`);
});
