import * as React from "react";
import { Tabs } from "expo-router";
import { TabScene } from "@/components/tab-scene";
import { failedDrafts } from "@/lib/drafts/returning";
import { hasKeptLines } from "@/lib/journal/kept-lines";

function startOfUnsaved() {
  return {
    planner: failedDrafts("capture-planner").length > 0,
    inbox: failedDrafts("new-note").length > 0,
    journal: hasKeptLines(),
  };
}

/**
 * Variant B brings its own chrome: a paper background, no native
 * header, and a slim custom bottom bar instead of the tab bar.
 */
export default function TabsLayout() {
  const [unsaved] = React.useState(startOfUnsaved);
  return (
    <Tabs
      screenLayout={({ children }) => <TabScene>{children}</TabScene>}
      screenOptions={{
        headerShown: false,
        tabBarStyle: { display: "none" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Lists" }} />
      <Tabs.Screen name="planner" options={{ title: "Planner", lazy: !unsaved.planner }} />
      <Tabs.Screen name="inbox" options={{ title: "Inbox Notes", lazy: !unsaved.inbox }} />
      <Tabs.Screen name="journal" options={{ title: "Journal", lazy: !unsaved.journal }} />
    </Tabs>
  );
}
