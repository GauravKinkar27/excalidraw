import axios from "axios";
import { HTTP_BACKEND } from "@/config";

const TOKEN_KEY = "draw_app_token";
const NAME_KEY = "draw_app_name";

function read(key: string): string | null {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

export const getToken = () => read(TOKEN_KEY);
export const getUserName = () => read(NAME_KEY);

export function setSession(token: string, name?: string) {
    try {
        window.localStorage.setItem(TOKEN_KEY, token);
        if (name) window.localStorage.setItem(NAME_KEY, name);
    } catch {
        /* storage unavailable (private mode): the user will just have to sign in again */
    }
}

export function clearSession() {
    try {
        window.localStorage.removeItem(TOKEN_KEY);
        window.localStorage.removeItem(NAME_KEY);
    } catch {
        /* ignore */
    }
}

export const api = axios.create({ baseURL: HTTP_BACKEND });

api.interceptors.request.use((config) => {
    const token = getToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
});

export const isUnauthorized = (e: unknown) => axios.isAxiosError(e) && e.response?.status === 401;

/** A message that is safe to show to the user. */
export function errorMessage(e: unknown, fallback = "Something went wrong. Try again."): string {
    if (axios.isAxiosError(e)) {
        const fromServer = e.response?.data?.message;
        if (typeof fromServer === "string") return fromServer;
        if (!e.response) return "Can't reach the server. Check that the backend is running.";
    }
    return fallback;
}
