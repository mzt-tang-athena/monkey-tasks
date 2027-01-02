import * as React from "react";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { dropDraft, failureOf, keepDraft, type CaptureFields } from "@/lib/drafts/draft-file";
import { openUnderAdd } from "@/lib/drafts/open-under-add";
import { isSending, markSending, waitingDrafts } from "@/lib/drafts/returning";
import { SendsContext, isSentKind, type SentDraft } from "@/lib/drafts/sends";
import type { UnsavedEntry } from "@/lib/unsaved/queue";
import { useReportUnsaved } from "@/lib/unsaved/use-report-unsaved";
import { useCreateNote } from "@/stores/inbox-notes/mutations/use-create-note";
import { useCaptureTask } from "@/stores/tasks/mutations/use-capture-task";
import { todayIso } from "@/utils/dates";
import { parseCapture } from "./parse";

function nameOf({ fields }: SentDraft): string {
  const typed = "body" in fields ? fields.title.trim() || fields.body : fields.text;
  return typed.trim().split("\n")[0];
}

const without = (id: number) => (old: SentDraft[]) => old.filter((each) => each.id !== id);

export function SendsProvider({ children }: { children: React.ReactNode }) {
  const captureTask = useCaptureTask();
  const createNote = useCreateNote();
  const [unsaved, setUnsaved] = React.useState(() =>
    waitingDrafts()
      .filter(isSentKind)
      .filter(({ failure, place }) => failure != null || place === "hidden"),
  );

  const capture = async ({ text, references, target, day, sentAt }: CaptureFields) => {
    const at = sentAt == null ? new Date() : new Date(sentAt);
    const parsed = parseCapture(text, at);
    const to = target ?? { kind: "main" };
    const due = to.kind === "today" ? todayIso(at) : day ?? undefined;
    if (parsed != null) {
      await captureTask(parsed, to, due, references);
    }
  };

  const send = useStableCallback(async (sent: SentDraft): Promise<boolean> => {
    if (isSending(sent)) {
      return false;
    }
    const settle = markSending(sent);
    setUnsaved(without(sent.id));
    const { fields } = sent;
    try {
      await ("body" in fields
        ? createNote({ title: fields.title.trim(), body: fields.body })
        : capture(fields));
      dropDraft(sent);
      return true;
    } catch (error) {
      const kept: SentDraft = { ...sent, place: "closed", failure: failureOf(error) };
      keepDraft(kept);
      setUnsaved((old) => [...old, kept]);
      return false;
    } finally {
      settle();
    }
  });

  const entryOf = (draft: SentDraft): UnsavedEntry => {
    const name = nameOf(draft);
    const isNote = draft.kind === "new-note";
    const dismiss = () => {
      keepDraft({ ...draft, place: "closed", failure: undefined });
      setUnsaved(without(draft.id));
    };
    if (draft.failure == null) {
      const what = isNote ? "new note" : "new task";
      return {
        key: `${draft.kind}-${draft.id}`,
        failedAt: draft.id,
        message: `${name} is not added yet.`,
        quote: name,
        tone: "info",
        actions: [
          {
            label: "Open",
            accessibilityLabel: `open the unsaved ${what}`,
            onPress: () => openUnderAdd(draft),
          },
          {
            label: "Dismiss",
            accessibilityLabel: `dismiss the unsaved ${what}`,
            onPress: dismiss,
          },
        ],
      };
    }
    return {
      key: `${draft.kind}-${draft.id}`,
      failedAt: draft.failure.at,
      message: `${name} is not saved.`,
      quote: name,
      reason: draft.failure.message,
      actions: [
        {
          label: "Retry",
          accessibilityLabel: isNote ? "retry note capture" : "retry capture",
          onPress: () => void send(draft),
        },
        {
          label: "Dismiss",
          accessibilityLabel: isNote ? "dismiss note failure" : "dismiss capture failure",
          onPress: dismiss,
        },
      ],
    };
  };
  useReportUnsaved("sends", unsaved.map(entryOf));

  const failed = useStableCallback(() => unsaved.filter(({ failure }) => failure != null));
  const sends = React.useMemo(
    () => ({
      failed,
      onScreen: ({ id }: Pick<SentDraft, "id">) => setUnsaved(without(id)),
      send,
    }),
    [failed, send],
  );
  return <SendsContext.Provider value={sends}>{children}</SendsContext.Provider>;
}
