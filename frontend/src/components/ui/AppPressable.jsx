import React, { forwardRef, memo } from "react";
import { Pressable } from "react-native";

import { Press } from "@/constants/Motion";
import { useAppTheme } from "@/hooks/useAppTheme";

/**
 * Einheitliche Basis für alles Drückbare, das kein AppButton, BaseCard oder AppIconButton ist.
 * feedback:
 * - "opacity" (Default): abdunkeln beim Drücken (Zeilen, Links, Icons, Avatare)
 * - "highlight": Glas-Hinterlegung beim Drücken (Listenzeilen wie in den Settings)
 * - "none": keine Rückmeldung (Hintergründe von Modals, Flächen mit eigener Animation)
 * Wie ein deaktiviertes Element aussieht, legt die jeweilige Komponente fest.
 */
const AppPressable = memo(
  forwardRef(
    (
      { feedback = "opacity", disabled = false, style, accessibilityRole, accessibilityState, onPress, ...rest },
      ref
    ) => {
      const MyTheme = useAppTheme();
      // "button" nur, wenn das Element auch drückbar ist; ohne onPress und ohne Rolle bleibt die Rolle leer
      const role = accessibilityRole ?? (onPress ? "button" : undefined);

      return (
        <Pressable
          ref={ref}
          disabled={disabled}
          onPress={onPress}
          accessibilityRole={role}
          accessibilityState={{ disabled, ...accessibilityState }}
          style={({ pressed }) => [
            style,
            pressed && feedback === "opacity" && { opacity: Press.opacity },
            pressed && feedback === "highlight" && { backgroundColor: MyTheme.glass }
          ]}
          {...rest}
        />
      );
    }
  )
);
AppPressable.displayName = "AppPressable";

export default AppPressable;
