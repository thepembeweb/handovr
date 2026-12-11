import { z } from "zod";

const nanodollarsPerUsd = 1_000_000_000n;

export const usdNano = z
  .string()
  .regex(/^(?:0|[1-9][0-9]*)\.[0-9]{9}$/u)
  .transform((value) => BigInt(value.replace(".", "")));

export function parseUsdNano(value) {
  return usdNano.parse(value);
}

export function formatUsdNano(value) {
  if (typeof value !== "bigint" || value < 0n)
    throw new TypeError("USD requires a nonnegative bigint nanodollar amount.");
  const dollars = value / nanodollarsPerUsd;
  const nanos = value % nanodollarsPerUsd;
  return `${dollars}.${nanos.toString().padStart(9, "0")}`;
}
