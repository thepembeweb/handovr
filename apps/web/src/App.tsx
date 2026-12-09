import { useEffect, useRef, useState } from "react";
import {
  studioLoginSchema,
  studioOkSchema,
  studioSessionSchema,
  type StudioSession,
} from "@handovr/contracts";
import { api, ApiError } from "./api.js";
import { Failure, formValues, Header, Loading, State } from "./ui.js";
import {
  Dashboard,
  Projects,
  ProjectDetail,
  NewProject,
  InterviewIndex,
} from "./projects.js";
import { Interview } from "./interview.js";

const nav = [
  { href: "/dashboard", name: "Dashboard", icon: "▦" },
  { href: "/projects", name: "Projects", icon: "▱" },
  { href: "/interviews", name: "Interviews", icon: "◉" },
  { href: "/artifacts", name: "Artifacts", icon: "▤" },
  { href: "/review", name: "Review", icon: "✓" },
  { href: "/trace", name: "Execution trace", icon: "↝" },
];
const sections = new Set(["artifacts", "review", "trace"]);
function Brand() {
  return (
    <a href="/dashboard" className="brand" aria-label="Handovr dashboard">
      handovr<span>.</span>
    </a>
  );
}

function Login({
  onLogin,
  expired,
}: {
  onLogin: (session: StudioSession) => void;
  expired: boolean;
}) {
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <div className="login-brand">
        <Brand />
        <p>Human expertise. Captured.</p>
        <div className="login-decoration" aria-hidden="true" />
      </div>
      <section className="login-form">
        <Header
          title="Sign in to Studio"
          detail="Access your knowledge capture projects."
        />
        {expired && (
          <p className="notice" role="status">
            Your session expired. Sign in to continue.
          </p>
        )}
        {error instanceof Error && <Failure error={error} />}
        <form
          onSubmit={async (event) => {
            const values = formValues(event);
            setBusy(true);
            setError(undefined);
            try {
              const login = studioLoginSchema.parse({
                username: values.get("username"),
                password: values.get("password"),
              });
              onLogin(
                await api("/auth/login", studioSessionSchema, {
                  method: "POST",
                  body: login,
                }),
              );
            } catch (error) {
              setError(error);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Username
            <input
              name="username"
              autoComplete="username"
              required
              minLength={3}
              maxLength={64}
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
            />
          </label>
          <button className="button primary" disabled={busy} type="submit">
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

function screen(path: string[], session: StudioSession) {
  const [area, project, collection, interview, tab] = path;
  if (!area || area === "dashboard" || area === "login") return <Dashboard />;
  if (area === "projects") {
    if (!project) return <Projects />;
    if (project === "new") return <NewProject session={session} />;
    if (collection === "interviews" && interview)
      return (
        <Interview
          session={session}
          projectId={project}
          interviewId={interview}
          tab={tab}
        />
      );
    if (!collection)
      return <ProjectDetail session={session} projectId={project} />;
  }
  if (area === "interviews" || sections.has(area))
    return <InterviewIndex area={area} />;
  return (
    <State
      title="Page unavailable"
      action={<a href="/dashboard">Return to dashboard</a>}
    />
  );
}

export function App() {
  const [session, setSession] = useState<StudioSession | null>();
  const [error, setError] = useState<unknown>();
  const [expired, setExpired] = useState(false);
  const signedIn = useRef(false);
  const [check, setCheck] = useState(0);
  const path = window.location.pathname
    .split("/")
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
  useEffect(() => {
    const controller = new AbortController();
    const expiry = () => {
      if (signedIn.current) setExpired(true);
      signedIn.current = false;
      setSession(null);
    };
    const verify = () => {
      void api(
        "/auth/session",
        studioSessionSchema,
        undefined,
        controller.signal,
      )
        .then((value) => {
          if (!controller.signal.aborted) {
            signedIn.current = true;
            setSession(value);
            setError(undefined);
          }
        })
        .catch((error: ApiError) => {
          if (controller.signal.aborted) return;
          if (error.code === "unauthenticated") expiry();
          else setError(error);
        });
    };
    verify();
    window.addEventListener("studio-session-expired", expiry);
    const poll = window.setInterval(() => {
      if (!document.hidden) verify();
    }, 60000);
    return () => {
      controller.abort();
      window.clearInterval(poll);
      window.removeEventListener("studio-session-expired", expiry);
    };
  }, [check]);
  if (error instanceof Error && session === undefined)
    return (
      <main className="startup">
        <Brand />
        <Failure error={error} retry={() => setCheck((n) => n + 1)} />
      </main>
    );
  if (session === undefined)
    return (
      <main className="startup">
        <Brand />
        <Loading />
      </main>
    );
  if (!session)
    return (
      <Login
        expired={expired}
        onLogin={(value) => {
          signedIn.current = true;
          setSession(value);
          setExpired(false);
          if (
            window.location.pathname === "/" ||
            window.location.pathname === "/login"
          )
            window.history.replaceState(null, "", "/dashboard");
        }}
      />
    );
  const active = path[4] ?? (path[3] ? "interviews" : path[0]) ?? "dashboard";
  return (
    <div className="app-shell">
      <a href="#studio-main" className="skip">
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="brand-lockup">
          <Brand />
          <span>STUDIO</span>
        </div>
        <nav aria-label="Primary navigation">
          {nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={"/" + active === item.href ? "page" : undefined}
            >
              <span aria-hidden="true">{item.icon}</span>
              {item.name}
            </a>
          ))}
        </nav>
        <div className="identity">
          <span className="avatar" aria-hidden="true">
            {session.username.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <strong>{session.username}</strong>
            <small>Knowledge Manager</small>
          </div>
        </div>
        <button
          type="button"
          className="sign-out"
          onClick={async () => {
            try {
              await api("/auth/logout", studioOkSchema, {
                method: "POST",
                csrf: session.csrfToken,
              });
              signedIn.current = false;
              setSession(null);
              setExpired(false);
              setError(undefined);
              window.history.replaceState(null, "", "/login");
            } catch (error) {
              setError(error);
            }
          }}
        >
          Sign out
        </button>
      </aside>
      <main id="studio-main" className="main">
        <div className="topline">Human expertise. Captured.</div>
        {error instanceof Error && (
          <Failure error={error} retry={() => setCheck((n) => n + 1)} />
        )}
        {screen(path, session)}
      </main>
    </div>
  );
}
