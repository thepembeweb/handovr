import { useEffect, useState } from "react";
import { studioErrorSchema } from "@handovr/contracts";

interface Validator<T> {
  parse(value: unknown): T;
}
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly correlationId?: string,
    readonly fields: string[] = [],
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  schema: Validator<T>,
  options?: {
    method: "POST" | "DELETE";
    body?: unknown;
    csrf?: string;
  },
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(12000);
  let response: Response;
  try {
    response = await fetch("/api" + path, {
      credentials: "same-origin",
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(options && {
        method: options.method,
        headers: {
          ...(options.body !== undefined && {
            "Content-Type": "application/json",
          }),
          ...(options.csrf && { "X-CSRF-Token": options.csrf }),
        },
        ...(options.body !== undefined && {
          body: JSON.stringify(options.body),
        }),
      }),
    });
  } catch {
    throw new ApiError("unavailable", "Studio could not reach the API.");
  }
  if (response.status === 401 && !path.startsWith("/auth/"))
    window.dispatchEvent(new Event("studio-session-expired"));
  try {
    const body: unknown = await response.json();
    if (response.ok) return schema.parse(body);
    const rejected = studioErrorSchema.parse(body).error;
    throw new ApiError(
      rejected.code,
      rejected.message,
      rejected.correlationId,
      rejected.fields,
    );
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      "unavailable",
      "Studio received an unavailable or unexpected response.",
    );
  }
}

type Resource<T> = { value?: T; error?: ApiError; loading: boolean };
export function useResource<T>(
  path: string | null,
  schema: Validator<T>,
  pollWhen?: (value: T) => boolean,
) {
  const [result, setResult] = useState<Resource<T>>({ loading: Boolean(path) });
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let pollYet = false;
    const load = () => {
      void api(path, schema, undefined, controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) {
            pollYet = pollWhen?.(value) === true;
            setResult({ value, loading: false });
          }
        })
        .catch((error: ApiError) => {
          if (!controller.signal.aborted) {
            if (error.code === "unauthenticated") pollYet = false;
            setResult({ error, loading: false });
          }
        });
    };
    load();
    const timer = pollWhen
      ? window.setInterval(() => {
          if (pollYet && !document.hidden) load();
        }, 8000)
      : undefined;
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [path, schema, refresh, pollWhen]);
  return { ...result, reload: () => setRefresh((version) => version + 1) };
}

export const encoded = encodeURIComponent;
export function endpoint(parent: string, id: string, tail = "") {
  return parent + "/" + encoded(id) + tail;
}
