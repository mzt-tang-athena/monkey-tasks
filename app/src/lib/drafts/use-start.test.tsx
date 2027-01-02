import * as React from "react";
import { act, render, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepDraft, keptDrafts, type CaptureFields, type Draft } from "./draft-file";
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

vi.mock("@/lib/notifications", () => ({
  takeAlertResponse: () => {
    const taken = phone.alert;
    phone.alert = null;
    return taken;
  },
}));

async function startWithADiscardedRender() {
  const { promise, resolve } = Promise.withResolvers<void>();
  const alerts: unknown[] = [];
  const Screen = () => {
    React.use(promise);
    return null;
  };
  const Root = () => {
    alerts.push(useStart());
    return <Screen />;
  };
  await act(async () => {
    render(
      <React.Suspense>
        <Root />
      </React.Suspense>,
    );
  });
  await act(async () => resolve());
  expect(alerts.length).toBeGreaterThan(1);
  return alerts.at(-1);
}

const capture = { text: "Buy milk", references: [], target: null, day: "2026-10-28" };
const drafts: { draft: Draft; page: string | null }[] = [
  { draft: { kind: "capture-lists", id: 1, place: "open", fields: capture }, page: null },
  {
    draft: { kind: "capture-planner", id: 1, place: "open", fields: capture },
    page: "/planner?day=2026-10-28",
  },
  {
    draft: { kind: "new-note", id: 1, place: "open", fields: { title: "", body: "Pack socks" } },
    page: "/inbox",
  },
];

beforeEach(() => {
  phone.opened = "/";
  phone.alert = null;
  phone.navigate.mockReset();
  endReturn();
});

describe("a first render that React throws away", () => {
  it("still brings the draft back", async () => {
    keepDraft(drafts[2].draft);
    await startWithADiscardedRender();

    expect(phone.navigate).toHaveBeenCalledWith("/inbox");
    expect(returnedDraft("new-note")?.fields).toEqual(drafts[2].draft.fields);
  });

  it("still opens the alert the user tapped", async () => {
    const tapped = { uri: "memory://vault/Tasks/Call mum.md" };
    phone.alert = tapped;

    expect(await startWithADiscardedRender()).toBe(tapped);
  });
});

it("hides every open draft after an alert", () => {
  drafts.forEach(({ draft }, index) => keepDraft({ ...draft, id: index + 1 }));
  phone.alert = { uri: "memory://vault/Tasks/Call mum.md" };
  renderHook(() => useStart()).unmount();
  renderHook(() => useStart());

  expect(phone.navigate).not.toHaveBeenCalled();
  expect(drafts.map(({ draft }) => returnedDraft(draft.kind))).toEqual([null, null, null]);
  expect(keptDrafts().map(({ place }) => place)).toEqual(["hidden", "hidden", "hidden"]);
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

  it("stays as it was when a Planner capture comes back", () => {
    selectList("Finance");
    const fields = { ...capture, target: { kind: "list", name: "Work" } } as CaptureFields;
    keepDraft({ kind: "capture-planner", id: 1, place: "open", fields });
    renderHook(() => useStart());

    expect(renderHook(() => useSelectedList()).result.current).toBe("Finance");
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
    const tapped = { uri: "memory://vault/Tasks/Call mum.md" };
    phone.alert = tapped;
    const { result } = renderHook(() => useStart());

    expect(result.current).toBe(tapped);
    expectWaiting();
  });

  it("still waits when a new activity follows the alert", () => {
    keepDraft(draft);
    phone.alert = { uri: "memory://vault/Tasks/Call mum.md" };
    renderHook(() => useStart()).unmount();
    renderHook(() => useStart());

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

  it("still waits on the next plain start after a link", () => {
    keepDraft(draft);
    phone.opened = "/settings";
    renderHook(() => useStart()).unmount();
    phone.opened = "/";
    renderHook(() => useStart());

    expectWaiting();
    expect(waitingDraft(draft.kind)?.place).toBe("hidden");
  });
});
