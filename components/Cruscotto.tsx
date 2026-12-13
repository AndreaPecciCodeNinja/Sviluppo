"use client";

import { useEffect, useState } from "react";
import type { StatusResponse } from "../lib/types";
import { Attivita } from "./Attivita";
import { getJson } from "./api";
import { Calendario } from "./Calendario";
import { Documenti } from "./Documenti";
import { Drive } from "./Drive";
import { Posta } from "./Posta";

type Section = "posta" | "calendario" | "attivita" | "documenti" | "drive";

const NAV: { id: Section; label: string }[] = [
  { id: "posta", label: "Posta" },
  { id: "calendario", label: "Calendario" },
  { id: "attivita", label: "Attività" },
  { id: "documenti", label: "Documenti" },
  { id: "drive", label: "OneDrive" },
];

export function Cruscotto() {
  const [section, setSection] = useState<Section>("posta");
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const next = await getJson<StatusResponse>("/api/status");
        if (!cancelled) setStatus(next);
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Errore.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="app">
      <header className="top">
        <div>
          <h1 className="brand">Cruscotto</h1>
          <p className="who">Andrea Pecci · Go2Tec e CodeNinja, tenuti separati</p>
        </div>
        <div className="pills" aria-label="Stato dei collegamenti">
          <span className={status?.mail.go2tec.connected ? "pill on" : "pill off"}>
            Posta Go2Tec {status?.mail.go2tec.connected ? "collegata" : "non collegata"}
          </span>
          <span className={status?.mail.codeninja.connected ? "pill on" : "pill off"}>
            Posta CodeNinja {status?.mail.codeninja.connected ? "collegata" : "non collegata"}
          </span>
          <span className={status?.clickup.connected ? "pill on" : "pill off"}>
            ClickUp {status?.clickup.connected ? "collegato" : "non collegato"}
          </span>
        </div>
      </header>
      <nav className="nav" aria-label="Sezioni">
        {NAV.map((item) => (
          <button key={item.id} type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)}>
            {item.label}
          </button>
        ))}
      </nav>
      {error && <p className="error">{error}</p>}
      {status ? <SectionView section={section} status={status} /> : <p className="meta">Preparo il cruscotto…</p>}
    </main>
  );
}

function SectionView({ section, status }: { section: Section; status: StatusResponse }) {
  switch (section) {
    case "posta":
      return <Posta slots={status.mail} />;
    case "calendario":
      return <Calendario slots={status.calendar} />;
    case "attivita":
      return <Attivita />;
    case "documenti":
      return <Documenti />;
    case "drive":
      return <Drive slots={status.drive} />;
    default: {
      const unexpected: never = section;
      return unexpected;
    }
  }
}
