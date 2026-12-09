import { useRef, useState } from "react";
import {
  participantSchema,
  studioAddParticipantSchema,
  studioCreateInterviewSchema,
  studioCreateProjectSchema,
  studioDashboardSchema,
  studioDeleteProjectSchema,
  studioInterviewPageSchema,
  studioInterviewSchema,
  studioOkSchema,
  studioProjectDetailSchema,
  studioProjectSchema,
  studioProjectsSchema,
  type StudioSession,
  type StudioInterview,
} from "@handovr/contracts";
import { api, ApiError, encoded, endpoint, useResource } from "./api.js";
import {
  Badge,
  date,
  Dialog,
  Failure,
  formValues,
  generationLabel,
  Header,
  interviewUrl,
  Loading,
  Panel,
  projectUrl,
  State,
} from "./ui.js";

const metrics = [
  { key: "projects", title: "Projects", icon: "▱" },
  { key: "awaiting", title: "Awaiting participation", icon: "◷" },
  { key: "active", title: "Active interviews", icon: "◉" },
  { key: "completed", title: "Completed interviews", icon: "✓" },
  { key: "review", title: "Artifacts to review", icon: "▤" },
  { key: "gaps", title: "Open knowledge gaps", icon: "◇" },
] as const;
const query = () => new URLSearchParams(window.location.search);
const createButton = (
  <a href="/projects/new" className="button primary">
    + New project
  </a>
);

export function Dashboard() {
  const summary = useResource("/dashboard", studioDashboardSchema);
  return (
    <>
      <Header
        title="Dashboard"
        detail="Track interviews, discovery progress, and knowledge ready for review."
        actions={createButton}
      />
      {summary.error ? (
        <Failure error={summary.error} retry={summary.reload} />
      ) : summary.value ? (
        <>
          <div className="metrics">
            {metrics.map((metric) => (
              <article key={metric.key} className="metric">
                <span className="metric-icon" aria-hidden="true">
                  {metric.icon}
                </span>
                <strong>{summary.value?.[metric.key]}</strong>
                <span>{metric.title}</span>
              </article>
            ))}
          </div>
          <div className="dashboard-grid">
            <Panel
              title="Projects"
              actions={
                <a href="/projects" className="text-link">
                  View all →
                </a>
              }
            >
              <ProjectTable compact />
            </Panel>
            <Panel title="Recent activity">
              {summary.value.activity.length ? (
                <ol className="timeline">
                  {summary.value.activity.map((event, index) => (
                    <li key={event.at + index}>
                      <span className="timeline-dot" aria-hidden="true" />
                      <div>
                        <strong>{event.label}</strong>
                        <a
                          href={
                            event.interviewId
                              ? interviewUrl(event.projectId, event.interviewId)
                              : projectUrl(event.projectId)
                          }
                        >
                          {event.projectName}
                        </a>
                        <time dateTime={event.at}>{date(event.at)}</time>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <State
                  title="No activity yet"
                  detail="Project and interview activity will appear here."
                />
              )}
            </Panel>
          </div>
        </>
      ) : (
        <Loading />
      )}
    </>
  );
}

export function Projects() {
  return (
    <>
      <Header
        title="Projects"
        detail="Set up a project and invite the people who know the process."
        actions={createButton}
      />
      <Panel>
        <ProjectTable />
      </Panel>
    </>
  );
}
function ProjectTable({ compact = false }: { compact?: boolean }) {
  const after = query().get("after");
  const result = useResource(
    "/projects?limit=" +
      (compact ? "8" : "20") +
      (!compact && after ? "&after=" + encoded(after) : ""),
    studioProjectsSchema,
  );
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  if (result.error)
    return <Failure error={result.error} retry={result.reload} />;
  if (!result.value) return <Loading />;
  if (!result.value.items.length)
    return (
      <State
        title="No projects on this page"
        detail="Create a project to capture a team's process and the expertise behind it."
        action={
          after ? (
            <a href="/projects">First page</a>
          ) : (
            <a href="/projects/new">Create a project →</a>
          )
        }
      />
    );
  const projects = result.value.items.filter(
    (project) =>
      (!status || project.latestInterview?.status === status) &&
      (project.name + " " + project.objective.statement)
        .toLowerCase()
        .includes(filter.toLowerCase().trim()),
  );
  return (
    <>
      {!compact && (
        <div className="filters">
          <label>
            Filter this page
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Search projects"
            />
          </label>
          <label>
            Latest interview
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">Any status</option>
              <option value="created">Created</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="interrupted">Interrupted</option>
            </select>
          </label>
        </div>
      )}
      {projects.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Project</th>
                <th>Latest interview</th>
                <th>Coverage</th>
                {!compact && <th>Generation</th>}
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((project) => {
                const last = project.latestInterview;
                return (
                  <tr key={project.id}>
                    <td>
                      <a className="row-link" href={projectUrl(project.id)}>
                        {project.name}
                      </a>
                      <small className="truncate">
                        {project.objective.statement}
                      </small>
                      {project.needsReview && (
                        <small className="review-needed">Review needed</small>
                      )}
                    </td>
                    <td>
                      {last ? (
                        <>
                          <Badge value={last.status} />
                          {last.participantName && (
                            <small>{last.participantName}</small>
                          )}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {last?.coverage != null
                        ? last.coverage + "%"
                        : "Not assessed"}
                    </td>
                    {!compact && (
                      <td>
                        <Badge
                          value={generationLabel(last?.generation ?? null)}
                        />
                      </td>
                    )}
                    <td>
                      <small>
                        {date(
                          last && last.updatedAt > project.updatedAt
                            ? last.updatedAt
                            : project.updatedAt,
                        )}
                      </small>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <State title="No matching projects" />
      )}
      {!compact && (
        <div className="pagination">
          {after && <a href="/projects">First page</a>}
          {result.value.after && (
            <a href={"/projects?after=" + encoded(result.value.after)}>
              Next page →
            </a>
          )}
        </div>
      )}
    </>
  );
}

export function NewProject({ session }: { session: StudioSession }) {
  const requestId = useRef(crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  return (
    <>
      <Header
        title="Create project"
        detail="Define what the interview should uncover."
        crumb={<a href="/projects">Projects</a>}
      />
      <Panel title="Project details" className="form-panel">
        {error instanceof Error && <Failure error={error} />}
        <form
          onSubmit={async (event) => {
            const values = formValues(event);
            setBusy(true);
            setError(undefined);
            try {
              const body = studioCreateProjectSchema.parse({
                requestId: requestId.current,
                name: values.get("name"),
                objective: values.get("objective"),
                discoveryProfileId: "business-process-v1",
              });
              const project = await api("/projects", studioProjectSchema, {
                method: "POST",
                csrf: session.csrfToken,
                body,
              });
              window.location.assign(projectUrl(project.id) + "?created=1");
            } catch (error) {
              setError(error);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Project name
            <input
              name="name"
              required
              maxLength={160}
              autoFocus
              placeholder="Supplier onboarding"
            />
          </label>
          <label>
            Business objective
            <textarea
              name="objective"
              required
              maxLength={2000}
              rows={5}
              placeholder="Describe the process, decisions, and exceptions to capture."
            />
          </label>
          <label>
            Discovery profile
            <select defaultValue="business-process-v1">
              <option value="business-process-v1">
                Business Process Discovery
              </option>
            </select>
          </label>
          <div className="actions">
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "Creating…" : "Create project"}
            </button>
            <a href="/projects" className="button secondary">
              Cancel
            </a>
          </div>
        </form>
      </Panel>
    </>
  );
}

function InterviewTable({
  items,
  destination,
}: {
  items: StudioInterview[];
  destination?: string;
}) {
  if (!items.length)
    return (
      <State
        title="No interviews on this page"
        detail="Add a participant and create an interview from their project."
      />
    );
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Participant</th>
            <th>Interview</th>
            <th>Invitation</th>
            <th>Generation</th>
            <th>Coverage</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                <a
                  href={
                    interviewUrl(item.projectId, item.id) +
                    (destination ? "/" + destination : "")
                  }
                  className="row-link"
                >
                  {item.participantName ?? "Participant"}
                </a>
                <small>{date(item.createdAt)}</small>
              </td>
              <td>
                <Badge value={item.status} />
              </td>
              <td>
                <Badge value={item.invitationStatus} />
              </td>
              <td>
                <Badge value={generationLabel(item.generation)} />
              </td>
              <td>
                {item.coverage == null ? "Not assessed" : item.coverage + "%"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const workspaceNames: Record<string, string> = {
  artifacts: "Artifacts",
  review: "Review",
  trace: "Execution trace",
};
export function InterviewIndex({ area }: { area: string }) {
  const after = query().get("after");
  const result = useResource(
    "/interviews" + (after ? "?after=" + encoded(after) : ""),
    studioInterviewPageSchema,
  );
  const sub = workspaceNames[area];
  return (
    <>
      <Header
        title={sub ?? "Interviews"}
        detail={
          sub
            ? "Choose an interview to open its workspace."
            : "Inspect invitation, interview, and artifact progress."
        }
      />
      <Panel title={sub ? "Select an interview" : "Interview list"}>
        {result.error ? (
          <Failure error={result.error} retry={result.reload} />
        ) : result.value ? (
          <>
            <InterviewTable
              items={result.value.items}
              {...(sub && { destination: area })}
            />
            <div className="pagination">
              {after && <a href={"/" + area}>First page</a>}
              {result.value.after && (
                <a href={"/" + area + "?after=" + encoded(result.value.after)}>
                  Next page →
                </a>
              )}
            </div>
          </>
        ) : (
          <Loading />
        )}
      </Panel>
    </>
  );
}

export function ProjectDetail({
  session,
  projectId,
}: {
  session: StudioSession;
  projectId: string;
}) {
  const path = endpoint("/projects", projectId);
  const pages = query();
  const participantsAfter = pages.get("participantsAfter");
  const interviewsAfter = pages.get("interviewsAfter");
  const pageQuery = new URLSearchParams();
  if (participantsAfter) pageQuery.set("participantsAfter", participantsAfter);
  if (interviewsAfter) pageQuery.set("interviewsAfter", interviewsAfter);
  const result = useResource(
    path + (pageQuery.size ? "?" + pageQuery.toString() : ""),
    studioProjectDetailSchema,
  );
  const activity = useResource(
    "/dashboard?projectId=" + encoded(projectId),
    studioDashboardSchema,
  );
  const addKey = useRef(crypto.randomUUID());
  const interviewKey = useRef(crypto.randomUUID());
  const [action, setAction] = useState<
    "participant" | "interview" | "delete" | null
  >(null);
  const [error, setError] = useState<unknown>();
  const [message, setMessage] = useState(
    pages.has("created") ? "Project created." : "",
  );
  const [busy, setBusy] = useState(false);
  if (result.error)
    return <Failure error={result.error} retry={result.reload} />;
  if (!result.value) return <Loading />;
  const { project, participantPage, interviewPage, maxDurationSeconds } =
    result.value;
  const perform = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Header
        title={project.name}
        detail={project.objective.statement}
        crumb={<a href="/projects">Projects</a>}
        actions={
          <button
            type="button"
            className="button primary"
            disabled={!participantPage.items.length || !maxDurationSeconds}
            onClick={() => {
              setError(undefined);
              setAction("interview");
            }}
          >
            + Create interview
          </button>
        }
      />
      {message && (
        <p className="notice success" role="status">
          {message}
        </p>
      )}
      <div className="project-meta">
        <Badge value={project.status} />
        <span>Business Process Discovery</span>
        <span>Updated {date(project.updatedAt)}</span>
      </div>
      <Panel
        title="Participants"
        actions={
          <button
            className="button secondary small"
            type="button"
            onClick={() => {
              setError(undefined);
              setAction("participant");
            }}
          >
            + Add participant
          </button>
        }
      >
        {participantPage.items.length ? (
          <ul className="people">
            {participantPage.items.map((person) => (
              <li key={person.id}>
                <span className="avatar">
                  {person.displayName.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <strong>{person.displayName}</strong>
                  <small>Subject matter expert</small>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <State
            title="No participants"
            detail="Add the subject matter expert who will share their process."
          />
        )}
        <div className="pagination">
          {participantsAfter && <a href={projectUrl(projectId)}>First page</a>}
          {participantPage.after && (
            <a
              href={
                projectUrl(projectId) +
                "?participantsAfter=" +
                encoded(participantPage.after)
              }
            >
              Next participants →
            </a>
          )}
        </div>
      </Panel>
      <Panel title="Interviews">
        <InterviewTable items={interviewPage.items} />
        <div className="pagination">
          {interviewsAfter && <a href={projectUrl(projectId)}>First page</a>}
          {interviewPage.after && (
            <a
              href={
                projectUrl(projectId) +
                "?interviewsAfter=" +
                encoded(interviewPage.after)
              }
            >
              Next interviews →
            </a>
          )}
        </div>
        {!maxDurationSeconds && (
          <p className="notice">Voice setup is currently unavailable.</p>
        )}
      </Panel>
      <Panel title="Knowledge activity">
        {activity.error ? (
          <Failure error={activity.error} retry={activity.reload} />
        ) : activity.value ? (
          <>
            <div className="project-meta">
              <span>{activity.value.published} published artifacts</span>
              <span>{activity.value.review} drafts to review</span>
              <span>{activity.value.gaps} open gaps</span>
            </div>
            <ol className="timeline">
              {activity.value.activity.map((event, index) => (
                <li key={event.at + index}>
                  <span className="timeline-dot" aria-hidden="true" />
                  <div>
                    {event.interviewId ? (
                      <a href={interviewUrl(projectId, event.interviewId)}>
                        {event.label}
                      </a>
                    ) : (
                      <strong>{event.label}</strong>
                    )}
                    <time dateTime={event.at}>{date(event.at)}</time>
                  </div>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <Loading />
        )}
      </Panel>
      <Panel
        title="Project data"
        actions={
          <button
            type="button"
            className="button danger"
            onClick={() => {
              setError(undefined);
              setAction("delete");
            }}
          >
            Delete project
          </button>
        }
      >
        <p>
          Deletion removes the project and its associated interviews, evidence,
          and artifacts.
        </p>
      </Panel>
      {action && (
        <Dialog
          title={
            action === "participant"
              ? "Add participant"
              : action === "interview"
                ? "Create interview"
                : "Delete project"
          }
          onClose={() => {
            if (!busy) setAction(null);
          }}
        >
          {error instanceof Error && <Failure error={error} />}
          <form
            onSubmit={(event) => {
              const values = formValues(event);
              void perform(async () => {
                if (action === "participant") {
                  const body = studioAddParticipantSchema.parse({
                    requestId: addKey.current,
                    displayName: values.get("displayName"),
                  });
                  await api(path + "/participants", participantSchema, {
                    method: "POST",
                    csrf: session.csrfToken,
                    body,
                  });
                  addKey.current = crypto.randomUUID();
                  setMessage("Participant added.");
                  setAction(null);
                  result.reload();
                } else if (action === "interview") {
                  const body = studioCreateInterviewSchema.parse({
                    requestId: interviewKey.current,
                    participantId: values.get("participantId"),
                    durationSeconds: Number(values.get("durationSeconds")),
                  });
                  const item = await api(
                    path + "/interviews",
                    studioInterviewSchema,
                    { method: "POST", csrf: session.csrfToken, body },
                  );
                  window.location.assign(interviewUrl(projectId, item.id));
                } else {
                  if (values.get("confirmation") !== project.name)
                    throw new ApiError(
                      "invalid_input",
                      "Type the project name exactly to confirm.",
                    );
                  const body = studioDeleteProjectSchema.parse({
                    confirmation: project.id,
                    expectedRevision: project.revision,
                  });
                  await api(path, studioOkSchema, {
                    method: "DELETE",
                    csrf: session.csrfToken,
                    body,
                  });
                  window.location.assign("/projects");
                }
              });
            }}
          >
            {action === "participant" && (
              <label>
                Participant name
                <input name="displayName" required maxLength={120} />
              </label>
            )}
            {action === "interview" && (
              <>
                <label>
                  Participant
                  <select name="participantId" required>
                    {participantPage.items.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Duration in seconds
                  <input
                    name="durationSeconds"
                    type="number"
                    required
                    min={1}
                    max={maxDurationSeconds}
                    defaultValue={maxDurationSeconds}
                  />
                </label>
                <p className="muted">
                  Runtime limit {maxDurationSeconds} seconds, with Business
                  Process Discovery.
                </p>
              </>
            )}
            {action === "delete" && (
              <>
                <p>
                  This permanently removes the associated interviews,
                  transcript, claims, trace, and artifact versions.
                </p>
                <label>
                  Type “{project.name}” to confirm
                  <input name="confirmation" required />
                </label>
              </>
            )}
            <button
              className={
                "button " + (action === "delete" ? "danger" : "primary")
              }
              type="submit"
              disabled={busy}
            >
              {busy
                ? "Saving…"
                : action === "participant"
                  ? "Add participant"
                  : action === "interview"
                    ? "Create interview"
                    : "Permanently delete"}
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}
