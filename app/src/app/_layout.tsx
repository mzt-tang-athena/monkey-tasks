import { memo, useEffect, useState } from "react";
import { Stack } from "expo-router";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { makeQueryClient } from "@/lib/react-query";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { VaultProvider } from "@/lib/vault/vault-provider";
import { ErrorBoundary } from "@/components/error-boundary";
import { BarSpaceProvider } from "@/components/bottom-bar/bar-space";
import { CelebrationProvider } from "@/components/motion/celebration";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { OverlayHost } from "@/components/ui/overlay-host";
import { SendsProvider } from "@/features/capture/sends-provider";
import { CommandPaneProvider } from "@/features/command/command-pane-provider";
import { NoteEditsProvider } from "@/features/inbox-notes/note-edits-provider";
import { TaskEditorProvider } from "@/features/task-editor/task-editor-provider";
import { ThemedStatusBar } from "@/theme/status-bar";
import { ThemeProvider } from "@/theme/theme-provider";
import { useStart } from "@/lib/drafts/use-start";
import { installErrorAlert } from "@/lib/errors";
import { installCrashTestHooks } from "@/lib/crash-test-hooks";
import { openTask } from "@/lib/task-route";
import { addAlertResponseListener, type AlertResponse } from "@/lib/notifications";
import { acknowledgeRing } from "@/stores/tasks/reminder-sync";
import { SNOOZE_BUTTON } from "@/lib/alerts/actions";
import { requestSnooze } from "@/lib/alerts/snooze-request";
import { SnoozeHost } from "@/features/snooze/snooze-sheet";
import { performAlertPress, pressOf } from "@/stores/tasks/alert-actions";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { TASKS_KEY } from "@/stores/tasks/query";
import { defaultAdapter } from "@/lib/vault/default-adapter";
import { markOnce } from "@/lib/startup-marks";
import { probeTaskDb } from "@/stores/tasks/db-probe";
import { startTaskSync } from "@/lib/sync/task-sync";

// Before anything renders: a release build closes on the first
// uncaught error, and a closed app cannot report what broke.
installErrorAlert();
installCrashTestHooks();

/**
 * A tap on an alert clears the group it rang for and opens its task.
 * The listener covers a tap while the app runs; the stored response
 * covers the tap that started the app. A button never opens the task:
 * the app runs it here, and the background task runs it when no screen
 * is up. Either way one press acts once. Snooze is the exception: it
 * opens the app on its own sheet, and the sheet's choice is the press.
 */
function useAlertResponses(queryClient: QueryClient, first: AlertResponse | null): void {
  useEffect(() => {
    const handle = (alert: AlertResponse) => {
      if (alert.button === SNOOZE_BUTTON) {
        requestSnooze({
          uri: alert.uri,
          base: alert.base,
          name: alert.name,
          key: alert.key,
          at: Date.now(),
        });
        return;
      }
      if (alert.button != null) {
        const press = pressOf(alert);
        if (press != null) {
          // The app is in front, so this listener runs the press.
          recordBreadcrumb("press", "listener");
          void performAlertPress(defaultAdapter(), press).then(() =>
            queryClient.invalidateQueries({ queryKey: [TASKS_KEY] }),
          );
        }
        return;
      }
      if (alert.base != null) {
        void acknowledgeRing({ uri: alert.uri, base: alert.base });
      }
      openTask(alert.uri);
    };
    if (first != null) {
      handle(first);
    }
    const subscription = addAlertResponseListener(handle);
    return () => subscription.remove();
  }, [first, queryClient]);
}

export default function RootLayout() {
  return <App firstAlert={useStart()} />;
}

const App = memo(function App({ firstAlert }: { firstAlert: AlertResponse | null }) {
  markOnce("root-render");
  // One client per app instance. Building it during render would throw the
  // cache away on every render, and every mounted query would refetch.
  const [queryClient] = useState(() => makeQueryClient());
  useAlertResponses(queryClient, firstAlert);
  useEffect(() => {
    void probeTaskDb("screen");
  }, []);
  useEffect(() => startTaskSync(), []);

  return (
    // Gestures only fire on native when the tree sits under this root.
    <GestureHandlerRootView style={styles.root}>
      {/* The keyboard provider tracks the real keyboard height on the
          device. Android with edge to edge never resizes the window for
          the keyboard, so the app has to know the height itself. */}
      <KeyboardProvider>
        {/* One palette for every screen, sheet and toast, so a switch
            repaints the whole tree without a remount. */}
        <ThemeProvider>
          {/* The system bar's icons read the palette, so a switch
              repaints them without a restart. */}
          <ThemedStatusBar />
          {/* Render errors inside a screen show the boundary panel
              instead of unmounting to a blank app. It wraps the data
              layer so a provider that throws still renders the panel.
              installErrorAlert above still covers errors thrown
              outside render. */}
          <ErrorBoundary>
            <QueryClientProvider client={queryClient}>
              {/* The vault the store reads: SAF on a phone, the memory
                  vault in the browser (ADR 0037). */}
              <VaultProvider>
                <TasksProvider>
                  {/* Menus, sheets and toasts draw here, above every
                      screen, in one z order (ADR 0040). */}
                  <OverlayHost>
                    {/* The page burst sits above the screen, and the bar
                        sits inside one. This provider hands the bar's
                        height up, so the burst can stop at its top. */}
                    <BarSpaceProvider>
                      {/* Every surface that can tick sits inside the
                          celebration: the screens, the command pane and
                          the editor sheet. The burst is an overlay, so it
                          needs the host above it. */}
                      <CelebrationProvider>
                        <CommandPaneProvider>
                          {/* The task editor sheet and its toasts draw over
                              every screen, so a write outlives the sheet
                              that started it. */}
                          <UnsavedProvider>
                            <TaskEditorProvider>
                              <NoteEditsProvider>
                                <SendsProvider>
                                  <Stack>
                                    <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                                    <Stack.Screen name="dev" options={{ title: "Diagnostics" }} />
                                    {/* The screen draws its own back button, so the
                                        stack's header never covers the page. */}
                                    <Stack.Screen name="settings" options={{ headerShown: false }} />
                                  </Stack>
                                </SendsProvider>
                              </NoteEditsProvider>
                              <SnoozeHost />
                            </TaskEditorProvider>
                          </UnsavedProvider>
                        </CommandPaneProvider>
                      </CelebrationProvider>
                    </BarSpaceProvider>
                  </OverlayHost>
                </TasksProvider>
              </VaultProvider>
            </QueryClientProvider>
          </ErrorBoundary>
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
});
