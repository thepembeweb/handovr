import { useState } from "react";
import {
  claimTypeSchema,
  studioClaimsSchema,
  studioDiscoverySchema,
  studioEvidenceSchema,
  studioReviewResultSchema,
  studioReviewSchema,
  type KnowledgeClaim,
  type StudioInterview,
  type StudioSession,
} from "@handovr/contracts";
import { api, ApiError, encoded, endpoint, useResource } from "./api.js";
import {
  Badge,
  date,
  Failure,
  formValues,
  interviewUrl,
  label,
  Loading,
  Panel,
  State,
} from "./ui.js";

type EvidenceData = ReturnType<typeof studioEvidenceSchema.parse>;
type Choice = ReturnType<typeof studioReviewSchema.parse>["action"];

function EvidenceBody({
  interview,
  data,
}: {
  interview: StudioInterview;
  data: EvidenceData;
}) {
  const { claim, latest, audit, turns } = data;
  const url = interviewUrl(interview.projectId, interview.id) + "/transcript";
  return (
    <div className="evidence">
      <div className="record-meta">
        <Badge value={claim.reviewStatus} />
        <span>
          {label(claim.type)} · Revision {claim.revision}
        </span>
        {latest.superseded && <Badge value="superseded" />}
      </div>
      <p className="statement">{claim.statement}</p>
      <small className="mono">{claim.id}</small>
      {claim.uncertainty && (
        <p className="notice">Uncertainty · {claim.uncertainty}</p>
      )}
      {claim.revision !== latest.claim.revision && (
        <div className="notice">
          <strong>Historical claim revision</strong>
          <p>
            Current revision {latest.claim.revision} ·{" "}
            {label(latest.claim.reviewStatus)}
            {latest.superseded ? " · Superseded" : ""}
          </p>
          {latest.claim.statement !== claim.statement && (
            <p>{latest.claim.statement}</p>
          )}
        </div>
      )}
      {latest.replacementId && (
        <p>
          <a
            href={
              interviewUrl(interview.projectId, interview.id) +
              "/review?claim=" +
              encoded(latest.replacementId)
            }
          >
            Inspect the superseding claim →
          </a>
        </p>
      )}
      {audit && (
        <p className="muted">
          Reviewed by {audit.reviewerId} · {label(audit.action)} ·{" "}
          {date(audit.timestamp)}
          {audit.explanation && " · " + audit.explanation}
        </p>
      )}
      <h3>Source turns</h3>
      {turns.map((turn) => (
        <blockquote key={turn.id}>
          <a
            href={
              url +
              "?turn=" +
              encoded(turn.id) +
              "&claim=" +
              encoded(claim.id) +
              "&revision=" +
              claim.revision +
              "#turn-" +
              turn.sequence
            }
            className="text-link"
          >
            SME turn {turn.sequence} ↗
          </a>
          <small>{date(turn.timestamp)}</small>
          <p className="verbatim">{turn.text}</p>
          <small className="mono">{turn.id}</small>
        </blockquote>
      ))}
    </div>
  );
}
export function Evidence({
  interview,
  id,
  revision,
}: {
  interview: StudioInterview;
  id: string;
  revision: number | undefined;
}) {
  const data = useResource(
    endpoint("/claims", id) +
      (revision !== undefined ? "?revision=" + revision : ""),
    studioEvidenceSchema,
  );
  if (data.error) return <Failure error={data.error} retry={data.reload} />;
  if (!data.value) return <Loading />;
  if (
    data.value.claim.projectId !== interview.projectId ||
    data.value.claim.interviewId !== interview.id
  )
    return <State title="Evidence is unavailable in this interview" />;
  return <EvidenceBody interview={interview} data={data.value} />;
}
const reviewFilters = [
  "all",
  "draft",
  "approved",
  "edited",
  "rejected",
  "clarification_requested",
  "superseded",
  "critical_gaps",
  "contradictions",
];
export function Review({
  interview,
  session,
}: {
  interview: StudioInterview;
  session: StudioSession;
}) {
  const query = new URLSearchParams(window.location.search);
  const selected = query.get("claim");
  const after = query.get("after");
  const base = interviewUrl(interview.projectId, interview.id) + "/review";
  const root = endpoint("/interviews", interview.id);
  const queue = useResource(
    root + "/claims" + (after ? "?after=" + encoded(after) : ""),
    studioClaimsSchema,
  );
  const discovery = useResource(
    root + "/discovery?limit=50",
    studioDiscoverySchema,
  );
  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const gapIds = new Set(
    discovery.value?.gaps
      .filter((gap) => gap.priority === "critical" && gap.status === "open")
      .flatMap((gap) => gap.relatedClaimIds),
  );
  const disagreementIds = new Set(
    discovery.value?.contradictions
      .filter((item) => item.resolutionStatus === "open")
      .flatMap((item) => item.claimIds),
  );
  const rows =
    queue.value?.items.filter(
      ({ claim, superseded }) =>
        filter === "all" ||
        (filter === "superseded" && superseded) ||
        claim.reviewStatus === filter ||
        (filter === "critical_gaps" && gapIds.has(claim.id)) ||
        (filter === "contradictions" && disagreementIds.has(claim.id)),
    ) ?? [];
  return (
    <>
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}
      <div className="review-grid">
        <Panel title="Knowledge claims">
          <div className="filters">
            <label>
              Filter this page
              <select
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                {reviewFilters.map((item) => (
                  <option key={item} value={item}>
                    {label(item)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {queue.error ? (
            <Failure error={queue.error} retry={queue.reload} />
          ) : !queue.value ? (
            <Loading />
          ) : !rows.length ? (
            <State title="No matching claims" />
          ) : (
            <ul className="claim-list">
              {rows.map(({ claim, superseded }) => (
                <li key={claim.id}>
                  <a
                    href={
                      base +
                      "?claim=" +
                      encoded(claim.id) +
                      (after ? "&after=" + encoded(after) : "")
                    }
                    aria-current={selected === claim.id ? "page" : undefined}
                  >
                    <div className="record-meta">
                      <Badge
                        value={superseded ? "superseded" : claim.reviewStatus}
                      />
                      <small>Revision {claim.revision}</small>
                    </div>
                    <p>{claim.statement}</p>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <div className="pagination">
            {after && <a href={base}>First claims</a>}
            {queue.value?.after && (
              <a href={base + "?after=" + encoded(queue.value.after)}>
                Next claims →
              </a>
            )}
          </div>
        </Panel>
        <Panel title="Review claim">
          {selected ? (
            <ClaimDecision
              key={selected}
              id={selected}
              interview={interview}
              session={session}
              saved={(text) => {
                setNotice(text);
                queue.reload();
                discovery.reload();
              }}
            />
          ) : (
            <State
              title="Select a claim"
              detail="Read the original evidence before recording a review decision."
            />
          )}
        </Panel>
      </div>
    </>
  );
}

function ClaimDecision({
  id,
  interview,
  session,
  saved,
}: {
  id: string;
  interview: StudioInterview;
  session: StudioSession;
  saved: (notice: string) => void;
}) {
  const data = useResource(endpoint("/claims", id), studioEvidenceSchema);
  const [choice, setChoice] = useState<Choice>("approve");
  const [statement, setStatement] = useState<string>();
  const [type, setType] = useState<KnowledgeClaim["type"]>();
  const [uncertainty, setUncertainty] = useState<string>();
  const [explanation, setExplanation] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [refreshingFrom, setRefreshingFrom] = useState<number>();
  const [replacement, setReplacement] = useState<KnowledgeClaim>();
  if (data.error) return <Failure error={data.error} retry={data.reload} />;
  if (!data.value) return <Loading />;
  const { claim, latest } = data.value;
  if (
    claim.projectId !== interview.projectId ||
    claim.interviewId !== interview.id
  )
    return <State title="Claim unavailable in this interview" />;
  const terminal = ["completed", "interrupted", "failed"].includes(
    interview.status,
  );
  const canReview = !latest.superseded && terminal && !replacement;
  const needsRefresh =
    refreshingFrom !== undefined &&
    refreshingFrom === claim.revision &&
    !latest.superseded;
  return (
    <>
      <EvidenceBody interview={interview} data={data.value} />
      {error instanceof Error && <Failure error={error} />}
      {conflict && (
        <div className="notice" role="status">
          Your input was preserved. Review the new revision before submitting
          another decision.
          <button
            type="button"
            className="button secondary small"
            onClick={() => {
              setRefreshingFrom(claim.revision);
              setConflict(false);
              data.reload();
            }}
          >
            Load current revision
          </button>
        </div>
      )}
      {needsRefresh && (
        <p className="notice" role="status">
          Waiting for the updated revision.
        </p>
      )}
      {replacement && (
        <p className="notice success">
          <a
            href={
              interviewUrl(interview.projectId, interview.id) +
              "/review?claim=" +
              encoded(replacement.id)
            }
          >
            Open corrected claim
          </a>
        </p>
      )}
      {canReview && (
        <form
          className="decision"
          onSubmit={async (event) => {
            const values = formValues(event);
            if (conflict || needsRefresh) return;
            setBusy(true);
            setError(undefined);
            try {
              const body = studioReviewSchema.parse({
                action: choice,
                expectedRevision: claim.revision,
                explanation: explanation.trim() || undefined,
                ...(choice === "edit" && {
                  editedValue: {
                    statement: statement ?? claim.statement,
                    type: type ?? claim.type,
                    uncertainty: uncertainty ?? claim.uncertainty,
                    sourceTurnIds: values.getAll("sourceTurnIds"),
                  },
                }),
              });
              const result = await api(
                endpoint("/claims", id, "/review"),
                studioReviewResultSchema,
                { method: "POST", csrf: session.csrfToken, body },
              );
              if (result.claim.id !== id) setReplacement(result.claim);
              setRefreshingFrom(claim.revision);
              data.reload();
              saved(
                "Review recorded. " +
                  result.staleArtifactIds.length +
                  " artifact versions marked stale.",
              );
            } catch (error) {
              setError(error);
              if (
                error instanceof ApiError &&
                error.code === "revision_conflict"
              )
                setConflict(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Decision
            <select
              value={choice}
              onChange={(event) => setChoice(event.target.value as Choice)}
            >
              <option value="approve">Approve</option>
              <option value="edit">Edit</option>
              <option value="reject">Reject</option>
              <option value="request_clarification">
                Request clarification
              </option>
            </select>
          </label>
          {choice === "edit" && (
            <>
              <label>
                Corrected statement
                <textarea
                  rows={4}
                  maxLength={4000}
                  required
                  value={statement ?? claim.statement}
                  onChange={(event) => setStatement(event.target.value)}
                />
              </label>
              <label>
                Claim type
                <select
                  value={type ?? claim.type}
                  onChange={(event) =>
                    setType(event.target.value as KnowledgeClaim["type"])
                  }
                >
                  {claimTypeSchema.options.map((item) => (
                    <option value={item} key={item}>
                      {label(item)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Uncertainty
                <textarea
                  maxLength={1000}
                  value={uncertainty ?? claim.uncertainty ?? ""}
                  onChange={(event) => setUncertainty(event.target.value)}
                />
              </label>
              <fieldset>
                <legend>Retained source evidence</legend>
                {data.value.turns.map((turn) => (
                  <label key={turn.id} className="check">
                    <input
                      type="checkbox"
                      name="sourceTurnIds"
                      defaultChecked
                      value={turn.id}
                    />
                    SME turn {turn.sequence}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          <label>
            Review explanation
            <textarea
              rows={2}
              maxLength={2000}
              required={choice === "reject"}
              value={explanation}
              onChange={(event) => setExplanation(event.target.value)}
            />
          </label>
          <button
            className="button primary"
            type="submit"
            disabled={busy || conflict || needsRefresh}
          >
            {busy ? "Saving…" : "Record review"}
          </button>
        </form>
      )}
      {!terminal && (
        <p className="notice">
          Review is available after the interview closes.
        </p>
      )}
    </>
  );
}
