import { evaluateArtifacts } from "./artifact-evaluation.js";
const report = evaluateArtifacts();
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
