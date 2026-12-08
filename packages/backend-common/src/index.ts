// Loads a local .env (from the directory the server is started in) so
// JWT_SECRET / DATABASE_URL work without exporting them by hand.
import "dotenv/config";

const secret = process.env.JWT_SECRET;

if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set in production");
}

if (!secret) {
    console.warn(
        "[backend-common] JWT_SECRET is not set - using an insecure development default. " +
        "Set JWT_SECRET in your .env file."
    );
}

export const JWT_SECRET: string = secret || "dev-only-insecure-secret";
