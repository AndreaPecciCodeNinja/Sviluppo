"use client";

import { useEffect, useState } from "react";
import { formatRome } from "../lib/rome-time";
import type { TaskItem, TasksResponse } from "../lib/types";
import { getJson } from "./api";
import { Missing } from "./Missing";

const COLUMNS = [
  { key: "mine", title: "Assegnate a me" },
  { key: "unassigned", title: "Non assegnate" },
  { key: "others", title: "Assegnate ad altri" },
] as const;

export function Attivita() {
  const [closed, setClosed] = useState(false);
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<TasksResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      setData(null);
      try {
        const next = await getJson<TasksResponse>(`/api/tasks?closed=${closed ? "1" : "0"}`);
        if (!cancelled) setData(next);
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Errore.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [closed]);

  const needle = filter.trim().toLowerCase();
  const visible = (items: TaskItem[]) =>
    needle ? items.filter((item) => item.name.toLowerCase().includes(needle)) : items;

  return (
    <section className="panel" aria-labelledby="task-title">
      <div className="panel-head">
        <h2 id="task-title">Attività ClickUp</h2>
        <label>
          <input type="checkbox" checked={closed} onChange={(event) => setClosed(event.target.checked)} /> Includi chiuse
        </label>
      </div>
      {data?.user && (
        <p className="meta">
          Andrea è {data.user.username} ({data.user.email}
          {data.andreaIds.length > 1 ? `, ${data.andreaIds.length} profili nello stesso workspace` : ""}). Workspace{" "}
          {data.workspace?.name}.
        </p>
      )}
      <form className="filter" onSubmit={(event) => event.preventDefault()}>
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filtra i nomi già caricati"
          aria-label="Filtra le attività caricate"
        />
      </form>
      {loading && <p className="meta">Carico le attività…</p>}
      {error && <p className="error">{error}</p>}
      {data && !data.connected && (
        <Missing
          title="ClickUp non collegato"
          body="I tre gruppi ci sono, ma senza token non leggo attività vere e non ne invento."
          secrets={data.missing}
        />
      )}
      {data?.truncated && (
        <p className="note">
          Elenco parziale: le tue attività aperte arrivano dalle pagine più recenti, e lo stesso vale per quelle non
          assegnate e per quelle degli altri.
        </p>
      )}
      {data && (
      <div className="task-grid">
        {COLUMNS.map((column) => {
          const items = visible(data?.groups[column.key] ?? []);
          return (
            <section key={column.key} className="column" aria-label={column.title}>
              <h3>
                {column.title} <span className="count">{data?.connected ? items.length : "—"}</span>
              </h3>
              {data?.connected && items.length === 0 && <p className="meta">Nessuna attività in questo gruppo.</p>}
              {data && !data.connected && <p className="meta">In attesa del collegamento.</p>}
              {items.map((task) => (
                <article key={task.id} className="task">
                  {task.url ? (
                    <a href={task.url} target="_blank" rel="noopener noreferrer">
                      {task.name}
                    </a>
                  ) : (
                    <strong>{task.name}</strong>
                  )}
                  <p className="meta">
                    {task.status && <span className="badge">{task.status}</span>}
                    {task.list}
                    {task.due ? ` · scadenza ${formatRome(task.due, false)}` : ""}
                  </p>
                  {task.assignees.length > 0 && <p className="meta">{task.assignees.join(", ")}</p>}
                </article>
              ))}
        </section>
      );
    })}
      </div>
      )}
    </section>
  );
}
