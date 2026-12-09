import { buildApp } from "./app.js";
import { loadEnvironment } from "./config.js";
import { packagedVoiceRuntimeSeconds } from "./voice/settings.js";

const app = await buildApp(
  loadEnvironment(process.env, packagedVoiceRuntimeSeconds),
);
await app.ready();
const studioPath =
  /^\/api\/(?:auth|dashboard|projects|interviews|claims|artifacts)(?:\/|$)/;
app.server.prependListener("request", (request) => {
  if (!request.url?.startsWith("/api/")) return;
  const url = new URL(request.url, "http://localhost");
  const target = url.searchParams.get("__studio_route");
  if (!target) return;
  if (
    url.pathname === "/api/studio" &&
    studioPath.test(target) &&
    !/[?#\\]/.test(target) &&
    new URL(target, "http://localhost").pathname === target
  ) {
    url.pathname = target;
  } else if (!studioPath.test(url.pathname)) {
    return;
  }
  url.searchParams.delete("__studio_route");
  request.url = url.pathname + url.search;
});
export default app.server;
