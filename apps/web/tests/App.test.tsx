import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.js";

const session = {
  username: "manager",
  userId: "user:fixture",
  expiresAt: "2026-12-09T23:59:00Z",
  csrfToken: "A".repeat(43),
};
const dashboard = {
  projects: 0,
  awaiting: 0,
  active: 0,
  completed: 0,
  review: 0,
  gaps: 0,
  published: 0,
  activity: [],
};
const response = (json: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => json,
});
afterEach(() => vi.unstubAllGlobals());

describe("Handovr shell", () => {
  it("renders navigation and brand for a trusted manager session", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (path: string) =>
          response(
            path === "/api/auth/session"
              ? session
              : path.startsWith("/api/projects")
                ? { items: [], after: null }
                : dashboard,
          ),
        ),
    );
    render(<App />);
    expect(
      await screen.findByRole("navigation", { name: "Primary navigation" }),
    ).toHaveTextContent("Dashboard");
    expect(screen.getByRole("navigation")).toHaveTextContent("Artifacts");
    expect(
      screen.getByRole("link", { name: "Handovr dashboard" }),
    ).toHaveTextContent("handovr.");
  });
  it("renders authorized application data on the dashboard", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (path: string) =>
          response(
            path === "/api/auth/session"
              ? session
              : path.startsWith("/api/projects")
                ? { items: [], after: null }
                : { ...dashboard, projects: 7 },
          ),
        ),
    );
    render(<App />);
    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(screen.getByText("No activity yet")).toBeInTheDocument();
  });
  it("handles backend failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<App />);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Studio could not reach the API",
      ),
    );
  });
});
