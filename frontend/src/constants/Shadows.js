import { addOpacity } from "@/utils/colorHelpers";

import { Colors } from "./Colors";

const shadow = (x, y, blur, opacity) => `${x}px ${y}px ${blur}px ${addOpacity(Colors.shadow, opacity)}`;

// Schatten als boxShadow-Strings, benannt nach Rolle.
export const Shadows = {
  card: shadow(-2, 0, 5, 0.2), // Karten und Inputs (bewusst mit seitlichem Versatz)
  raised: shadow(0, 2, 5, 0.3), // Toolbar, Sticky-Header, Zeilen über Inhalt
  floating: shadow(0, 8, 20, 0.4), // Navbar, Aktionsleiste im Beitrag
  sheet: shadow(0, -6, 10, 0.6) // Bottom Sheet (nach oben)
};
