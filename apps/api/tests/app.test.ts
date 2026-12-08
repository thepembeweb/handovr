import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadEnvironment } from "../src/config.js";
import { redactSensitiveFields } from "../src/logging.js";

describe("Handovr API", () => {
  it("returns health", async () => {
    const app = await buildApp({ NODE_ENV: "test" });
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok", app: "handovr" });
    expect(response.headers["x-correlation-id"]).toBeTruthy();
  });

  it("returns application info without provider credentials", async () => {
    const app = await buildApp({
      NODE_ENV: "test",
      OPENAI_API_KEY: "secret",
      TWILIO_AUTH_TOKEN: "secret",
    });
    const response = await app.inject({ method: "GET", url: "/api/v1/info" });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain("secret");
    expect(response.json().providerStatus).toEqual({
      database: "not_configured",
      openai: "configured",
      twilio: "configured",
    });
  });

  it("preserves provider status as not configured for absent credentials", async () => {
    const app = await buildApp({ NODE_ENV: "test" });
    const response = await app.inject({ method: "GET", url: "/api/v1/info" });
    expect(response.json().providerStatus).toEqual({
      database: "not_configured",
      openai: "not_configured",
      twilio: "not_configured",
    });
  });

  it("redacts sensitive fields", () => {
    expect(
      redactSensitiveFields({
        authorization: "Bearer secret",
        safe: "visible",
      }),
    ).toEqual({
      authorization: "[REDACTED]",
      safe: "visible",
    });
  });

  it("validates default environment", () => {
    expect(loadEnvironment({}).INTERVIEW_DEFAULT_DURATION_SECONDS).toBe(900);
  });

  it.each([
    { PORT: "65536" },
    { PORT: "0" },
    { INTERVIEW_DEFAULT_DURATION_SECONDS: "0" },
    { INTERVIEW_MAX_DURATION_SECONDS: "-1" },
    { INTERVIEW_DEFAULT_DURATION_SECONDS: "9007199254740992" },
    {
      INTERVIEW_DEFAULT_DURATION_SECONDS: "1801",
      INTERVIEW_MAX_DURATION_SECONDS: "1800",
    },
  ])("rejects invalid environment %o", (input) => {
    expect(() => loadEnvironment(input)).toThrow();
  });
  it("applies the same validation to explicit overrides", async () => {
    await expect(buildApp({ PORT: 65536 })).rejects.toThrow();
    await expect(
      buildApp({
        INTERVIEW_DEFAULT_DURATION_SECONDS: 1801,
        INTERVIEW_MAX_DURATION_SECONDS: 1800,
      }),
    ).rejects.toThrow();
  });
});
