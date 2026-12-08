import { buildApp } from "./app.js";
import { loadEnvironment } from "./config.js";
import { packagedVoiceRuntimeSeconds } from "./voice/settings.js";

const app = await buildApp(
  loadEnvironment(process.env, packagedVoiceRuntimeSeconds),
);
await app.ready();
export default app.server;
