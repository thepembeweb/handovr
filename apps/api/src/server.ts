import { buildApp } from "./app.js";
import { loadEnvironment } from "./config.js";

try {
  const environment = loadEnvironment();
  const app = await buildApp(environment);
  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down");
    await app.close();
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  await app.listen({ port: environment.PORT, host: "0.0.0.0" });
} catch {
  console.error(
    "Handovr could not start. Check the port and configured environment.",
  );
  process.exitCode = 1;
}
