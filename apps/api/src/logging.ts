const sensitiveKeys = [
  "authorization",
  "cookie",
  "password",
  "secret",
  "token",
  "apiKey",
  "databaseUrl",
  "twilio",
  "openai",
];

export function redactSensitiveFields<T>(value: T): T {
  if (Array.isArray(value))
    return value.map((item) => redactSensitiveFields(item)) as T;
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(
      value as Record<string, unknown>,
    )) {
      result[key] = sensitiveKeys.some((sensitive) =>
        key.toLowerCase().includes(sensitive.toLowerCase()),
      )
        ? "[REDACTED]"
        : redactSensitiveFields(nested);
    }
    return result as T;
  }
  return value;
}
