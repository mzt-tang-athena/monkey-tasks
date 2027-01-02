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
import { ReportSendsCutShort } from "./components/report-sends-cut-short";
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
      .filter(({ failure, place }) => failure != null || place === "hidden" || place === "sent"),
  );

  const capture = async ({ text, references, target, day, sentAt }: CaptureFields) => {
    const at = sentAt == null ? new Date() : new Date(sentAt);
    const parsed = parseCapture(text, at);
    const to = target ?? { kind: "main" };
    const due = to.kind === "today" ? todayIso(at) : day ?? undefined;
    if (parsed != null) {
      await captureTask(parsed, to, due, references, at);
    }
  };

  const send = useStableCallback(async (draft: SentDraft): Promise<boolean> => {
    if (isSending(draft)) {
      return false;
    }
    const settle = markSending(draft);
    const sentAt = draft.fields.sentAt ?? Date.now();
    const sent = {
      ...draft,
      place: "sent",
      failure: undefined,
      fields: { ...draft.fields, sentAt },
    } as SentDraft;
    keepDraft(sent);
    setUnsaved(without(sent.id));
    const { fields } = sent;
    try {
      await ("body" in fields
        ? createNote({ title: fields.title.trim(), body: fields.body }, new Date(sentAt))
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

  const entryOf = (draft: SentDraft, says = "is not added yet."): UnsavedEntry => {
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
        message: `${name} ${says}`,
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
  const cutShort = unsaved.filter(({ place }) => place === "sent");
  useReportUnsaved(
    "sends",
    unsaved.filter((draft) => !cutShort.includes(draft)).map((draft) => entryOf(draft)),
  );
  const onLanded = (draft: SentDraft) => {
    dropDraft(draft);
    setUnsaved(without(draft.id));
  };

  const failed = useStableCallback(() => unsaved.filter(({ failure }) => failure != null));
  const sends = React.useMemo(
    () => ({
      failed,
      onScreen: ({ id }: Pick<SentDraft, "id">) => setUnsaved(without(id)),
      send,
    }),
    [failed, send],
  );
  return (
    <SendsContext.Provider value={sends}>
      {children}
      {cutShort.length === 0 ? null : (
        <ReportSendsCutShort sends={cutShort} entryOf={entryOf} onLanded={onLanded} />
      )}
    </SendsContext.Provider>
  );
}
