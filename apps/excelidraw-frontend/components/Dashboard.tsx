"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, clearSession, errorMessage, getToken, getUserName, isUnauthorized } from "@/lib/api";
import { Wordmark } from "./Wordmark";

type Room = { id: number; slug: string; createdAt: string };

const inputClass =
    "min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2.5 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const buttonClass =
    "rounded-lg bg-primary px-4 py-2.5 font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60";

export function Dashboard() {
    const router = useRouter();
    const [ready, setReady] = useState(false);
    const [userName, setUserName] = useState<string | null>(null);
    const [rooms, setRooms] = useState<Room[] | null>(null);
    const [createName, setCreateName] = useState("");
    const [joinName, setJoinName] = useState("");
    const [busy, setBusy] = useState<"create" | "join" | null>(null);
    const [createError, setCreateError] = useState<string | null>(null);
    const [joinError, setJoinError] = useState<string | null>(null);
    const [listError, setListError] = useState<string | null>(null);

    const signOut = useCallback(() => {
        clearSession();
        router.replace("/signin");
    }, [router]);

    useEffect(() => {
        if (!getToken()) {
            router.replace("/signin");
            return;
        }
        setUserName(getUserName());
        setReady(true);

        api.get("/rooms")
            .then((res) => setRooms(res.data.rooms))
            .catch((err) => {
                if (isUnauthorized(err)) return signOut();
                setRooms([]);
                setListError(errorMessage(err));
            });
    }, [router, signOut]);

    async function createRoom(e: FormEvent) {
        e.preventDefault();
        setCreateError(null);
        setBusy("create");
        try {
            const res = await api.post("/room", { name: createName });
            router.push(`/canvas/${res.data.roomId}`);
        } catch (err) {
            if (isUnauthorized(err)) return signOut();
            setCreateError(errorMessage(err));
            setBusy(null);
        }
    }

    async function joinRoom(e: FormEvent) {
        e.preventDefault();
        setJoinError(null);
        setBusy("join");
        try {
            const res = await api.get(`/room/${encodeURIComponent(joinName.trim())}`);
            router.push(`/canvas/${res.data.room.id}`);
        } catch (err) {
            if (isUnauthorized(err)) return signOut();
            setJoinError(errorMessage(err));
            setBusy(null);
        }
    }

    if (!ready) {
        return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Loading...</div>;
    }

    return (
        <div className="mx-auto min-h-screen max-w-3xl px-4 py-8 sm:px-6">
            <header className="flex items-center justify-between">
                <Wordmark />
                <div className="flex items-center gap-4 text-sm">
                    {userName && <span className="hidden text-muted-foreground sm:inline">{userName}</span>}
                    <button
                        type="button"
                        onClick={signOut}
                        className="rounded-lg border border-border px-3 py-1.5 text-foreground/80 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        Sign out
                    </button>
                </div>
            </header>

            <main className="mt-12">
                <h1 className="font-display text-5xl font-bold">Your rooms</h1>
                <p className="mt-2 max-w-prose text-muted-foreground">
                    A room is one shared canvas. Share its name and anyone with an account can join it.
                </p>

                <div className="mt-8 grid gap-8 sm:grid-cols-2">
                    <form onSubmit={createRoom} className="rounded-xl border border-border bg-card p-5" noValidate>
                        <label htmlFor="create" className="block font-medium">
                            Create a room
                        </label>
                        <p className="mt-1 text-sm text-muted-foreground">3 to 20 characters.</p>
                        <div className="mt-3 flex gap-2">
                            <input
                                id="create"
                                value={createName}
                                onChange={(e) => setCreateName(e.target.value)}
                                placeholder="design-review"
                                className={inputClass}
                                maxLength={20}
                                required
                            />
                            <button type="submit" disabled={busy !== null} className={buttonClass}>
                                {busy === "create" ? "Creating..." : "Create"}
                            </button>
                        </div>
                        {createError && (
                            <p role="alert" className="mt-2 text-sm text-destructive">
                                {createError}
                            </p>
                        )}
                    </form>

                    <form onSubmit={joinRoom} className="rounded-xl border border-border bg-card p-5" noValidate>
                        <label htmlFor="join" className="block font-medium">
                            Join a room
                        </label>
                        <p className="mt-1 text-sm text-muted-foreground">Enter the room name you were sent.</p>
                        <div className="mt-3 flex gap-2">
                            <input
                                id="join"
                                value={joinName}
                                onChange={(e) => setJoinName(e.target.value)}
                                placeholder="room name"
                                className={inputClass}
                                required
                            />
                            <button type="submit" disabled={busy !== null || !joinName.trim()} className={buttonClass}>
                                {busy === "join" ? "Joining..." : "Join"}
                            </button>
                        </div>
                        {joinError && (
                            <p role="alert" className="mt-2 text-sm text-destructive">
                                {joinError}
                            </p>
                        )}
                    </form>
                </div>

                <section className="mt-12" aria-labelledby="created-rooms">
                    <h2 id="created-rooms" className="font-medium">
                        Rooms you created
                    </h2>

                    {rooms === null && <p className="mt-3 text-sm text-muted-foreground">Loading rooms...</p>}
                    {listError && (
                        <p role="alert" className="mt-3 text-sm text-destructive">
                            {listError}
                        </p>
                    )}
                    {rooms?.length === 0 && !listError && (
                        <p className="mt-3 text-sm text-muted-foreground">
                            You haven&apos;t created a room yet. Create one above to start drawing.
                        </p>
                    )}
                    {rooms && rooms.length > 0 && (
                        <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
                            {rooms.map((room) => (
                                <li key={room.id}>
                                    <Link
                                        href={`/canvas/${room.id}`}
                                        className="flex items-center justify-between rounded-xl px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <span className="font-medium">{room.slug}</span>
                                        <span className="text-sm text-muted-foreground">
                                            Created {new Date(room.createdAt).toLocaleDateString()}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </main>
        </div>
    );
}
