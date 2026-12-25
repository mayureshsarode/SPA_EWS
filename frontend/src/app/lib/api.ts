// Base API endpoint. In dev mode with Vite, use relative '/api' to leverage Vite's proxy.
// Fallback to direct backend URL if specified or outside Vite.
export const API_BASE = import.meta.env.VITE_API_URL || "/api";

/** Downloads a file from the API, signed in the same way as api(). */
export async function downloadFile(endpoint: string, filename: string): Promise<void> {
  const token = localStorage.getItem("spa_ews_token");
  const res = await fetch(`${API_BASE}${endpoint}`, {
    credentials: "include",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? "Export failed");

  saveBlob(await res.blob(), filename);
}

/** Saves text as a file on this computer. */
export function saveText(text: string, filename: string) {
  // The mark at the start makes Excel read names in other scripts correctly
  saveBlob(new Blob(["\ufeff", text], { type: "text/csv" }), filename);
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Wrapper around fetch that includes credentials (cookies + bearer fallback)
 * and handles JSON parsing + error extraction.
 */
export async function api<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("spa_ews_token") : null;

  const headers: Record<string, string> = {};

  if (!isFormData) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    credentials: "include", // Send HttpOnly cookies
    headers: {
      ...headers,
      ...(options.headers as Record<string, string>),
    },
  });

  const data = await res.json();

  if (!res.ok || !data.success) {
    throw Object.assign(new Error(data.message || `API Error: ${res.status}`), { status: res.status });
  }

  return data;
}
