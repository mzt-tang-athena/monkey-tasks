import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepDraft, type CaptureFields, type Draft } from "./draft-file";
import { selectList, useSelectedList } from "@/lib/selected-list";
import { endReturn, returnedDraft, waitingDraft } from "./returning";
import { useStart } from "./use-start";

const phone = vi.hoisted(() => ({
  opened: "/",
  alert: null as { uri: string } | null,
  navigate: vi.fn(),
}));

vi.mock("expo-router", () => ({
  router: { navigate: phone.navigate },
  usePathname: () => phone.opened,
}));

vi.mock("@/lib/notifications", () => ({ takeAlertResponse: () => phone.alert }));

const capture = { text: "Buy milk", references: [], target: null, day: "2026-10-28" };
const drafts: { draft: Draft; page: string | null }[] = [
  { draft: { kind: "capture-lists", id: 1, open: true, fields: capture }, page: null },
  {
    draft: { kind: "capture-planner", id: 1, open: true, fields: capture },
    page: "/planner?day=2026-10-28",
  },
  {
    draft: { kind: "new-note", id: 1, open: true, fields: { title: "", body: "Pack socks" } },
    page: "/inbox",
  },
];

beforeEach(() => {
  phone.opened = "/";
  phone.alert = null;
  phone.navigate.mockReset();
  endReturn();
});

describe("the list a capture comes back on", () => {
  const openedOn = (fields: Partial<CaptureFields>) => {
    selectList("Finance");
    keepDraft({ ...drafts[0].draft, fields: { ...capture, ...fields } } as Draft);
    renderHook(() => useStart());
    return renderHook(() => useSelectedList()).result.current;
  };

  it.each([
    [{ kind: "main" }, "Main"],
    [{ kind: "board" }, "Board"],
    [{ kind: "today" }, "Today"],
    [{ kind: "list", name: "Work" }, "Work"],
  ] as const)("is the one on its pill: %o", (target, tab) => {
    expect(openedOn({ target, day: null })).toBe(tab);
  });

  it("is Today when it was typed there, whatever its pill", () => {
    expect(openedOn({ target: { kind: "main" }, day: "2026-10-26" })).toBe("Today");
  });

  it("stays as it was when a link wins", () => {
    phone.opened = "/journal";
    expect(openedOn({ target: { kind: "main" }, day: null })).toBe("Finance");
  });
});

describe.each(drafts)("a start with a $draft.kind draft", ({ draft, page }) => {
  function expectWaiting() {
    expect(phone.navigate).not.toHaveBeenCalled();
    expect(returnedDraft(draft.kind)).toBeNull();
    expect(waitingDraft(draft.kind)?.fields).toEqual(draft.fields);
  }

  it("opens the draft on its own page", () => {
    keepDraft(draft);
    renderHook(() => useStart());

    expect(phone.navigate.mock.calls).toEqual(page == null ? [] : [[page]]);
    expect(returnedDraft(draft.kind)?.fields).toEqual(draft.fields);
  });

  it("gives way to the alert the user tapped", () => {
    keepDraft(draft);
    phone.alert = { uri: "memory://vault/Tasks/Call mum.md" };
    const { result } = renderHook(() => useStart());

    expect(result.current).toBe(phone.alert);
    expectWaiting();
  });

  it.each(["/settings", "/journal", "/planner", "/task/a"])(
    "gives way to a link to %s",
    (opened) => {
      keepDraft(draft);
      phone.opened = opened;
      renderHook(() => useStart());

      expectWaiting();
    },
  );
});
