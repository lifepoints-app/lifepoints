import useStore from "@/store/useStore";

import { authCredentials, authHeaders } from "./authClient";
import { API_URL } from "./config";
import { clearLocalSession } from "./session";

// Fehler mit HTTP-Status und Fehlercode des Backends (z. B. "username_taken", "task_already_active")
const createApiError = (status, responseText) => {
  let code;
  try {
    code = JSON.parse(responseText)?.error;
  } catch {
    code = undefined;
  }
  const error = new Error(`API error: ${status}${code ? ` (${code})` : ""}`);
  error.status = status;
  error.code = code;
  return error;
};

export async function apiRequest(endpoint, options = {}) {
  try {
    const headers = {
      // Nur mit Body: Fastify lehnt eine leere Anfrage mit JSON-Content-Type mit 400 ab (z. B. DELETE /posts/:id)
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(await authHeaders()),
      ...options.headers
    };

    const response = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      headers,
      credentials: authCredentials
    });

    // Session abgelaufen oder ungültig: zurück zum Login.
    // Nur einmal aufräumen, auch wenn mehrere parallele Requests gleichzeitig 401 bekommen.
    if (response.status === 401 && useStore.getState().isAuthenticated) {
      clearLocalSession();
    }

    const responseText = await response.text();

    if (!response.ok) {
      console.error("API Fehler-Antwort:", responseText);
      throw createApiError(response.status, responseText);
    }

    // 204 No Content
    if (!responseText) return null;

    try {
      return JSON.parse(responseText);
    } catch {
      console.error("Konnte Antwort nicht als JSON parsen. Raw Data:", responseText);
      throw new Error("Server hat keine gültige JSON-Antwort gesendet.");
    }
  } catch (error) {
    console.error("Backend API request failed:", error);
    throw error;
  }
}
