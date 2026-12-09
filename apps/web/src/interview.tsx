import { useState } from "react";
import {
  discoveryDimensionIdSchema,
  studioDiscoverySchema,
  studioInterviewSchema,
  studioInvitationSchema,
  studioProjectDetailSchema,
  studioTranscriptSchema,
  studioTurnSchema,
  studioTraceSchema,
  studioExecutionSchema,
  type StudioInterview,
  type StudioSession,
} from "@handovr/contracts";
import { api, encoded, endpoint, useResource } from "./api.js";
import {
  Badge,
  date,
  Dialog,
  Failure,
  generationLabel,
  Header,
  interviewUrl,
  label,
  Loading,
  Panel,
  projectUrl,
  State,
} from "./ui.js";
import { Artifacts } from "./artifacts.js";
import { Review } from "./review.js";

const tabs = [
  { id: "overview", label: "Overview" },
  { id: "transcript", label: "Transcript" },
  { id: "artifacts", label: "Artifacts" },
  { id: "review", label: "Claim review" },
  { id: "trace", label: "Execution trace" },
];
const search = () => new URLSearchParams(window.location.search);
const activeWork = (interview: StudioInterview) =>
  ["connecting", "awaiting_consent", "active"].includes(interview.status) ||
  ["pending", "leased"].includes(interview.generation?.status ?? "");

export function Interview({
  session,
  projectId,
  interviewId,
  tab,
}: {
  session: StudioSession;
  projectId: string;
  interviewId: string;
  tab: string | undefined;
}) {
  const path = endpoint("/interviews", interviewId);
  const result = useResource(path, studioInterviewSchema, activeWork);
  const project = useResource(
    endpoint("/projects", projectId),
    studioProjectDetailSchema,
  );
  const base = interviewUrl(projectId, interviewId);
  if (result.error)
    return <Failure error={result.error} retry={result.reload} />;
  if (!result.value) return <Loading />;
  const item = result.value;
  if (item.projectId !== projectId)
    return (
      <State
        title="Interview unavailable"
        action={<a href={projectUrl(projectId)}>Return to project</a>}
      />
    );
  const screen = tab ?? "overview";
  return (
    <>
      <Header
        title={
          item.participantName
            ? "Interview with " + item.participantName
            : "Interview"
        }
        detail={
          <>
            <Badge value={item.status} />
            <span className="inline-detail">
              Created {date(item.createdAt)}
            </span>
          </>
        }
        crumb={
          <>
            <a href="/projects">Projects</a>
            <span aria-hidden="true"> / </span>
            <a href={projectUrl(projectId)}>
              {project.value?.project.name ?? "Project"}
            </a>
          </>
        }
        actions={
          <button
            type="button"
            className="button secondary"
            onClick={() => window.location.reload()}
          >
            Refresh
          </button>
        }
      />
      <nav className="tabs" aria-label="Interview workspace">
        {tabs.map((entry) => (
          <a
            key={entry.id}
            href={entry.id === "overview" ? base : base + "/" + entry.id}
            aria-current={screen === entry.id ? "page" : undefined}
          >
            {entry.label}
          </a>
        ))}
      </nav>
      {screen === "overview" ? (
        <Overview interview={item} session={session} reload={result.reload} />
      ) : !item.sourceAvailable ? (
        <Panel>
          <State
            title={
              item.consentStatus === "withdrawn"
                ? "Consent withdrawn"
                : "Evidence unavailable"
            }
            detail={
              item.consentStatus === "withdrawn"
                ? "The application has revoked access to this interview's source material."
                : "Source material becomes available after a consented interview is connected."
            }
          />
        </Panel>
      ) : screen === "transcript" ? (
        <Transcript interview={item} />
      ) : screen === "artifacts" ? (
        <Artifacts interview={item} session={session} />
      ) : screen === "review" ? (
        <Review interview={item} session={session} />
      ) : screen === "trace" ? (
        <Trace interview={item} />
      ) : (
        <State title="Interview view unavailable" />
      )}
    </>
  );
}

function Overview({
  interview,
  session,
  reload,
}: {
  interview: StudioInterview;
  session: StudioSession;
  reload: () => void;
}) {
  const [issue, setIssue] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [invitation, setInvitation] =
    useState<ReturnType<typeof studioInvitationSchema.parse>>();
  const status = interview.invitationStatus;
  const canIssue =
    interview.status === "created" && interview.consentStatus === "pending";
  return (
    <>
      <div className="detail-grid">
        <Panel
          title="Invitation"
          actions={
            canIssue && (
              <button
                type="button"
                className="button primary small"
                onClick={() => {
                  setError(undefined);
                  setIssue(true);
                }}
              >
                {status === "not_issued"
                  ? "Issue invitation"
                  : "Replace invitation"}
              </button>
            )
          }
        >
          <div className="facts">
            <div>
              <span>Status</span>
              <Badge value={status} />
            </div>
            <div>
              <span>Runtime limit</span>
              <strong>{interview.durationSeconds} seconds</strong>
            </div>
            {interview.invitationExpiresAt && (
              <div>
                <span>Expires</span>
                <strong>{date(interview.invitationExpiresAt)}</strong>
              </div>
            )}
          </div>
          {status === "ready" && !invitation && (
            <p className="muted">
              A code is active. Replace it if the participant needs a new one.
            </p>
          )}
        </Panel>
        <Panel title="Consent and generation">
          <div className="facts">
            <div>
              <span>Consent</span>
              <Badge value={interview.consentStatus} />
            </div>
            <div>
              <span>Evidence available</span>
              <strong>{interview.sourceAvailable ? "Yes" : "No"}</strong>
            </div>
            {interview.disclosureVersion && (
              <div>
                <span>Disclosure</span>
                <strong>{interview.disclosureVersion}</strong>
              </div>
            )}
            {interview.consentRecord && (
              <div>
                <span>Consent recorded</span>
                <strong>{date(interview.consentRecord.consentedAt)}</strong>
              </div>
            )}
            {interview.withdrawnAt && (
              <div>
                <span>Consent withdrawn</span>
                <strong>{date(interview.withdrawnAt)}</strong>
              </div>
            )}
            {interview.terminationReason && (
              <div>
                <span>Closure</span>
                <strong>{label(interview.terminationReason)}</strong>
              </div>
            )}
            <div>
              <span>Artifact generation</span>
              <Badge value={generationLabel(interview.generation)} />
            </div>
          </div>
        </Panel>
      </div>
      {interview.sourceAvailable ? (
        <Discovery interview={interview} />
      ) : (
        <Panel title="Discovery coverage">
          <State
            title="Not assessed"
            detail={
              interview.consentStatus === "withdrawn"
                ? "Source access has been revoked."
                : "Coverage appears after consent and discovery."
            }
          />
        </Panel>
      )}
      {issue && (
        <Dialog
          title={
            status === "not_issued" ? "Issue invitation" : "Replace invitation"
          }
          onClose={() => {
            if (!busy) setIssue(false);
          }}
        >
          {error instanceof Error && <Failure error={error} />}
          <p>
            {status === "not_issued"
              ? "Create a one-time code for this participant."
              : "The new code invalidates the previous invitation immediately."}
          </p>
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(undefined);
              try {
                setInvitation(
                  await api(
                    endpoint("/interviews", interview.id, "/invitations"),
                    studioInvitationSchema,
                    {
                      method: "POST",
                      csrf: session.csrfToken,
                      body: { expectedRevision: interview.revision },
                    },
                  ),
                );
                setIssue(false);
                setCopied(false);
                reload();
              } catch (error) {
                setError(error);
                reload();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Issuing…" : "Confirm issuance"}
          </button>
        </Dialog>
      )}
      {invitation && (
        <Dialog
          title="Invitation issued"
          onClose={() => {
            setInvitation(undefined);
            setCopied(false);
          }}
        >
          <p>
            Ask the participant to call <strong>{invitation.phone}</strong> and
            enter the one-time code when prompted.
          </p>
          <div className="invite-code" aria-label="One-time invitation code">
            {invitation.code}
          </div>
          <p>
            Expires {date(invitation.expiresAt)} · Up to{" "}
            {invitation.durationSeconds} seconds
          </p>
          <button
            type="button"
            className="button primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(invitation.code);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Copied" : "Copy code"}
          </button>
          <p className="muted">
            Save the code before closing. The call asks for consent before
            discovery starts.
          </p>
        </Dialog>
      )}
    </>
  );
}

function Discovery({ interview }: { interview: StudioInterview }) {
  const page = search().get("discoveryAfter");
  const result = useResource(
    endpoint("/interviews", interview.id, "/discovery") +
      (page ? "?after=" + encoded(page) : ""),
    studioDiscoverySchema,
  );
  if (result.error)
    return <Failure error={result.error} retry={result.reload} />;
  if (!result.value) return <Loading />;
  const {
    state,
    completion,
    targetCoverage,
    closureReason,
    eligibleClaims,
    openGaps,
    criticalGaps,
    openContradictions,
    gaps,
    contradictions,
    after,
  } = result.value;
  const coverage = completion?.coverageScore ?? state?.coverageScore;
  const base = interviewUrl(interview.projectId, interview.id);
  return (
    <>
      <Panel
        title="Discovery coverage"
        actions={completion && <Badge value={completion.disposition} />}
      >
        <div className="coverage-head">
          <strong>
            {coverage === undefined ? "Not assessed" : coverage + "%"}
          </strong>
          <span>Target {targetCoverage}% · Historical discovery progress</span>
        </div>
        {coverage !== undefined && (
          <progress
            value={coverage}
            max={100}
            aria-label="Historical discovery coverage"
          />
        )}
        <div className="project-meta">
          <span>{eligibleClaims} eligible claims</span>
          <span>
            {openGaps} open gaps · {criticalGaps} critical
          </span>
          <span>{openContradictions} potential contradictions</span>
          {closureReason && <span>{label(closureReason)}</span>}
        </div>
        {state && (
          <ul className="dimension-grid">
            {discoveryDimensionIdSchema.options.map((id) => {
              const assessment = state.assessments.find(
                (item) => item.dimensionId === id,
              );
              return (
                <li key={id}>
                  <span>{label(id)}</span>
                  <Badge value={assessment?.state ?? "unexplored"} />
                  {assessment?.reason && <small>{assessment.reason}</small>}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <Panel
        title="Knowledge gaps and contradictions"
        actions={<a href={base + "/review"}>Review claims →</a>}
      >
        {gaps.length + contradictions.length === 0 && (
          <State title="No recorded gaps or contradictions" />
        )}
        {gaps.map((gap) => (
          <article className="record" key={gap.id}>
            <div className="actions">
              <Badge value={gap.priority} />
              <Badge value={gap.status} />
            </div>
            <p>{gap.description}</p>
            <strong>{gap.followUpQuestion}</strong>
          </article>
        ))}
        {contradictions.map((item) => (
          <article className="record" key={item.id}>
            <Badge value={item.resolutionStatus}>
              Potential contradiction · {label(item.resolutionStatus)}
            </Badge>
            <p>{item.description}</p>
            {item.claimIds.map((id) => (
              <a
                className="chip"
                key={id}
                href={base + "/review?claim=" + encoded(id)}
              >
                Inspect claim
              </a>
            ))}
          </article>
        ))}
        <div className="pagination">
          {page && <a href={base}>First page</a>}
          {after !== null && (
            <a href={base + "?discoveryAfter=" + after}>Next page →</a>
          )}
        </div>
      </Panel>
    </>
  );
}

export function Transcript({ interview }: { interview: StudioInterview }) {
  const query = search();
  const after = query.get("after");
  const selected = query.get("turn");
  const path = endpoint("/interviews", interview.id, "/transcript");
  const base = interviewUrl(interview.projectId, interview.id) + "/transcript";
  const result = useResource(
    path + (after ? "?after=" + encoded(after) : ""),
    studioTranscriptSchema,
  );
  const exact = useResource(
    selected ? path + "/" + encoded(selected) : null,
    studioTurnSchema,
  );
  const matched = exact.value?.turn;
  const all = result.value?.items ?? [];
  const items =
    matched && !all.some((turn) => turn.id === matched.id)
      ? [matched, ...all]
      : all;
  return (
    <Panel title="Interview transcript">
      {exact.error && <Failure error={exact.error} retry={exact.reload} />}
      {result.error ? (
        <Failure error={result.error} retry={result.reload} />
      ) : !result.value ? (
        <Loading />
      ) : items.length === 0 ? (
        <State title="No eligible transcript turns" />
      ) : (
        <ol className="transcript">
          {items.map((turn) => (
            <li
              key={turn.id}
              className={turn.id === selected ? "selected-turn" : ""}
              id={"turn-" + turn.sequence}
            >
              <div className="record-meta">
                <strong>{turn.role === "user" ? "SME" : "Assistant"}</strong>
                <span>Turn {turn.sequence}</span>
                <time dateTime={turn.timestamp}>{date(turn.timestamp)}</time>
                <Badge value={turn.deliveryStatus ?? "direct"}>
                  {turn.role === "user"
                    ? "Eligible SME evidence"
                    : label(turn.deliveryStatus ?? "delivery_unknown")}
                </Badge>
              </div>
              <p className="verbatim">{turn.text}</p>
              <small className="mono">{turn.id}</small>
              {turn.role === "user" && (
                <p>
                  <a
                    href={
                      base +
                      "?turn=" +
                      encoded(turn.id) +
                      (after ? "&after=" + encoded(after) : "") +
                      "#turn-" +
                      turn.sequence
                    }
                  >
                    Associated claims
                  </a>
                </p>
              )}
              {turn.id === selected && exact.value && (
                <ul>
                  {exact.value.claims.map((item) => (
                    <li key={item.id}>
                      <a
                        href={
                          interviewUrl(interview.projectId, interview.id) +
                          "/review?claim=" +
                          encoded(item.id)
                        }
                      >
                        {item.statement}
                      </a>{" "}
                      · {label(item.reviewStatus)}
                    </li>
                  ))}
                </ul>
              )}
              {turn.interrupted && <Badge value="interrupted" />}
            </li>
          ))}
        </ol>
      )}
      <div className="pagination">
        {after && <a href={base}>First page</a>}
        {result.value?.after != null && (
          <a href={base + "?after=" + result.value.after}>Next turns →</a>
        )}
      </div>
    </Panel>
  );
}

function Trace({ interview }: { interview: StudioInterview }) {
  const query = search();
  const after = query.get("after");
  const job = query.get("job");
  const root = endpoint("/interviews", interview.id);
  const trace = useResource(
    root + "/trace" + (after ? "?after=" + encoded(after) : ""),
    studioTraceSchema,
  );
  const execution = useResource(
    job ? root + "/execution/" + encoded(job) : null,
    studioExecutionSchema,
  );
  const base = interviewUrl(interview.projectId, interview.id) + "/trace";
  if (trace.error) return <Failure error={trace.error} retry={trace.reload} />;
  if (!trace.value) return <Loading />;
  return (
    <>
      <Panel title="Generation jobs">
        {!trace.value.generation.length && <State title="No generation jobs" />}
        {trace.value.generation.map((job) => (
          <article key={job.id} className="record">
            <div className="record-meta">
              <Badge value={generationLabel(job)} />
              <small>{date(job.updatedAt)}</small>
              <a href={base + "?job=" + encoded(job.id)}>View attempts</a>
            </div>
            <p>
              Discovery revision {job.discoveryRevision} · Review revision{" "}
              {job.reviewRevision} · Attempt {job.attempt}
            </p>
            <small className="mono">{job.id}</small>
            {job.failure && <p>{label(job.failure)}</p>}
          </article>
        ))}
        {execution.error && (
          <Failure error={execution.error} retry={execution.reload} />
        )}
        {job && !execution.error && !execution.value && <Loading />}
        {execution.value?.map((item) => (
          <article className="record" key={item.attempt ?? "pending"}>
            <h3>
              {item.attempt
                ? "Attempt " + item.attempt
                : "Awaiting first attempt"}
            </h3>
            <p>
              {item.reservationAt
                ? "Invocation reserved " + date(item.reservationAt)
                : "No invocation reservation recorded"}
            </p>
            <p>
              {item.trace.usage === "known"
                ? "Known token usage"
                : "Token usage unknown"}
            </p>
            {typeof item.trace.estimatedMicroUsd === "number" && (
              <p>
                Estimated cost · USD{" "}
                {(item.trace.estimatedMicroUsd / 1000000).toFixed(6)}
              </p>
            )}
            <dl className="trace-fields">
              {Object.entries(item.trace)
                .filter(([field]) => field !== "estimatedMicroUsd")
                .map(([field, value]) => (
                  <div key={field}>
                    <dt>{label(field.replace(/([a-z])([A-Z])/g, "$1 $2"))}</dt>
                    <dd>{value === null ? "Unknown" : String(value)}</dd>
                  </div>
                ))}
            </dl>
          </article>
        ))}
      </Panel>
      <Panel title="Discovery stages">
        {!trace.value.discovery.length && (
          <State title="No discovery observations recorded" />
        )}
        <ol className="timeline trace">
          {trace.value.discovery.map((event, index) => (
            <li key={event.recordedAt + index}>
              <span className="timeline-dot" aria-hidden="true" />
              <div>
                <strong>{label(event.stage)}</strong>
                <time dateTime={event.recordedAt}>
                  {date(event.recordedAt)}
                  {event.elapsedMs !== null &&
                    " · " + event.elapsedMs.toFixed(0) + " ms"}
                </time>
                <dl className="trace-fields">
                  {Object.entries(event.metadata).map(([field, value]) => (
                    <div key={field}>
                      <dt>
                        {label(field.replace(/([a-z])([A-Z])/g, "$1 $2"))}
                      </dt>
                      <dd>{value === null ? "Unknown" : String(value)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </li>
          ))}
        </ol>
        <div className="pagination">
          {after && <a href={base}>First page</a>}
          {trace.value.after !== null && (
            <a href={base + "?after=" + trace.value.after}>
              Older observations →
            </a>
          )}
        </div>
      </Panel>
    </>
  );
}
