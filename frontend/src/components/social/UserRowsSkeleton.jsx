import { StyleSheet, View } from "react-native";

import AppSkeleton from "@/components/ui/AppSkeleton";
import BaseCard from "@/components/ui/BaseCard";
import { Spacing } from "@/constants/Spacing";

// Platzhalter für eine Karte mit Nutzern (Folge ich, Vorschläge, Suche), Maße wie FriendRow
export default function UserRowsSkeleton({ rows = 3, testID }) {
  return (
    <BaseCard>
      <View testID={testID}>
        {Array.from({ length: rows }, (_, index) => (
          <View key={index} style={styles.row}>
            <AppSkeleton width={40} height={40} radius="round" />
            <View style={styles.text}>
              <AppSkeleton width="60%" height={14} />
              <AppSkeleton width="40%" height={12} />
            </View>
            <AppSkeleton width={72} height={28} radius="round" />
          </View>
        ))}
      </View>
    </BaseCard>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingVertical: Spacing.sm
  },
  text: {
    flex: 1,
    gap: Spacing.sm
  }
});
