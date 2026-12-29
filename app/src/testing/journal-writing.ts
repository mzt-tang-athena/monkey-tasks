import { useJournalWriting as useWriting } from "@/features/journal/hooks/use-journal-writing";

const nothing = () => {};

export function useJournalWriting(...args: Parameters<typeof useWriting>) {
  const writing = useWriting(...args);
  const { failure, toast: message } = writing;
  const toast =
    message != null
      ? { ...message, waits: false, retry: failure?.retry ?? nothing }
      : failure != null
        ? { ...failure, waits: true }
        : null;
  return { ...writing, toast, dismiss: toast?.dismiss ?? nothing };
}
