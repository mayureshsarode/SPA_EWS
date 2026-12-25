import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import type { Access } from "../lib/access";

const TOKEN = "spa_ews_token";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  access: Access;
  department?: { id: string; code: string; name: string };
  notificationPrefs?: Record<string, boolean>;
  [key: string]: any;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean; // true until it is known whether somebody is signed in
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /** Reads the account again after a change to it. */
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => setUser((await api("/auth/me")).user);

  useEffect(() => {
    refresh()
      .catch(() => localStorage.removeItem(TOKEN)) // not signed in
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string): Promise<AuthUser> => {
    const data = await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    if (data.token) localStorage.setItem(TOKEN, data.token);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {}); // signed out here even when the server cannot be reached
    localStorage.removeItem(TOKEN);
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, loading, login, logout, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
