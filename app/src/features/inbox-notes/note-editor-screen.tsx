import * as React from "react";
import {
  Platform,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from "react-native";
import { KeyboardAwareScrollView, useKeyboardState } from "react-native-keyboard-controller";
import { Stack, useIsFocused, useNavigation, useRoute } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/ui/banner";
import { TextInput } from "@/components/ui/text-input";
import { ToastFloor } from "@/components/ui/toast";
import { useRouteId } from "@/hooks/use-route-id";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { RETURN_SETTLED_MS } from "@/lib/drafts/returning";
import { fieldText } from "@/lib/inbox-notes/body-text";
import { splitNote, toInboxNote, type InboxNote } from "@/lib/inbox-notes/model";
import { vaultIdle } from "@/lib/vault/read-gate";
import { useVault } from "@/lib/vault/vault-provider";
import { isGone, useInboxNotes } from "@/stores/inbox-notes/use-inbox-notes";
import {
  measure,
  pageGutter,
  radius,
  spacing,
  type,
  type Palette,
} from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import { closeEditor, useBackSaves } from "./hooks/use-back-saves";
import { useNoteEdits } from "./hooks/use-note-edits";

// The browser's own outline fights the editor's caret on web.
const noFocusOutline = Platform.select({
  web: { outlineStyle: "none" } as unknown as TextStyle,
  default: {},
});

type Page =
  | { kind: "loading" }
  | { kind: "open"; text: string }
  | { kind: "unread"; message: string };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The note route: one encoded vault uri segment. */
export default function NoteEditorScreen() {
  const { styles } = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const uri = useRouteId();
  const inbox = useInboxNotes();
  const typed = useNoteEdits().of(uri)?.draft.fields;
  const note =
    inbox.notes.find((held) => held.uri === uri) ??
    (typed == null || isGone(inbox, typed) ? null : toInboxNote(typed, ""));

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      {note == null ? (
        <>
          <EditorBar saving={false} canSave={false} onSave={() => {}} onCancel={closeEditor} />
          <View style={styles.holder}>
            <Text style={styles.empty}>
              {inbox.status === "loading"
                ? "Opening note..."
                : "That note is no longer in Inbox."}
            </Text>
          </View>
        </>
      ) : (
        <NoteEditor key={note.uri} note={note} />
      )}
    </View>
  );
}

/**
 * The editor. It reads the file fresh on open, so the guard compares
 * against the text the user actually saw. The frontmatter is an opaque
 * head; only the body is editable.
 */
function NoteEditor({ note }: { note: InboxNote }) {
  const { styles, colors } = useThemedStyles(makeStyles);
  const { adapter } = useVault();
  const client = useQueryClient();
  const edits = useNoteEdits();
  const focused = useIsFocused();
  const keyboard = useKeyboardState((state) => state.height);
  const toastFloor = React.useContext(ToastFloor);
  const [page, setPage] = React.useState<Page>({ kind: "loading" });

  const { uri, fileName } = note;
  const edit = edits.of(uri);
  const save = edit?.save ?? { kind: "idle" };
  const saving = save.kind === "saving";
  const opened = edit?.draft.fields.base ?? (page.kind === "open" ? page.text : null);
  const body = edit?.draft.fields.text ?? (opened == null ? null : splitNote(opened).body);

  const write = () => edits.save(uri, (text) => setPage({ kind: "open", text }));
  const { leave, leaveAfter } = useBackSaves({ changed: edit != null, save: write });
  const saveNote = () => leaveAfter(write);

  const landed = useStableCallback((text: string) => {
    edits.read(uri, text);
    setPage({ kind: "open", text });
  });
  const read = React.useCallback(async () => {
    try {
      // The read joins the vault queue, so it never lands over a write.
      await vaultIdle(client);
      setPage({ kind: "loading" });
      landed(await adapter.read(uri));
      return true;
    } catch (caught) {
      setPage({ kind: "unread", message: messageOf(caught) });
      return false;
    }
  }, [adapter, client, landed, uri]);

  React.useEffect(() => {
    // The file is the external system here. Every state change lands
    // after the read's await, never during the effect's render pass.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read();
  }, [read]);

  const settle = useStableCallback(() => edits.settle(uri));
  React.useEffect(() => {
    const timer = setTimeout(settle, RETURN_SETTLED_MS);
    return () => clearTimeout(timer);
  }, [settle]);

  const navigation = useNavigation();
  const { name, params } = useRoute();
  const comeBack = useStableCallback(() =>
    navigation.dispatch({
      type: "POP_TO",
      payload: { name, params },
      target: navigation.getState()?.key,
    }),
  );
  const hold = useStableCallback(edits.hold);
  React.useEffect(() => hold({ uri, focused, comeBack }), [comeBack, focused, hold, uri]);

  const reload = async () => {
    if (await read()) {
      edits.discard(uri);
    }
  };
  const cancel = () => {
    edits.discard(uri);
    leave();
  };

  return (
    <>
      <EditorBar
        saving={saving}
        canSave={edit != null}
        onSave={saveNote}
        onCancel={cancel}
      />
      {save.kind === "changed" ? (
        <View style={styles.alert}>
          <View style={styles.conflict} role="alert">
            <Text style={styles.conflictTitle}>This note changed</Text>
            <Text style={styles.conflictText}>
              Another app changed this note after you opened it. Nothing was
              overwritten.
            </Text>
            <View style={styles.conflictActions}>
              <Button
                variant="text"
                label="Save a copy"
                accessibilityLabel="save a copy of the draft"
                onPress={() => leaveAfter(() => edits.saveCopy(uri))}
              />
              <Button
                variant="text"
                label="Reload note"
                accessibilityLabel="reload the note, discarding the draft"
                onPress={() => void reload()}
              />
              <Button
                variant="text"
                label="Keep editing"
                accessibilityLabel="keep editing the draft"
                onPress={() => edits.keepEditing(uri)}
              />
            </View>
          </View>
        </View>
      ) : null}
      {save.kind === "failed" ? (
        <View style={styles.alert}>
          <Banner
            tone="danger"
            lines={[save.message]}
            actions={[
              {
                label: "Retry save",
                accessibilityLabel: "retry saving the note",
                onPress: saveNote,
              },
            ]}
          />
        </View>
      ) : null}
      {page.kind === "unread" && save.kind !== "failed" ? (
        <View style={styles.alert}>
          <Banner
            tone="danger"
            lines={[page.message]}
            actions={[
              {
                label: "Retry",
                accessibilityLabel: "retry opening the note",
                onPress: () => void read(),
              },
            ]}
          />
        </View>
      ) : null}
      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bottomOffset={spacing.l + Math.max(0, toastFloor - keyboard)}
      >
        <Text style={styles.title}>{note.title}</Text>

        {opened == null || body == null ? (
          page.kind === "loading" ? (
            <Text style={styles.empty}>Opening note...</Text>
          ) : null
        ) : (
          <TextInput
            style={[styles.body, noFocusOutline]}
            value={fieldText(body)}
            onChangeText={(next) => edits.type({ uri, fileName }, opened, next)}
            multiline
            textAlignVertical="top"
            placeholder="Write a note"
            placeholderTextColor={colors.inkFaint}
            selectionColor={colors.accent}
            accessibilityLabel="note body"
            editable={!saving}
          />
        )}
      </KeyboardAwareScrollView>
    </>
  );
}

/** Cancel and Save, on the page grid. */
function EditorBar({
  saving,
  canSave,
  onSave,
  onCancel,
}: {
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  return (
    <View style={styles.bar}>
      <Button
        variant="text"
        tone="muted"
        label="Cancel"
        accessibilityLabel="cancel editing"
        onPress={onCancel}
      />
      <View style={styles.spacer} />
      <Button
        label={saving ? "Saving" : "Save"}
        accessibilityLabel="save note"
        onPress={onSave}
        disabled={saving || !canSave}
        busy={saving}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.paper,
    },
    bar: {
      maxWidth: measure,
      width: "100%",
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: pageGutter,
      paddingVertical: spacing.m,
      gap: spacing.s,
    },
    spacer: {
      flex: 1,
    },
    scroll: {
      flex: 1,
    },
    content: {
      maxWidth: measure,
      width: "100%",
      alignSelf: "center",
      paddingHorizontal: pageGutter,
      paddingBottom: spacing.xxxl,
      gap: spacing.l,
    },
    title: {
      ...type.title,
      fontWeight: "600",
      color: colors.ink,
    },
    holder: {
      paddingHorizontal: pageGutter,
      paddingTop: spacing.xl,
    },
    empty: {
      ...type.body,
      color: colors.inkMuted,
    },
    alert: {
      maxWidth: measure,
      width: "100%",
      alignSelf: "center",
      paddingHorizontal: pageGutter,
      paddingBottom: spacing.m,
    },
    conflict: {
      gap: spacing.xs,
      padding: spacing.m,
      borderRadius: radius,
      backgroundColor: colors.dangerSoft,
    },
    conflictTitle: {
      ...type.control,
      fontWeight: "600",
      color: colors.danger,
    },
    conflictText: {
      ...type.meta,
      color: colors.danger,
    },
    conflictActions: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: spacing.s,
    },
    body: {
      ...type.body,
      minHeight: 280,
      color: colors.ink,
      padding: spacing.m,
      borderRadius: radius,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairline,
      backgroundColor: colors.surface,
    },
  }),
});
