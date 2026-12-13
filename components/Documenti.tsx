"use client";

import { useEffect, useState } from "react";
import { formatRome } from "../lib/rome-time";
import { pageListNote } from "../lib/doc-pages";
import type { DocsResponse } from "../lib/types";
import { getJson } from "./api";
import { Missing } from "./Missing";

export function Documenti() {
  const [data, setData] = useState<DocsResponse | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const next = await getJson<DocsResponse>("/api/docs");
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
  }, []);

  const needle = filter.trim().toLowerCase();
  const docs = (data?.docs ?? []).filter((doc) => {
    if (!needle) return true;
    return (
      doc.name.toLowerCase().includes(needle) ||
      doc.pages.some((page) => page.name.toLowerCase().includes(needle))
    );
  });

  return (
    <section className="panel" aria-labelledby="docs-title">
      <div className="panel-head">
        <h2 id="docs-title">Documenti ClickUp</h2>
        {data?.workspace && <p className="meta">{data.workspace.name}</p>}
      </div>
      <form className="filter" onSubmit={(event) => event.preventDefault()}>
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filtra documenti e pagine caricati"
          aria-label="Filtra i documenti"
        />
      </form>
      {loading && <p className="meta">Carico i documenti…</p>}
      {error && <p className="error">{error}</p>}
      {data && !data.connected && (
        <Missing
          title="Documenti non collegati"
          body="Senza il token ClickUp non elenco documenti. I link, quando ci sono, aprono il doc su ClickUp."
          secrets={data.missing}
        />
      )}
      {data?.truncated && <p className="note">Ci sono altri documenti oltre questa pagina.</p>}
      {data?.connected && docs.length === 0 && !loading && <p className="note">Nessun documento con questo filtro.</p>}
      <div className="list">
        {docs.map((doc) => {
          const pagesNote = pageListNote(doc.pagesStatus);
          return (
          <article key={doc.id} className="doc">
            <a href={doc.url} target="_blank" rel="noopener noreferrer">
              {doc.name}
            </a>
            <p className="meta">{formatRome(doc.updated)}</p>
            {pagesNote && <p className="meta">{pagesNote}</p>}
            {doc.pages.length > 0 && (
              <ul className="pages">
                {doc.pages.map((page) => (
                  <li key={page.id}>
                    <a href={page.url} target="_blank" rel="noopener noreferrer">
                      {page.name}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </article>
          );
        })}
      </div>
    </section>
  );
}
