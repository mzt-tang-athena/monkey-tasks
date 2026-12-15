import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { loadSyncConfig, normalizeServerUrl, saveSyncConfig } from "@/lib/sync/config";
import { describeLastSync, describeUnsent } from "@/lib/sync/format";
import { readProbeTitle, syncProbeOn, writeProbeTitle } from "@/lib/sync/probe";
import { taskSync } from "@/lib/sync/task-sync";
import { useSyncStatus } from "@/lib/sync/use-sync-status";
import { spacing, touchTarget, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";

function readProbeTitleSafely(): string | null {
  try {
    return readProbeTitle();
  } catch {
    return null;
  }
}

/**
 * The sync status and its two settings, in the Sync section. The server
 * and token live in the device's keystore, never in the vault or the
 * repo. The status lines read the database's meta table, so they agree
 * with a headless press that pushed while the app was closed.
 */
export function SyncCard() {
  const { styles } = useThemedStyles(makeStyles);
  const { status, now } = useSyncStatus();
  const saved = React.useMemo(() => loadSyncConfig(), []);
  const [url, setUrl] = React.useState(saved?.url ?? "");
  const [token, setToken] = React.useState(saved?.token ?? "");
  const [urlError, setUrlError] = React.useState<string | null>(null);
  const [tokenError, setTokenError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [, redraw] = React.useReducer((count: number) => count + 1, 0);

  const syncNow = React.useCallback(async () => {
    setBusy(true);
    try {
      await taskSync().sync();
    } finally {
      setBusy(false);
    }
  }, []);

  const save = React.useCallback(() => {
    setUrlError(null);
    setTokenError(null);
    if (url.trim() === "" && token.trim() === "") {
      saveSyncConfig(null);
      void syncNow();
      return;
    }
    const address = normalizeServerUrl(url);
    if (address === null) {
      setUrlError("Enter the server address, like http://100.64.0.1:8790");
      return;
    }
    if (token.trim() === "") {
      setTokenError("Enter the token");
      return;
    }
    saveSyncConfig({ url: address, token: token.trim() });
    setUrl(address);
    void syncNow();
  }, [url, token, syncNow]);

  const probeTitle = syncProbeOn ? readProbeTitleSafely() : null;
  const configured = status?.configured ?? saved !== null;

  return (
    <View testID="sync-card">
      <View style={styles.infoRow}>
        <Text style={styles.infoLabel}>Last sync</Text>
        <Text style={styles.infoValue} testID="sync-last">
          {status === null ? "Unknown" : describeLastSync(status.lastSync, now)}
        </Text>
      </View>
      <View style={styles.divider} />
      <View style={styles.infoRow}>
        <Text style={styles.infoLabel}>Not sent yet</Text>
        <Text style={styles.infoValue} testID="sync-unsent">
          {status === null ? "Unknown" : describeUnsent(status.unsent)}
        </Text>
      </View>
      <View style={styles.divider} />
      <View style={styles.infoRow}>
        <Text style={styles.infoLabel}>Last error</Text>
        <Text style={styles.infoValue} testID="sync-error">
          {status?.error ?? "None"}
        </Text>
      </View>
      <View style={styles.divider} />
      <View style={styles.field}>
        <TextField
          label="Server"
          value={url}
          onChangeText={setUrl}
          placeholder="http://100.64.0.1:8790"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          hint="The tasks server on the tailnet."
          error={urlError}
        />
        <TextField
          label="Token"
          value={token}
          onChangeText={setToken}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          error={tokenError}
        />
        <View style={styles.actions}>
          <Button
            variant="text"
            label="Save"
            accessibilityLabel="Save sync settings"
            onPress={save}
          />
          <Button
            variant="text"
            tone="muted"
            label="Sync now"
            accessibilityLabel="Sync now"
            disabled={!configured || busy}
            busy={busy}
            onPress={() => void syncNow()}
          />
        </View>
        <Text style={styles.fieldHint}>
          A change you make saves here first. It reaches the server when
          the phone can.
        </Text>
      </View>
      {syncProbeOn ? (
        <>
          <View style={styles.divider} />
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Probe row</Text>
            <Text style={styles.infoValue} testID="sync-probe-title">
              {probeTitle ?? "none"}
            </Text>
            <Button
              variant="text"
              label="Write probe"
              accessibilityLabel="Write probe"
              onPress={() => {
                writeProbeTitle();
                redraw();
              }}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    field: {
      gap: spacing.s,
      padding: spacing.m,
    },
    fieldLabel: {
      ...type.eyebrow,
      color: colors.inkMuted,
    },
    fieldHint: {
      ...type.caption,
      color: colors.inkMuted,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.hairline,
    },
    infoRow: {
      minHeight: touchTarget,
      justifyContent: "center",
      gap: 2,
      paddingHorizontal: spacing.m,
      paddingVertical: spacing.s,
    },
    infoLabel: {
      ...type.eyebrow,
      color: colors.inkMuted,
    },
    infoValue: {
      ...type.meta,
      color: colors.ink,
    },
    actions: {
      flexDirection: "row",
      gap: spacing.s,
    },
  }),
});
