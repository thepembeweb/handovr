import { useEffect, useState } from "react";

interface AppInfo {
  name: string;
  displayName: string;
  tagline: string;
  apiVersion: string;
}

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [connectionError, setConnectionError] = useState(false);

  useEffect(() => {
    fetch("/api/v1/info")
      .then((response) => {
        if (!response.ok) throw new Error("Backend unavailable");
        return response.json() as Promise<AppInfo>;
      })
      .then(setInfo)
      .catch(() => setConnectionError(true));
  }, []);

  return (
    <div className="app-shell">
      <aside>
        <div className="brand">handovr.</div>
        <nav aria-label="Primary navigation">
          <a className="active" href="#dashboard">
            Dashboard
          </a>
          <a href="#projects">Projects</a>
          <a href="#interviews">Interviews</a>
          <a href="#artifacts">Knowledge artifacts</a>
        </nav>
      </aside>
      <main>
        <header>
          <p>Human expertise. Captured.</p>
          <h1>Dashboard</h1>
        </header>
        <section className="status-card" aria-live="polite">
          {info ? (
            <>
              <strong>{info.displayName}</strong>
              <span>Backend {info.apiVersion} connected</span>
            </>
          ) : connectionError ? (
            <span>
              Backend unavailable. Start the API to load application
              information.
            </span>
          ) : (
            <span>Connecting to the backend...</span>
          )}
        </section>
        <section className="capability-grid">
          <article>
            <h2>Projects</h2>
            <p>Project setup is not implemented in M0.</p>
          </article>
          <article>
            <h2>Interviews</h2>
            <p>Voice interviewing is not implemented in M0.</p>
          </article>
          <article>
            <h2>Knowledge artifacts</h2>
            <p>Artifact generation and review are not implemented in M0.</p>
          </article>
        </section>
      </main>
    </div>
  );
}
