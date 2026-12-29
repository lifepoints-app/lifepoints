// Einziges Farb-Theme der App (Dark). Rollen und Regeln: frontend/DESIGN.md.
export const Colors = {
  // Hintergrund
  background: "rgb(15, 23, 41)",
  backgroundBottom: "rgb(18, 18, 18)", // Ende des Screen-Verlaufs

  // Flächen
  surface: "rgb(26, 34, 53)", // Karten, Avatar-Fläche
  surfaceRaised: "rgb(36, 53, 82)", // Kartenrand, hervorgehobene Fläche
  glass: "rgba(255, 255, 255, 0.05)", // Secondary-Button, Inputs, Glasflächen

  // Text
  text: "rgb(248, 250, 252)",
  textMuted: "rgba(248, 250, 252, 0.5)", // Caption, Placeholder, disabled
  textOnAccent: "rgb(15, 23, 41)", // Text und Icons auf Akzentflächen

  // Akzent und Status
  accent: "rgb(47, 196, 146)", // einziger Akzent: CTAs, aktive Zustände, Fortschritt, Links
  success: "rgb(0, 240, 160)",
  error: "rgb(255, 90, 90)", // Fehler, destruktive Aktionen, Unread-Punkt

  // Ränder
  border: "rgba(255, 255, 255, 0.08)",
  borderStrong: "rgba(255, 255, 255, 0.1)", // Inputs

  // Schatten und Overlays
  shadow: "rgb(0, 0, 0)", // Basis für Schatten (Deckkraft über addOpacity, siehe Shadows.js)
  scrim: "rgba(0, 0, 0, 0.5)", // hinter Modals
  scrimSheet: "rgba(0, 0, 0, 0.3)", // hinter Bottom Sheets
  scrimStrong: "rgba(0, 0, 0, 0.8)", // hinter dem LevelUp-Modal
  overlay: "rgba(0, 0, 0, 0.4)" // Hintergrund von Bedienelementen auf Fotos
};
