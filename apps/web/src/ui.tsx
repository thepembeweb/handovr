import { useRef, useEffect, type ReactNode, type FormEvent } from "react";
import { ApiError } from "./api.js";

export const label = (value: string) =>
  value.replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
export const date = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
export const projectUrl = (id: string) => "/projects/" + encodeURIComponent(id);
export const interviewUrl = (project: string, interview: string) =>
  projectUrl(project) + "/interviews/" + encodeURIComponent(interview);

export function Badge({
  value,
  children,
}: {
  value: string;
  children?: ReactNode;
}) {
  const tone = [
    "approved",
    "completed",
    "succeeded",
    "granted",
    "addressed",
    "ready",
    "direct",
    "committed",
    "supported_resolution",
  ].includes(value)
    ? "green"
    : [
          "stale",
          "unknown",
          "inferred",
          "pending",
          "partial",
          "awaiting_authorization",
          "retry_scheduled",
          "publication_uncertain",
          "reassess_resolution",
        ].includes(value)
      ? "amber"
      : [
            "failed",
            "withdrawn",
            "rejected",
            "critical",
            "cancelled",
            "locked",
          ].includes(value)
        ? "red"
        : "neutral";
  return <span className={"badge " + tone}>{children ?? label(value)}</span>;
}

export function Header({
  title,
  detail,
  actions,
  crumb,
}: {
  title: string;
  detail?: ReactNode;
  actions?: ReactNode;
  crumb?: ReactNode;
}) {
  return (
    <header className="page-header">
      {crumb && <div className="breadcrumb">{crumb}</div>}
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          {detail && <p>{detail}</p>}
        </div>
        {actions && <div className="actions">{actions}</div>}
      </div>
    </header>
  );
}
export function Panel({
  title,
  actions,
  children,
  className = "",
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"panel " + className}>
      {(title || actions) && (
        <div className="panel-header">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
export function State({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state">
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
      {action}
    </div>
  );
}
export function Failure({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  const specific = error instanceof ApiError ? error : undefined;
  const title =
    specific?.code === "consent_withdrawn"
      ? "Consent withdrawn"
      : specific?.code === "consent_required"
        ? "Evidence unavailable"
        : specific?.code === "revision_conflict"
          ? "Revision conflict"
          : "Request could not be completed";
  return (
    <div role="alert" className="notice error">
      <strong>{title}</strong>
      <p>{specific?.message ?? "Studio could not complete this operation."}</p>
      {specific?.fields.length ? (
        <p>Check {specific.fields.map(label).join(", ")}.</p>
      ) : null}
      {specific?.correlationId && (
        <small>Request {specific.correlationId}</small>
      )}
      {retry && (
        <button
          type="button"
          className="button secondary small"
          onClick={retry}
        >
          Try again
        </button>
      )}
    </div>
  );
}
export function Loading() {
  return (
    <div role="status" className="notice">
      Loading Studio data…
    </div>
  );
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-label={title}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button
          type="button"
          className="button quiet"
          onClick={onClose}
          aria-label="Close dialog"
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function formValues(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}
export function generationLabel(
  job: {
    status: string;
    publication?: string | undefined;
    attempt: number;
    availableAt: string;
  } | null,
) {
  if (!job) return "not_queued";
  if (job.publication === "uncertain" && job.status !== "succeeded")
    return "publication_uncertain";
  if (job.status === "pending" && job.attempt > 0) return "retry_scheduled";
  return job.status;
}
