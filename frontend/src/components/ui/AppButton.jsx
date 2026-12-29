import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View } from "react-native";

import { LinearGradient } from "expo-linear-gradient";

import { Press, Spring } from "@/constants/Motion";
import { Radius } from "@/constants/Radius";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { addOpacity } from "@/utils/colorHelpers";

import AppLoadingSpinner from "./AppLoadingSpinner";
import AppText from "./AppText";

const AppButton = memo(
  ({
    title,
    onPress,
    variant = "primary", // 'primary' | 'secondary' | 'outline' | 'ghost' | 'link' | 'danger'
    size = "md", // 'sm' | 'md' | 'lg' | 'xl' (xl: großer runder Icon-Button, 64 px)
    icon, // z.B. <Ionicons ... />
    iconPosition = "left",
    loading = false,
    disabled = false,
    style,
    fullWidth = false,
    accessibilityLabel
  }) => {
    const MyTheme = useAppTheme();
    const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
    const [scaleAnim] = useState(() => new Animated.Value(1));
    const reduceMotion = useReducedMotion();

    const handlePressIn = useCallback(() => {
      if (reduceMotion) return;
      Animated.spring(scaleAnim, {
        toValue: Press.scaleButton,
        ...Spring.pressIn,
        useNativeDriver: Platform.OS !== "web"
      }).start();
    }, [scaleAnim, reduceMotion]);

    const handlePressOut = useCallback(() => {
      if (reduceMotion) return;
      Animated.spring(scaleAnim, {
        toValue: 1,
        ...Spring.pressOut,
        useNativeDriver: Platform.OS !== "web"
      }).start();
    }, [scaleAnim, reduceMotion]);

    const isPrimary = variant === "primary";
    const isSecondary = variant === "secondary";
    const isOutline = variant === "outline";
    const isGhost = variant === "ghost";
    const isLink = variant === "link";
    const isDanger = variant === "danger";
    const isDisabled = disabled || loading;
    const isIconOnly = Boolean(icon) && !title;

    useEffect(() => {
      if (__DEV__ && isIconOnly && !accessibilityLabel) {
        const iconName = icon?.props?.name ? ` (Icon: "${icon.props.name}")` : "";
        console.warn(
          `[AppButton] Icon-Only-Button${iconName} hat kein "accessibilityLabel". Bitte ergänze eine Beschreibung für Screenreader.`
        );
      }
    }, [isIconOnly, accessibilityLabel, icon]);

    const getTextColor = () => {
      if (disabled) return MyTheme.textMuted;
      if (isPrimary) return MyTheme.textOnAccent;
      if (isSecondary) return MyTheme.text;
      if (isOutline) return MyTheme.accent;
      if (isGhost) return MyTheme.textMuted;
      if (isLink) return MyTheme.accent;
      if (isDanger) return MyTheme.text;
      return MyTheme.text;
    };

    return (
      <Animated.View style={[{ transform: [{ scale: scaleAnim }], width: fullWidth ? "100%" : undefined }, style]}>
        <Pressable
          onPress={onPress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          disabled={isDisabled}
          hitSlop={isIconOnly && size === "sm" ? 8 : undefined}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel || title}
          accessibilityState={{ disabled: isDisabled, busy: loading }}
          style={[
            styles.base,
            styles[size],
            isIconOnly && styles[`${size}IconOnly`],
            isSecondary && styles.secondary,
            isOutline && styles.outline,
            (isGhost || isLink) && styles.ghost,
            isDanger && styles.danger,
            isDisabled && styles.disabled
          ]}
        >
          {isPrimary && !isDisabled && (
            <LinearGradient
              colors={[addOpacity(MyTheme.accent, 1), addOpacity(MyTheme.accent, 0.75)]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          )}

          {loading ? (
            <AppLoadingSpinner size="small" />
          ) : (
            <View style={[styles.content, iconPosition === "right" && styles.contentReverse]}>
              {icon && icon}

              {Boolean(title) && (
                <AppText bold type={size === "sm" ? "small" : "body"} style={{ color: getTextColor() }}>
                  {title}
                </AppText>
              )}
            </View>
          )}
        </Pressable>
      </Animated.View>
    );
  }
);
AppButton.displayName = "AppButton";

const getStyles = (theme) =>
  StyleSheet.create({
    base: {
      borderRadius: Radius.full,
      justifyContent: "center",
      alignItems: "center",
      overflow: "hidden",
      position: "relative"
    },
    content: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: Spacing.sm,
      zIndex: 1,
      elevation: 1
    },
    contentReverse: {
      flexDirection: "row-reverse"
    },
    sm: { paddingVertical: Spacing.xs + 2, paddingHorizontal: Spacing.sm + 4 },
    md: { paddingVertical: Spacing.sm + 2, paddingHorizontal: Spacing.md },
    lg: { paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl },
    smIconOnly: { width: 32, height: 32, paddingHorizontal: 0, paddingVertical: 0 },
    mdIconOnly: { width: 42, height: 42, paddingHorizontal: 0, paddingVertical: 0 },
    lgIconOnly: { width: 52, height: 52, paddingHorizontal: 0, paddingVertical: 0 },
    xl: { paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl },
    xlIconOnly: { width: 64, height: 64, paddingHorizontal: 0, paddingVertical: 0 },
    secondary: {
      backgroundColor: theme.glass
    },
    outline: {
      borderWidth: 1,
      borderColor: theme.accent
    },
    ghost: {
      backgroundColor: "transparent"
    },
    danger: {
      borderWidth: 1,
      borderColor: theme.error
    },
    disabled: {
      backgroundColor: theme.border,
      opacity: Press.disabledButtonOpacity
    }
  });

export default AppButton;
