import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { Editor, Intake, Results } from "../Casework";
import {
  api,
  ApiError,
  clearRecords,
  rememberDraft,
  rememberIncident,
  type Draft,
  type Incident,
  type Match,
} from "../data";

const fixture: Incident = {
  id: "fixture-id",
  original: "  मेरा बयान  ",
  analysis: {
    incident: {
      language: "hi",
      summary: "सारांश",
      facts: [],
      entities: [],
      keywords: [],
      categories: [],
      chronology: [],
    },
    uncertain: true,
    limitations: ["A detail needs review."],
    matches: [],
  },
};
const draft: Draft = {
  id: "fixture-draft",
  incident_id: fixture.id,
  body: "[Name]\nमेरा बयान",
  revision: 1,
};
function match(i: number): Match {
  return {
    section: {
      id: i + 100,
      act: "BNS",
      number: String(i + 1),
      title: "Fixture title " + i,
      original_text: "Fixture statute\n\nParagraph two",
      source: {
        sha256: "fixture",
        document: "fixture.pdf",
        edition: "Fixture edition",
        start_page: 2,
        end_page: 4,
      },
      source_notes: [{ page: 3, text: "Fixture note" }],
    },
    evidence: [
      {
        section_id: i + 100,
        condition_quote: "Fixture condition",
        incident_quote: "",
        status: "missing",
        explanation: "Fixture explanation",
      },
    ],
    explanation: "Fixture suggestion",
    ipc_mapping: { status: "source_unavailable", entries: [] },
  };
}
function open(path: string) {
  // jsdom's AbortSignal belongs to a different realm from Node's Request.
  // These in-memory routes have no loaders; fetch cancellation is tested separately.
  const NativeRequest = Request;
  vi.stubGlobal(
    "Request",
    class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(input, { ...init, signal: undefined });
      }
    },
  );
  const router = createMemoryRouter(
    [
      { path: "/analyze", element: <Intake /> },
      { path: "/incidents/:id", element: <Results /> },
      { path: "/drafts/:id", element: <Editor /> },
      { path: "/history", element: <p>History</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <RouterProvider router={router} future={{ v7_startTransition: true }} />,
  );
  return router;
}
function seed() {
  rememberIncident(fixture.id, "test-token");
  rememberDraft(fixture.id, draft.id);
}
afterEach(() => {
  cleanup();
  clearRecords();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("incident workspace", () => {
  it("preserves the exact account on failure and successful deliberate retry", async () => {
    const analyze = vi
      .spyOn(api, "analyze")
      .mockRejectedValueOnce(new ApiError(502, "Provider failed"))
      .mockResolvedValueOnce({ ...fixture, access_token: "test-token" });
    vi.spyOn(api, "incident").mockResolvedValue(fixture);
    open("/analyze");
    const field = screen.getByLabelText("Your account") as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: fixture.original } });
    fireEvent.click(screen.getByRole("button", { name: "Analyze incident" }));
    await screen.findByText("Provider failed");
    expect(field.value).toBe(fixture.original);
    fireEvent.click(screen.getByRole("button", { name: "Analyze incident" }));
    await screen.findByRole("heading", { name: "Incident analysis" });
    expect(analyze).toHaveBeenLastCalledWith(fixture.original);
    expect(api.incident).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "The analysis returned no BNS section matches for this account.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Generate complaint draft" }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Revise account for a new analysis" }),
    );
    expect(
      ((await screen.findByLabelText("Your account")) as HTMLTextAreaElement)
        .value,
    ).toBe(fixture.original);
  });
  it.each([1, 3, 4])(
    "renders exactly %i suggestions with source and evidence",
    async (count) => {
      seed();
      vi.spyOn(api, "incident").mockResolvedValue({
        ...fixture,
        analysis: {
          ...fixture.analysis,
          matches: Array.from({ length: count }, (_, i) => match(i)),
        },
      });
      open("/incidents/" + fixture.id);
      const read = await screen.findAllByRole("button", {
        name: "Read statutory text",
      });
      expect(read).toHaveLength(count);
      fireEvent.click(read[count - 1]);
      await screen.findByText(/Fixture note/);
      expect(screen.getAllByText("Mapping source unavailable")).toHaveLength(
        count,
      );
      expect(
        screen.getAllByText("No incident quotation supplied."),
      ).toHaveLength(count);
      expect(screen.getByRole("link", { name: "Open draft" })).toBeTruthy();
    },
  );
  it("disables analysis while a response is pending", async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const analyze = vi.spyOn(api, "analyze").mockImplementation(async () => {
      await pending;
      return { ...fixture, access_token: "test-token" };
    });
    vi.spyOn(api, "incident").mockResolvedValue(fixture);
    open("/analyze");
    fireEvent.change(screen.getByLabelText("Your account"), {
      target: { value: "Maine incident dekha." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze incident" }));
    const button = screen.getByRole("button", {
      name: "Analyzing incident…",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(analyze).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await screen.findByRole("heading", { name: "Incident analysis" });
  });
  it("creates a draft on demand once and opens the saved letter", async () => {
    rememberIncident(fixture.id, "test-token");
    vi.spyOn(api, "incident").mockResolvedValue(fixture);
    vi.spyOn(api, "draft").mockResolvedValue(draft);
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const generate = vi.spyOn(api, "generate").mockImplementation(async () => {
      await pending;
      return draft;
    });
    open("/incidents/" + fixture.id);
    const button = await screen.findByRole("button", {
      name: "Generate complaint draft",
    });
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(
      (
        screen.getByRole("button", {
          name: "Generating draft…",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(button);
    expect(generate).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(
      (
        (await screen.findByLabelText(
          "Complaint letter",
        )) as HTMLTextAreaElement
      ).value,
    ).toBe(draft.body);
  });
  it("avoids protected reads on a missing-token deep link", () => {
    const read = vi.spyOn(api, "draft");
    open("/drafts/unknown");
    expect(
      screen.getByRole("heading", { name: "Session access needed" }),
    ).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
  });
  it("requires explicit conflict recovery before save and authenticated export", async () => {
    seed();
    vi.spyOn(api, "incident").mockResolvedValue(fixture);
    vi.spyOn(api, "draft")
      .mockResolvedValueOnce(draft)
      .mockResolvedValueOnce({
        ...draft,
        body: "Concurrent revision",
        revision: 2,
      });
    const mine = "Local edits\nबयान";
    const save = vi
      .spyOn(api, "save")
      .mockRejectedValueOnce(new ApiError(409, "Conflict"))
      .mockResolvedValueOnce({ ...draft, body: mine, revision: 3 });
    const pdf = vi
      .spyOn(api, "pdf")
      .mockRejectedValue(new ApiError(503, "Renderer unavailable"));
    open("/drafts/" + draft.id);
    const field = (await screen.findByLabelText(
      "Complaint letter",
    )) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: mine } });
    fireEvent.click(screen.getByRole("button", { name: "Save and export" }));
    await screen.findByText("Concurrent revision");
    expect(field.value).toBe(mine);
    expect(save).toHaveBeenCalledWith(draft.id, mine, 1, "test-token");
    expect(pdf).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep my edits" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and export" }));
    await screen.findByText("Renderer unavailable");
    expect(save).toHaveBeenLastCalledWith(draft.id, mine, 2, "test-token");
    expect(pdf).toHaveBeenCalledWith(draft.id, "test-token");
    expect(screen.getByText("Revision 3")).toBeTruthy();
  });
  it("blocks navigation with unsaved edits and supports staying in the editor", async () => {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true;
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false;
      },
    });
    seed();
    vi.spyOn(api, "incident").mockResolvedValue(fixture);
    vi.spyOn(api, "draft").mockResolvedValue(draft);
    const router = open("/drafts/" + draft.id);
    const field = (await screen.findByLabelText(
      "Complaint letter",
    )) as HTMLTextAreaElement;
    await screen.findByRole("link", { name: "Review analysis" });
    fireEvent.change(field, { target: { value: "uncommitted" } });
    fireEvent.click(screen.getByRole("link", { name: "Review analysis" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stay in editor" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(field.value).toBe("uncommitted");
    expect(router.state.location.pathname).toBe("/drafts/" + draft.id);
  });
});
