// Adressen des eigenen Backends. Expo bettet nur EXPO_PUBLIC_*-Variablen in die App ein.
import { Platform } from "react-native";

import Constants from "expo-constants";

const API_PORT = 6767;
const API_PATH = "/api/v1";
const FALLBACK_HOST = "localhost";

// "192.168.0.10:8081" → "192.168.0.10", "[::1]:8081" → "[::1]"
const stripPort = (hostUri) => hostUri.replace(/:\d+$/, "");

/**
 * Ermittelt die API-Adresse.
 * 1. EXPO_PUBLIC_API_URL, wenn gesetzt (Produktion oder bewusster Override), ohne Schrägstrich am Ende.
 * 2. In der Entwicklung der Rechner, auf dem der Dev-Server läuft:
 *    - Web: Host der geöffneten Seite (localhost oder LAN-IP, je nachdem wie geöffnet),
 *    - Native (Expo Go): Host aus dem QR-Code bzw. der Metro-Adresse.
 *    Das Backend läuft auf demselben Rechner unter Port 6767.
 * 3. Sonst localhost.
 */
export function resolveApiUrl({ envUrl, isDev, platform, webHostname, hostUri }) {
  if (envUrl) return envUrl.replace(/\/+$/, "");

  let host = null;
  if (isDev) {
    if (platform === "web") host = webHostname || null;
    else if (hostUri) host = stripPort(hostUri);
  }

  return `http://${host || FALLBACK_HOST}:${API_PORT}${API_PATH}`;
}

export const API_URL = resolveApiUrl({
  envUrl: process.env.EXPO_PUBLIC_API_URL,
  isDev: __DEV__,
  platform: Platform.OS,
  webHostname: typeof window !== "undefined" ? window.location?.hostname : undefined,
  hostUri: Constants.expoConfig?.hostUri
});

// better-auth läuft im selben Backend unter /api/auth (Basis ist die API-Adresse ohne /api/v1)
export const AUTH_BASE_URL = API_URL.replace(/\/api\/v1\/?$/, "");
