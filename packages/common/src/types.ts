import { z } from "zod";

// NOTE: the field is still called `username` so existing clients keep working,
// but it is stored in the `email` column, so it is validated as an email.
export const CreateUserSchema = z.object({
    username: z.string().trim().toLowerCase().email("Enter a valid email address").max(100),
    password: z.string().min(6, "Password must be at least 6 characters").max(100),
    name: z.string().trim().min(1, "Name is required").max(50),
});

export const SigninSchema = z.object({
    username: z.string().trim().toLowerCase().email("Enter a valid email address").max(100),
    password: z.string().min(1, "Password is required").max(100),
});

export const CreateRoomSchema = z.object({
    name: z
        .string()
        .trim()
        .min(3, "Room name must be at least 3 characters")
        .max(20, "Room name must be at most 20 characters"),
});
