"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, errorMessage, getToken, setSession } from "@/lib/api";
import { Wordmark } from "./Wordmark";

const inputClass =
    "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function AuthPage({ isSignin }: { isSignin: boolean }) {
    const router = useRouter();
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    // Already signed in: skip straight to the dashboard.
    useEffect(() => {
        if (getToken()) router.replace("/dashboard");
    }, [router]);

    async function signIn() {
        const res = await api.post("/signin", { username: email, password });
        setSession(res.data.token, res.data.name);
        router.push("/dashboard");
    }

    async function onSubmit(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setBusy(true);
        try {
            if (!isSignin) {
                await api.post("/signup", { username: email, password, name });
            }
            await signIn(); // new accounts are signed in straight away
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
            <Wordmark className="mb-8" />

            <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 sm:p-8">
                <h1 className="font-display text-4xl font-bold">
                    {isSignin ? "Welcome back" : "Create your account"}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    {isSignin ? "Sign in to open your rooms." : "You need an account to create and join rooms."}
                </p>

                <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
                    {!isSignin && (
                        <div>
                            <label htmlFor="name" className="mb-1.5 block text-sm font-medium">
                                Name
                            </label>
                            <input
                                id="name"
                                type="text"
                                autoComplete="name"
                                required
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                    )}

                    <div>
                        <label htmlFor="email" className="mb-1.5 block text-sm font-medium">
                            Email
                        </label>
                        <input
                            id="email"
                            type="email"
                            autoComplete="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className={inputClass}
                        />
                    </div>

                    <div>
                        <label htmlFor="password" className="mb-1.5 block text-sm font-medium">
                            Password
                        </label>
                        <input
                            id="password"
                            type="password"
                            autoComplete={isSignin ? "current-password" : "new-password"}
                            required
                            minLength={isSignin ? undefined : 6}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className={inputClass}
                        />
                        {!isSignin && <p className="mt-1.5 text-xs text-muted-foreground">At least 6 characters.</p>}
                    </div>

                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    )}

                    <button
                        type="submit"
                        disabled={busy}
                        className="w-full rounded-lg bg-primary px-4 py-2.5 font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-60"
                    >
                        {busy ? (isSignin ? "Signing in..." : "Creating account...") : isSignin ? "Sign in" : "Create account"}
                    </button>
                </form>
            </div>

            <p className="mt-6 text-sm text-muted-foreground">
                {isSignin ? "New here? " : "Already have an account? "}
                <Link
                    href={isSignin ? "/signup" : "/signin"}
                    className="rounded text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {isSignin ? "Create an account" : "Sign in"}
                </Link>
            </p>
        </main>
    );
}
