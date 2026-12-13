"use client";

import { useRef, useState, type FormEvent } from "react";
import { formatRome } from "../lib/rome-time";
import type { AccountKey, DriveResponse, Slot } from "../lib/types";
import { getJson } from "./api";
import { Missing } from "./Missing";

function driveIntro(account: AccountKey, slot: Slot): string {
  if (slot.connected) return `OneDrive ${slot.label}, account ${slot.email}. La ricerca interroga questo drive.`;
  switch (account) {
    case "go2tec":
      return `OneDrive Go2Tec (${slot.email}) non è collegato. La ricerca in questo riquadro non parte e non elenca file dell’altro account.`;
    case "codeninja":
      return `OneDrive CodeNinja è l’account ${slot.email}. Senza token la ricerca non interroga il drive e non mostra un elenco fisso.`;
    default: {
      const unexpected: never = account;
      return unexpected;
    }
  }
}

function sizeLabel(bytes: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function DriveSlot({ account, slot }: { account: AccountKey; slot: Slot }) {
  const [draft, setDraft] = useState("");
  const [data, setData] = useState<DriveResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const searchSeq = useRef(0);

  async function search(event: FormEvent) {
    event.preventDefault();
    const seq = ++searchSeq.current;
    setLoading(true);
    setError(null);
    try {
      const next = await getJson<DriveResponse>(`/api/drive?account=${account}&q=${encodeURIComponent(draft)}`);
      if (seq !== searchSeq.current) return;
      setData(next);
    } catch (caught) {
      if (seq !== searchSeq.current) return;
      setError(caught instanceof Error ? caught.message : "Errore.");
    } finally {
      if (seq === searchSeq.current) setLoading(false);
    }
  }

  const intro = driveIntro(account, slot);

  return (
    <section className="drive-card" data-account={account} aria-label={`OneDrive ${slot.label}`}>
      <h3>OneDrive {slot.label}</h3>
      {slot.connected ? (
        <p className="meta">{intro}</p>
      ) : (
        <Missing title={`OneDrive ${slot.label} non collegato`} body={intro} secrets={slot.missing} />
      )}
      <form className="search" onSubmit={(event) => void search(event)}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={`Cerca in OneDrive ${slot.label}`}
          aria-label={`Cerca in OneDrive ${slot.label}`}
        />
        <button className="primary" type="submit">
          Cerca
        </button>
      </form>
      {loading && <p className="meta">Cerco…</p>}
      {error && <p className="error">{error}</p>}
      {data?.code === "empty_query" && <p className="note">{data.message}</p>}
      {data?.code === "not_connected" && <p className="note">Ricerca non eseguita: questo account non è collegato.</p>}
      {data?.code === "ok" && data.results.length === 0 && <p className="note">{data.message}</p>}
      {data?.results.map((hit) => (
        <article key={hit.id} className="hit">
          {hit.url ? (
            <a href={hit.url} target="_blank" rel="noopener noreferrer">
              {hit.name}
            </a>
          ) : (
            <strong>{hit.name}</strong>
          )}
          <p className="meta">
            {hit.folder ? "Cartella" : "File"}
            {sizeLabel(hit.size) ? ` · ${sizeLabel(hit.size)}` : ""} · {formatRome(hit.modified)}
          </p>
          <p className="meta">{hit.path}</p>
        </article>
      ))}
    </section>
  );
}

export function Drive({ slots }: { slots: Record<AccountKey, Slot> }) {
  return (
    <section className="panel" aria-labelledby="drive-title">
      <div className="panel-head">
        <h2 id="drive-title">OneDrive</h2>
      </div>
      <div className="drive-grid">
        <DriveSlot account="codeninja" slot={slots.codeninja} />
        <DriveSlot account="go2tec" slot={slots.go2tec} />
      </div>
    </section>
  );
}
