import { runEvaluation, supplierInterview } from "./evaluation.js";

const mode = process.argv[2];
if (mode === "simulate") {
  process.stdout.write(
    JSON.stringify(await supplierInterview(), null, 2) + "\n",
  );
} else if (mode === "evaluate") {
  const report = await runEvaluation();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.results.some((scenario) => scenario.failures.length > 0))
    process.exitCode = 1;
} else {
  throw new Error("Expected simulate or evaluate");
}
