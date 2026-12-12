import { pilotSha256 } from "./release-model-pilot-fixtures.mjs";

const dayMs = 86_400_000;
const required = [
  "start_time",
  "end_time",
  "start_time_iso",
  "end_time_iso",
  "amount_value",
  "amount_currency",
  "line_item",
  "project_id",
  "organization_id",
];
const invalid = () =>
  new Error("Pilot Cost CSV rows do not match the reviewed ledger.");

function* csvRows(text) {
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|$)/gy;
  let offset = 0;
  let row = [];
  while (offset < text.length || row.length) {
    field.lastIndex = offset;
    const match = field.exec(text);
    if (!match) throw invalid();
    offset = field.lastIndex;
    row.push(
      match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'),
    );
    if (match[3] !== ",") {
      yield row;
      row = [];
    }
  }
}

function bucketTime(epoch, iso) {
  if (
    !/^\d{1,12}$/u.test(epoch) ||
    !/^\d{4}-\d{2}-\d{2}T00:00:00(?:Z|\+00:00)?$/u.test(iso)
  )
    throw invalid();
  const time = Number(epoch) * 1000;
  if (
    time % dayMs !== 0 ||
    new Date(time).toISOString().slice(0, 19) !== iso.slice(0, 19)
  )
    throw invalid();
  return time;
}

function amountNano(value) {
  // The export can use scientific notation, including high-precision zeros.
  // Convert in decimal so no fractional nanodollar can be rounded away.
  const parts = /^(0|[1-9]\d*)(?:\.(\d+))?(?:[Ee]([+-]?\d{1,6}))?$/u.exec(
    value,
  );
  if (!parts) throw invalid();
  const [, whole, fractional = "", exponent = "0"] = parts;
  const digits = (whole + fractional).replace(/^0+/u, "");
  if (!digits) return 0n;
  const places = 9 + Number(exponent) - fractional.length;
  if (places >= 0) {
    if (places > 9) throw invalid();
    return BigInt(digits + "0".repeat(places));
  }
  const split = digits.length + places;
  if (split <= 0 || /[1-9]/u.test(digits.slice(split))) throw invalid();
  return BigInt(digits.slice(0, split));
}

export function verifyPilotCostCsv(bytes, reconciliation) {
  if (pilotSha256(bytes) !== reconciliation.archiveSha256)
    throw new Error(
      "Pilot original Cost archive differs from the independent review.",
    );
  const rows = csvRows(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  const headers = rows.next().value;
  if (
    !headers ||
    new Set(headers).size !== headers.length ||
    !required.every((key) => headers.includes(key))
  )
    throw invalid();
  const columns = Object.fromEntries(
    required.map((key) => [key, headers.indexOf(key)]),
  );
  const bucketColumns = new Set([
    columns.start_time,
    columns.end_time,
    columns.start_time_iso,
    columns.end_time_iso,
  ]);
  const dates = new Map();
  let populated = 0;
  let total = 0n;
  for (const row of rows) {
    if (row.length !== headers.length) throw invalid();
    const start = bucketTime(
      row[columns.start_time],
      row[columns.start_time_iso],
    );
    const end = bucketTime(row[columns.end_time], row[columns.end_time_iso]);
    if (
      end !== start + dayMs ||
      start < reconciliation.reportingStartUtc ||
      end > reconciliation.reportingEndExclusiveUtc
    )
      throw invalid();
    const value = row[columns.amount_value];
    const items = dates.get(start) ?? new Set();
    if (value === "") {
      if (
        items.size ||
        row.some((cell, index) => !bucketColumns.has(index) && cell !== "")
      )
        throw invalid();
      items.add(null);
    } else {
      const item = row[columns.line_item].trim();
      if (
        row[columns.amount_currency].toLowerCase() !== "usd" ||
        row[columns.project_id] !== reconciliation.scope.project ||
        row[columns.organization_id] !== reconciliation.scope.organization ||
        !item ||
        items.has(item) ||
        items.has(null)
      )
        throw invalid();
      items.add(item);
      populated++;
      total += amountNano(value);
    }
    dates.set(start, items);
  }
  const expectedDays =
    (reconciliation.reportingEndExclusiveUtc -
      reconciliation.reportingStartUtc) /
    dayMs;
  // Blank days represent reporting buckets only, never posting completeness.
  if (
    !populated ||
    !Number.isSafeInteger(expectedDays) ||
    dates.size !== expectedDays ||
    total !== reconciliation.visiblePostedUsd
  )
    throw invalid();
}
