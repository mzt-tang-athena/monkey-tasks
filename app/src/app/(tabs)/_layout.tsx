import { Tabs } from "expo-router";
import { TabScene } from "@/components/tab-scene";

/**
 * Variant B brings its own chrome: a paper background, no native
 * header, and a slim custom bottom bar instead of the tab bar.
 */
export default function TabsLayout() {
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
      <Tabs.Screen name="journal" options={{ title: "Journal" }} />
    </Tabs>
  );
}
