import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App.js";

describe("Handovr shell", () => {
  it("renders navigation and brand", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<App />);
    expect(screen.getByText("handovr.")).toBeInTheDocument();
    expect(screen.getByRole("navigation")).toHaveTextContent("Dashboard");
    expect(screen.getByRole("navigation")).toHaveTextContent(
      "Knowledge artifacts",
    );
    await waitFor(() =>
      expect(screen.getByText(/Backend unavailable/)).toBeInTheDocument(),
    );
  });

  it("loads backend information", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          name: "Handovr",
          displayName: "handovr.",
          tagline: "Human expertise. Captured.",
          apiVersion: "v1",
        }),
      }),
    );
    render(<App />);
    await waitFor(() =>
      expect(screen.getByText("Backend v1 connected")).toBeInTheDocument(),
    );
  });

  it("handles backend failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<App />);
    await waitFor(() =>
      expect(screen.getByText(/Backend unavailable/)).toBeInTheDocument(),
    );
  });
});
