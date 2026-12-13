"use client";

import { useEffect, useState } from "react";
import { addCalendarDays, mondayOf, romeToday } from "../lib/rome-time";
import type { AccountKey, CalendarEvent, CalendarResponse, Slot } from "../lib/types";
import { getJson } from "./api";
import { Missing } from "./Missing";

function go2tecCopy(email: string): string {
  return `Il calendario ${email} non è collegato: non c’è un connettore calendario Go2Tec. Il calendario CodeNinja è l’altro riquadro e resta vuoto finché manca il suo token. Non mostro impegni inventati.`;
}

export function Calendario({ slots }: { slots: Record<AccountKey, Slot> }) {
  const today = romeToday();
  const [account, setAccount] = useState<AccountKey>("codeninja");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addCalendarDays(today, 6));
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      setData(null);
      try {
        const next = await getJson<CalendarResponse>(
          `/api/calendar?account=${account}&start=${start}&end=${end}`,
        );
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
  }, [account, start, end]);

  const days = new Map<string, CalendarEvent[]>();
  for (const event of data?.events ?? []) {
    const key = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Rome",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(event.start));
    const list = days.get(key) ?? [];
    list.push(event);
    days.set(key, list);
  }

  return (
    <section className="panel" aria-labelledby="cal-title">
      <div className="panel-head">
        <h2 id="cal-title">Calendario</h2>
        <div className="account-switch" role="group" aria-label="Calendario">
          {(["go2tec", "codeninja"] as const).map((key) => (
            <button key={key} type="button" data-account={key} aria-pressed={account === key} onClick={() => setAccount(key)}>
              {slots[key].label}
            </button>
          ))}
        </div>
      </div>
      <div className="presets">
        <button
          type="button"
          onClick={() => {
            const monday = mondayOf(romeToday());
            setStart(monday);
            setEnd(addCalendarDays(monday, 6));
          }}
        >
          Questa settimana
        </button>
        <button
          type="button"
          onClick={() => {
            const now = romeToday();
            setStart(now);
            setEnd(addCalendarDays(now, 6));
          }}
        >
          Prossimi 7 giorni
        </button>
        <form
          className="dates"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            setStart(String(form.get("start") ?? start));
            setEnd(String(form.get("end") ?? end));
          }}
        >
          <label>
            Dal <input name="start" type="date" defaultValue={start} key={`s-${start}`} />
          </label>
          <label>
            Al <input name="end" type="date" defaultValue={end} key={`e-${end}`} />
          </label>
          <button className="primary" type="submit">
            Mostra intervallo
          </button>
        </form>
      </div>
      <p className="meta">
        Intervallo {start} – {end}, ora di Roma. {loading ? "Carico gli impegni…" : data ? `${data.events.length} impegni.` : ""}
      </p>
      {error && <p className="error">{error}</p>}
      {data && !data.connected && (
        <Missing
          title={`Calendario ${data.label} non collegato`}
          body={
            account === "go2tec"
              ? go2tecCopy(data.email)
              : `Il calendario ${data.email} non è collegato a questo cruscotto. Non mostro impegni di esempio.`
          }
          secrets={data.missing}
        />
      )}
      {data?.connected && data.events.length === 0 && !loading && (
        <p className="note">Nessun impegno in questo intervallo.</p>
      )}
      {data?.truncated && <p className="note">Ci sono altri impegni oltre quelli mostrati.</p>}
      {[...days.entries()].map(([day, events]) => (
        <section key={day} className="day">
          <h3>{day}</h3>
          {events.map((event) => (
            <article key={event.id} className={event.cancelled ? "event cancelled" : "event"}>
              <strong>{event.subject}</strong>
              <p className="meta">
                {event.allDay ? "Tutto il giorno" : `${event.startLabel} – ${event.endLabel}`}
                {event.showAs ? ` · ${event.showAs}` : ""}
                {event.cancelled ? " · annullato" : ""}
              </p>
              {event.location && <p className="meta">{event.location}</p>}
              <p className="meta">{event.organizer}</p>
              {event.webLink && (
                <p>
                  <a href={event.webLink} target="_blank" rel="noopener noreferrer">
                    Apri in Outlook
                  </a>
                </p>
              )}
            </article>
          ))}
        </section>
      ))}
    </section>
  );
}
