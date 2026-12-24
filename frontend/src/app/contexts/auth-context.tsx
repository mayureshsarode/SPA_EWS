import { createContext, useContext, useState, ReactNode, useEffect } from "react";
import { api } from "../lib/api";

export type Role = "student" | "faculty" | "admin" | null;

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  department?: { id: string; code: string; name: string };
  studentProfile?: any;
  facultyProfile?: any;
  [key: string]: any;
}

interface AuthContextType {
  role: Role;
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string, role: Role) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapDbRoleToFrontend(roleStr?: string): Role {
  if (!roleStr) return null;
  const upper = roleStr.toUpperCase();
  if (upper === "STUDENT") return "student";
  if (upper === "FACULTY") return "faculty";
  if (upper === "ADMIN" || upper === "SUPER_ADMIN") return "admin";
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // On mount: try to restore session from cookie / token via GET /api/auth/me
  useEffect(() => {
    restoreSession();
  }, []);

  async function restoreSession() {
    try {
      const data = await api("/auth/me");
      setUser(data.user);
      setRole(mapDbRoleToFrontend(data.user.role));
    } catch {
      // No valid session — user needs to log in
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("spa_ews_token");
      }
      setUser(null);
      setRole(null);
    } finally {
      setLoading(false);
    }
  }

  async function login(email: string, password: string, selectedRole: Role): Promise<AuthUser> {
    setError(null);
    setLoading(true);
    try {
      const data = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, role: selectedRole }),
      });

      if (data.token && typeof localStorage !== "undefined") {
        localStorage.setItem("spa_ews_token", data.token);
      }

      setUser(data.user);
      const frontendRole = mapDbRoleToFrontend(data.user.role);
      setRole(frontendRole);
      return data.user;
    } catch (err: any) {
      setError(err.message || "Login failed");
      throw err;
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // Ignore logout errors
    } finally {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("spa_ews_token");
      }
      setUser(null);
      setRole(null);
    }
  }

  return (
    <AuthContext.Provider value={{ role, user, loading, error, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
