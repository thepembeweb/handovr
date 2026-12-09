import { lazy, Suspense, useState } from "react";
import {
  studioArtifactsSchema,
  studioArtifactSchema,
  studioArtifactKindSchema,
  studioJobIdSchema,
  studioRegenerateSchema,
  studioRegenerationSchema,
  type Artifact,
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
  interviewUrl,
  label,
  Loading,
  Panel,
  State,
} from "./ui.js";
import { Evidence } from "./review.js";

const Graph = lazy(() => import("./graph.js"));
type Kind = Artifact["type"];
const kinds: Record<Kind, string> = {
  knowledge_document: "Knowledge document",
  business_rules: "Business rules",
  process_workflow: "Process workflow",
  knowledge_graph: "Knowledge graph",
  knowledge_gap_report: "Gap report",
  interview_summary: "Transcript",
};
const query = () => new URLSearchParams(window.location.search);
type Ref = { id: string; revision: number };
type Cite = (ids: string[]) => React.ReactNode;

export function Artifacts({
  interview,
  session,
}: {
  interview: StudioInterview;
  session: StudioSession;
}) {
  const params = query();
  const selected = studioArtifactKindSchema.safeParse(params.get("kind"));
  const kind = selected.success ? selected.data : "knowledge_document";
  const version = params.get("version");
  const batch = params.get("batch");
  const before = params.get("before");
  const base = interviewUrl(interview.projectId, interview.id) + "/artifacts";
  const root = endpoint("/interviews", interview.id);
  const items = useResource(
    root + "/artifacts" + (batch ? "?job=" + encoded(batch) : ""),
    studioArtifactsSchema,
  );
  const selectedId =
    version ?? items.value?.items.find((item) => item.type === kind)?.id;
  const artifact = useResource(
    selectedId ? endpoint("/artifacts", selectedId) : null,
    studioArtifactSchema,
  );
  const history = useResource(
    root +
      "/artifacts/history?kind=" +
      kind +
      (before ? "&before=" + encoded(before) : ""),
    studioArtifactsSchema,
  );
  const [ref, setRef] = useState<Ref>();
  const result = artifact.value;
  const a = result?.artifact;
  const sameScope =
    a?.projectId === interview.projectId &&
    a.interviewId === interview.id &&
    a.type === kind;
  const citation: Cite = (ids) =>
    ids.length > 0 && (
      <div className="citations">
        {ids.map((id) => {
          const meta = a?.claimEvidence?.find((item) => item.claimId === id);
          const revision =
            meta?.claimRevision ??
            a?.claimDependencies.find((item) => item.claimId === id)
              ?.claimRevision;
          return revision !== undefined ? (
            <button
              key={id}
              type="button"
              className="chip evidence-link"
              onClick={() => setRef({ id, revision })}
            >
              View evidence · rev {revision}
              {meta && " · " + label(meta.reviewStatus)}
            </button>
          ) : (
            <span key={id} className="chip">
              Evidence unavailable
            </span>
          );
        })}
      </div>
    );
  return (
    <>
      <div className="workspace-grid">
        <div>
          <nav className="artifact-tabs" aria-label="Artifact types">
            {Object.entries(kinds).map(([type, name]) => (
              <a
                key={type}
                href={
                  base +
                  "?kind=" +
                  type +
                  (batch ? "&batch=" + encoded(batch) : "")
                }
                aria-current={type === kind ? "page" : undefined}
              >
                {name}
              </a>
            ))}
          </nav>
          <Panel
            title={kinds[kind]}
            actions={
              a &&
              sameScope && (
                <div className="actions">
                  <Badge value={a.reviewStatus} />
                  <Badge value={result?.current ? "current" : "historical"} />
                </div>
              )
            }
          >
            {items.error ? (
              <Failure error={items.error} retry={items.reload} />
            ) : artifact.error ? (
              <Failure error={artifact.error} retry={artifact.reload} />
            ) : !items.value || (selectedId && !result) ? (
              <Loading />
            ) : !a ? (
              <State
                title="No version available"
                detail={
                  "Generation status · " +
                  label(generationLabel(interview.generation))
                }
              />
            ) : !sameScope ? (
              <State title="Artifact unavailable in this interview" />
            ) : (
              <>
                <div className="record-meta">
                  <strong>Version {a.version}</strong>
                  <span>{date(a.generation.generatedAt)}</span>
                  {a.generation.source && (
                    <span>
                      Discovery revision {a.generation.source.discoveryRevision}{" "}
                      · Review revision {a.generation.source.reviewRevision}
                    </span>
                  )}
                </div>
                {a.staleness.stale && (
                  <div className="notice warning">
                    <strong>Source knowledge changed</strong>
                    <p>
                      {a.staleness.reason && label(a.staleness.reason) + " · "}
                      Current review revision {interview.reviewRevision}.
                    </p>
                    <a href={base + "#regeneration"}>
                      Inspect regeneration requirement
                    </a>
                  </div>
                )}
                {a.generation.source && (
                  <div className="actions artifact-source">
                    {a.generation.source.limitations.map((item) => (
                      <Badge value={item} key={item} />
                    ))}
                    {kind !== "interview_summary" && (
                      <a
                        href={
                          base +
                          "?kind=interview_summary&batch=" +
                          encoded(a.generation.source.jobId)
                        }
                      >
                        Transcript from this batch ↗
                      </a>
                    )}
                  </div>
                )}
                <ArtifactBody artifact={a} cite={citation} />
              </>
            )}
          </Panel>
        </div>
        <div>
          <Panel title="Version history">
            {history.error ? (
              <Failure error={history.error} retry={history.reload} />
            ) : !history.value ? (
              <Loading />
            ) : !history.value.items.length ? (
              <State title="No versions published" />
            ) : (
              <ul className="version-list">
                {history.value.items.map((item) => (
                  <li key={item.id}>
                    <a
                      href={
                        base + "?kind=" + kind + "&version=" + encoded(item.id)
                      }
                      aria-current={selectedId === item.id ? "page" : undefined}
                    >
                      <div className="record-meta">
                        <strong>Version {item.version}</strong>
                        <Badge value={item.reviewStatus} />
                      </div>
                      <small>{date(item.createdAt)}</small>
                      <small>
                        Source {item.discoveryRevision ?? "—"} /{" "}
                        {item.reviewRevision ?? "—"}
                      </small>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <div className="pagination">
              {before && <a href={base + "?kind=" + kind}>Latest versions</a>}
              {history.value?.before != null && (
                <a
                  href={
                    base + "?kind=" + kind + "&before=" + history.value.before
                  }
                >
                  Older versions →
                </a>
              )}
            </div>
          </Panel>
          <Regeneration interview={interview} session={session} />
        </div>
      </div>
      {ref && (
        <Dialog title="Supporting evidence" onClose={() => setRef(undefined)}>
          <Evidence interview={interview} id={ref.id} revision={ref.revision} />
        </Dialog>
      )}
    </>
  );
}

function Regeneration({
  interview,
  session,
}: {
  interview: StudioInterview;
  session: StudioSession;
}) {
  const root = endpoint("/interviews", interview.id);
  const result = useResource(root + "/regeneration", studioRegenerationSchema);
  const [confirm, setConfirm] = useState(false);
  const [authorized, setAuthorized] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const current = result.value?.items.find(
    (item) => item.reviewRevision === interview.reviewRevision,
  );
  return (
    <div id="regeneration">
      <Panel title="Regeneration">
        <p>
          <Badge value={generationLabel(interview.generation)} />{" "}
          {interview.generation?.failure && label(interview.generation.failure)}
        </p>
        {result.error ? (
          <Failure error={result.error} retry={result.reload} />
        ) : !result.value ? (
          <Loading />
        ) : !current ? (
          <p className="muted">No current regeneration requirement.</p>
        ) : (
          <>
            <Badge value={authorized ? "authorized" : current.status} />
            <p>
              Discovery revision {current.discoveryRevision} · Review revision{" "}
              {current.reviewRevision}
            </p>
            <p>Previous batch</p>
            <small className="mono">{current.previousJobId}</small>
            <p>
              A new batch uses the current eligible knowledge and preserves
              earlier versions.
            </p>
            {current.status === "awaiting_authorization" &&
              result.value.enabled &&
              !authorized && (
                <button
                  type="button"
                  className="button primary small"
                  onClick={() => {
                    setError(undefined);
                    setConfirm(true);
                  }}
                >
                  Authorize regeneration
                </button>
              )}
            {!result.value.enabled && (
              <p className="notice">Generation is unavailable.</p>
            )}
          </>
        )}
        {authorized && (
          <p role="status" className="notice success">
            Regeneration authorized. A protected worker can process the queued
            job.
          </p>
        )}
        {current && confirm && (
          <Dialog
            title="Authorize regeneration"
            onClose={() => {
              if (!busy) setConfirm(false);
            }}
          >
            {error instanceof Error && <Failure error={error} />}
            <p>
              This creates a durable job for review revision{" "}
              {current.reviewRevision}. Processing may invoke the configured
              model.
            </p>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(undefined);
                try {
                  const body = studioRegenerateSchema.parse({
                    discoveryRevision: current.discoveryRevision,
                    reviewRevision: current.reviewRevision,
                    previousJobId: current.previousJobId,
                    sourceSequence: current.sourceSequence,
                  });
                  const response = await api(
                    root + "/regenerate",
                    studioJobIdSchema,
                    { method: "POST", csrf: session.csrfToken, body },
                  );
                  setAuthorized(response.jobId);
                  setConfirm(false);
                  result.reload();
                } catch (error) {
                  setError(error);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Authorizing…" : "Confirm regeneration"}
            </button>
          </Dialog>
        )}
      </Panel>
    </div>
  );
}

function Rules({
  artifact,
  cite,
}: {
  artifact: Extract<Artifact, { type: "business_rules" }>;
  cite: Cite;
}) {
  const [filter, setFilter] = useState("all");
  const status = (ids: string[]) =>
    ids.map(
      (id) =>
        artifact.claimEvidence?.find((claim) => claim.claimId === id)
          ?.reviewStatus,
    );
  const rules = artifact.rules.filter(
    (rule) =>
      filter === "all" ||
      rule.support === filter ||
      (filter === "exceptions" && rule.exceptions.length > 0) ||
      (filter === "approved" &&
        status(rule.sourceClaimIds).includes("approved")) ||
      (filter === "needs_review" &&
        status(rule.sourceClaimIds).some((value) => value !== "approved")),
  );
  return (
    <>
      <div className="filters">
        <label>
          Filter rules
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            {[
              "all",
              "direct",
              "inferred",
              "unknown",
              "approved",
              "needs_review",
              "exceptions",
            ].map((item) => (
              <option value={item} key={item}>
                {label(item)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!rules.length && <State title="No matching business rules" />}
      {rules.map((rule) => (
        <article className="record rule" key={rule.id}>
          <Badge value={rule.support} />
          <p className="statement">{rule.obligation}</p>
          <dl className="rule-parts">
            {!!rule.conditions.length && (
              <div>
                <dt>Conditions</dt>
                <dd>{rule.conditions.join(" · ")}</dd>
              </div>
            )}
            {!!rule.thresholds.length && (
              <div>
                <dt>Thresholds</dt>
                <dd>
                  {rule.thresholds
                    .map((item) => item.value + " " + item.unit)
                    .join(" · ")}
                </dd>
              </div>
            )}
            {!!rule.exceptions.length && (
              <div>
                <dt>Exceptions</dt>
                <dd>{rule.exceptions.join(" · ")}</dd>
              </div>
            )}
          </dl>
          {cite(rule.sourceClaimIds)}
        </article>
      ))}
    </>
  );
}

function GapReport({
  artifact,
  cite,
}: {
  artifact: Extract<Artifact, { type: "knowledge_gap_report" }>;
  cite: Cite;
}) {
  const [copied, setCopied] = useState(false);
  const details = artifact.details;
  if (!details) return <State title="Qualified gap details unavailable" />;
  const actionable = details.gaps.filter((gap) =>
    ["actionable", "reassess_resolution"].includes(gap.generationDisposition),
  );
  return (
    <>
      {actionable.length > 0 && (
        <button
          type="button"
          className="button secondary small"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                actionable.map((item) => item.followUpQuestion).join("\n"),
              );
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Copied" : "Copy follow-up questions"}
        </button>
      )}
      {details.gaps.length + details.contradictions.length === 0 && (
        <State title="No gaps or contradictions recorded" />
      )}
      <h3>Gaps</h3>
      {details.gaps.map((item) => (
        <article className="record" key={item.id}>
          <div className="actions">
            <Badge value={item.priority} />
            <Badge value={item.generationDisposition} />
          </div>
          <p>{item.description}</p>
          <strong>{item.followUpQuestion}</strong>
          {[...item.relatedDependencies, ...item.resolutionDependencies].map(
            (claim, index) => (
              <p key={claim.claimId + index}>
                <Badge value={claim.eligibility} />{" "}
                <small>
                  {claim.claimId} · rev {claim.revision}
                </small>
              </p>
            ),
          )}
          {cite(
            item.relatedDependencies
              .filter((claim) => claim.eligibility === "eligible")
              .map((claim) => claim.claimId),
          )}
        </article>
      ))}
      <h3>Potential contradictions</h3>
      {details.contradictions.map((item) => (
        <article className="record" key={item.id}>
          <Badge value={item.generationDisposition} />
          <p>{item.description}</p>
          <ul>
            {item.competingDependencies.map((claim) => {
              const historical = details.historicalDependencies.find(
                (source) => source.claimId === claim.claimId,
              );
              return (
                <li key={claim.claimId}>
                  <Badge value={claim.eligibility} />{" "}
                  {historical?.historicalStatement ?? claim.claimId}
                  {cite(
                    claim.eligibility === "eligible" ? [claim.claimId] : [],
                  )}
                </li>
              );
            })}
          </ul>
        </article>
      ))}
      {details.historicalDependencies.length > 0 && (
        <details>
          <summary>Historical knowledge</summary>
          <ul>
            {details.historicalDependencies.map((claim) => (
              <li key={claim.claimId}>
                <Badge value={claim.eligibility} /> {claim.historicalStatement}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function ArtifactBody({ artifact, cite }: { artifact: Artifact; cite: Cite }) {
  switch (artifact.type) {
    case "knowledge_document":
    case "interview_summary":
      return (
        <>
          {artifact.sections.map((section, index) => (
            <article className="record" key={index}>
              <Badge value={section.support} />
              <p className="statement verbatim">{section.content}</p>
              {section.uncertainty && (
                <p className="muted">{section.uncertainty}</p>
              )}
              {cite(section.sourceClaimIds)}
            </article>
          ))}
          {artifact.type === "interview_summary" &&
            (artifact.transcript ? (
              <ol className="transcript">
                {artifact.transcript.map((turn) => (
                  <li key={turn.id}>
                    <div className="record-meta">
                      <strong>SME · Turn {turn.sequence}</strong>
                      <span>{date(turn.timestamp)}</span>
                    </div>
                    <p className="verbatim">{turn.text}</p>
                    <small className="mono">{turn.id}</small>
                  </li>
                ))}
              </ol>
            ) : (
              <State title="Verbatim transcript unavailable in this version" />
            ))}
        </>
      );
    case "business_rules":
      return <Rules artifact={artifact} cite={cite} />;
    case "knowledge_gap_report":
      return <GapReport artifact={artifact} cite={cite} />;
    case "process_workflow":
    case "knowledge_graph":
      return (
        <Suspense fallback={<Loading />}>
          <Graph artifact={artifact} cite={cite} />
        </Suspense>
      );
  }
}
