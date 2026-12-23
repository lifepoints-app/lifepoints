import React, { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, StyleSheet, View } from "react-native";

import { useRouter } from "expo-router";

import { useActiveRuns } from "@/api/runs/useRuns";
import { useTasks } from "@/api/tasks/useTasks";
import AnimatedScreenList from "@/components/layout/AnimatedScreenList";
import TaskItem from "@/components/tasks/TaskItem";
import SectionHeader from "@/components/ui/SectionHeader";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import { useTaskActions } from "@/hooks/useTaskActions";
import useStore from "@/store/useStore";
import { triggerHaptic } from "@/utils/haptics";
import { capitalize } from "@/utils/textHelpers";

import EmptyView from "../ui/EmptyView";

const EMPTY_TASKS = [];

const CatalogTab = ({ scrollY, onOpenInstaTracking }) => {
  const MyTheme = useAppTheme();
  const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
  const router = useRouter();
  const { t } = useTranslation(["tasks", "common"]);
  const showInstaTrackingModal = useStore((state) => state.showInstaTrackingModal);
  const { trackTask, completeTask } = useTaskActions();
  const { data, isLoading, isError, refetch } = useTasks();
  const tasks = data ?? EMPTY_TASKS;
  // Laufende Tasks markieren (gleiche Query wie der Today-Tab, stimmt also auch auf einem zweiten Gerät)
  const { data: activeRuns } = useActiveRuns();
  const activeTaskIds = useMemo(() => new Set(activeRuns?.map((run) => String(run.id))), [activeRuns]);

  const listData = useMemo(() => {
    if (isError) {
      return [{ id: "error_state", type: "error_state" }];
    }

    if (!isLoading && !tasks.length) {
      return [{ id: "empty_state", type: "empty_state" }];
    }
    const uniqueCategories = [
      ...new Set(
        tasks.flatMap((task) => {
          if (!task.category) return [];
          return Array.isArray(task.category) ? task.category : [task.category];
        })
      )
    ];

    const groupedCategories = uniqueCategories
      .map((categoryName) => {
        const categoryTasks = tasks.filter((task) => {
          if (!task.category) return false;
          return Array.isArray(task.category) ? task.category.includes(categoryName) : task.category === categoryName;
        });

        return {
          id: `cat_row_${categoryName}`,
          type: "category_row",
          title: capitalize(categoryName),
          data: categoryTasks
        };
      })
      .filter((cat) => cat.data.length > 0);

    return groupedCategories;
  }, [tasks, isError, isLoading]);

  const renderHorizontalTaskItem = useCallback(
    ({ item }) => (
      <View style={styles.horizontalTaskContainer}>
        <TaskItem
          id={item.id}
          isLoading={isLoading}
          isActive={activeTaskIds.has(String(item.id))}
          title={item.title}
          description={item.description}
          lp={item.lifepoints}
          progress={item.progress}
          icon={item.icon}
          requiresInput={item.requiresInput}
          onTrack={() => trackTask(item)}
          onInstaTrack={() => {
            if (showInstaTrackingModal) {
              onOpenInstaTracking(item);
            } else {
              const completed = completeTask(item);
              if (!completed) return;
              triggerHaptic("success");
              router.push({
                pathname: "/task-completed",
                params: { title: completed.title, completionRef: completed.completionRef, redirectUrl: "/(tabs)/tasks" }
              });
            }
          }}
          onNavigate={() => router.push(`/task/${item.id}`)}
        />
      </View>
    ),
    [isLoading, activeTaskIds, showInstaTrackingModal, onOpenInstaTracking, trackTask, completeTask, router, styles]
  );

  const renderItem = useCallback(
    ({ item, index }) => {
      const topOffset = { marginTop: Spacing.md };
      switch (item.type) {
        case "error_state":
          return (
            <View style={[styles.paddedContent, topOffset]}>
              <EmptyView
                icon="infoCircle"
                iconColor={MyTheme.error}
                title={t("Could not load tasks")}
                description={t("Please check your internet connection and try again.")}
                actionTitle={t("Try again")}
                onAction={refetch}
              />
            </View>
          );
        case "empty_state":
          return (
            <View style={[styles.paddedContent, topOffset]}>
              <EmptyView
                icon="flower"
                iconColor={MyTheme.accent}
                title={t("No tasks available")}
                description={t(
                  "We are currently updating our challenges. But hey, you can shape LifePoints by suggesting a task."
                )}
                actionTitle={t("Refresh")}
                onAction={refetch}
              />
            </View>
          );
        case "category_row":
          return (
            <View style={[styles.categoryRow, index === 0 && topOffset]}>
              <SectionHeader title={item.title} isLoading={isLoading} style={styles.paddedContent} />
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={item.data}
                keyExtractor={(taskItem) => String(taskItem?.id)}
                renderItem={renderHorizontalTaskItem}
                contentContainerStyle={styles.horizontalListPadding}
                snapToInterval={280 + Spacing.md}
                snapToAlignment="start"
                decelerationRate="fast"
              />
            </View>
          );
        default:
          return null;
      }
    },
    [isLoading, renderHorizontalTaskItem, t, styles, MyTheme, refetch]
  );

  return (
    <AnimatedScreenList
      scrollY={scrollY}
      data={listData}
      keyExtractor={(item) => item?.id.toString()}
      renderItem={renderItem}
      withTopPadding={false}
    />
  );
};

const getStyles = () =>
  StyleSheet.create({
    paddedContent: {
      paddingHorizontal: Spacing.md
    },
    categoryRow: {
      marginBottom: Spacing.lg
    },
    horizontalListPadding: {
      paddingHorizontal: Spacing.md
    },
    horizontalTaskContainer: {
      width: 280,
      marginRight: Spacing.md
    }
  });

export default CatalogTab;
