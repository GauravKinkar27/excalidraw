import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "@repo/backend-common/config";

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            userId?: string;
        }
    }
}

export function middleware(req: Request, res: Response, next: NextFunction) {
    const header = req.headers["authorization"] ?? "";
    // Accept both "Bearer <token>" and a raw "<token>".
    const token = header.startsWith("Bearer ") ? header.slice(7) : header;

    try {
        const decoded = jwt.verify(token, JWT_SECRET);

        if (typeof decoded === "string" || !decoded.userId) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }

        req.userId = decoded.userId as string;
        next();
    } catch {
        // jwt.verify throws on missing/invalid/expired tokens. Previously this
        // crashed the request instead of returning a proper 401.
        res.status(401).json({ message: "Unauthorized" });
    }
}
