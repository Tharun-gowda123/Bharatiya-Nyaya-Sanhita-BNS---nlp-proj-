// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Library, MappingPanel, SectionPage } from "../Library";
import { api, type Provision } from "../data";

vi.mock("../data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../data")>();
  return {
    ...actual,
    api: { sections: vi.fn(), section: vi.fn(), mapping: vi.fn() },
  };
});

const provision: Provision = {
  id: 801,
  number: "12",
  act: "BNS",
  title: "परीक्षण शीर्षक",
  original_text: "Fixture text.\n\nदूसरा अनुच्छेद।",
  source: {
    document: "Test fixture.pdf",
    edition: "Test edition",
    start_page: 5,
    end_page: 6,
    sha256: "test-digest",
  },
  source_notes: [{ page: 5, text: "Fixture source note." }],
};

function open(path = "/library") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/library" element={<Library />} />
        <Route path="/library/:id" element={<SectionPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Statute library", () => {
  it("routes using the record ID and keeps the text readable if mapping fails", async () => {
    vi.mocked(api.sections).mockResolvedValue([provision]);
    vi.mocked(api.section).mockResolvedValue(provision);
    vi.mocked(api.mapping).mockRejectedValue(
      new Error("Mapping request failed."),
    );
    open();
    const link = await screen.findByRole("link", { name: /Section 12/ });
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(link.getAttribute("href")).toBe("/library/801");
    fireEvent.click(link);
    expect(await screen.findByText("Mapping request failed.")).toBeTruthy();
    expect(screen.getByRole("article").textContent).toContain(
      provision.original_text,
    );
    expect(screen.getByText(/Fixture source note/)).toBeTruthy();
    expect(api.mapping).toHaveBeenCalledWith(801, expect.any(AbortSignal));
    vi.mocked(api.mapping).mockResolvedValue({
      status: "no_direct_equivalent",
      entries: [],
    });
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("No direct IPC equivalent")).toBeTruthy();
  });

  it("paginates through an exact-size page and empty next page and filters only loaded records", async () => {
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...provision,
      id: 801 + index,
      number: String(index + 1),
    }));
    vi.mocked(api.sections).mockImplementation(async (_act, _limit, offset) =>
      offset ? [] : firstPage,
    );
    open();
    await screen.findByText("Records 1–20");
    expect(
      (screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "missing title" },
    });
    await screen.findByText("No matches on this page");
    expect(api.sections).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("End of the list")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    await screen.findByText("Records 1–20");
  });

  it("keeps an obsolete BNS response from replacing an empty IPC selection", async () => {
    let resolveOld!: (value: Provision[]) => void;
    vi.mocked(api.sections).mockImplementation((act) =>
      act === "BNS"
        ? new Promise((resolve) => {
            resolveOld = resolve;
          })
        : Promise.resolve([]),
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "IPC" }));
    expect(await screen.findByText("No IPC sections available")).toBeTruthy();
    resolveOld([provision]);
    await waitFor(() => expect(screen.queryByText(provision.title)).toBeNull());
  });

  it("shows the unavailable-source state separately from no equivalent", () => {
    render(
      <MappingPanel mapping={{ status: "source_unavailable", entries: [] }} />,
    );
    expect(screen.getByText("Mapping source unavailable")).toBeTruthy();
    expect(screen.queryByText("No direct IPC equivalent")).toBeNull();
  });

  it("displays both mapping entries and their individual source citations", () => {
    render(
      <MappingPanel
        mapping={{
          status: "mapped",
          entries: [
            {
              ipc_number: "A",
              relation: "Test relation A",
              source: "Fixture reference A",
              quote: "Fixture quotation A",
            },
            {
              ipc_number: "B",
              relation: "Test relation B",
              source: provision.source,
              quote: "Fixture quotation B",
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("IPC mapping available")).toBeTruthy();
    expect(screen.getByText("IPC section A")).toBeTruthy();
    expect(screen.getByText("IPC section B")).toBeTruthy();
    expect(screen.getByText("Fixture reference A")).toBeTruthy();
    expect(
      screen.getByText(/Test fixture.pdf · Test edition · pp. 5–6/),
    ).toBeTruthy();
    expect(screen.getByText("Fixture quotation A")).toBeTruthy();
    expect(screen.getByText("Fixture quotation B")).toBeTruthy();
  });
});
