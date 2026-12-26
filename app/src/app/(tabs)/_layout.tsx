import * as React from "react";
import { Tabs } from "expo-router";
import { TabScene } from "@/components/tab-scene";
import { hasKeptLines } from "@/lib/journal/kept-lines";

/**
 * Variant B brings its own chrome: a paper background, no native
 * header, and a slim custom bottom bar instead of the tab bar.
 */
export default function TabsLayout() {
  const [lineWaits] = React.useState(hasKeptLines);
  return (
    <Tabs
      screenLayout={({ children }) => <TabScene>{children}</TabScene>}
      screenOptions={{
        headerShown: false,
        tabBarStyle: { display: "none" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Lists" }} />
      <Tabs.Screen name="planner" options={{ title: "Planner" }} />
      <Tabs.Screen name="inbox" options={{ title: "Inbox Notes" }} />
      <Tabs.Screen name="journal" options={{ title: "Journal", lazy: !lineWaits }} />
    </Tabs>
  );
}
