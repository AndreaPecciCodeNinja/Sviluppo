"use client";

import { useEffect, useRef, useState } from "react";
import { formatRome } from "../lib/rome-time";
import type { AccountKey, MailDetailResponse, MailListResponse, MailMessage, Slot } from "../lib/types";
import { MAIL_FOLDERS, folderLabel, type MailFolder } from "../lib/queries";
import { getJson } from "./api";
import { Missing } from "./Missing";

export function Posta({ slots }: { slots: Record<AccountKey, Slot> }) {
  const [account, setAccount] = useState<AccountKey>("go2tec");
  const [folder, setFolder] = useState<MailFolder>("all");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<MailMessage[]>([]);
  const [nextSkip, setNextSkip] = useState<number | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<MailDetailResponse["message"]>(null);
  const [capped, setCapped] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = useRef({ account, folder, query });
  const openSeq = useRef(0);
  const moreSeq = useRef(0);
  view.current = { account, folder, query };

  function sameView(at: { account: AccountKey; folder: MailFolder; query: string }) {
    return view.current.account === at.account && view.current.folder === at.folder && view.current.query === at.query;
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      setConnected(null);
      setMessages([]);
      setCapped(false);
      setSelected(null);
      setDetail(null);
      try {
        const data = await getJson<MailListResponse>(
          `/api/mail?account=${account}&folder=${folder}&q=${encodeURIComponent(query)}&skip=0`,
        );
        if (cancelled) return;
        setConnected(data.connected);
        setMissing(data.missing);
        setMessages(data.messages);
        setNextSkip(data.nextSkip);
        setCapped(data.capped);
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
  }, [account, folder, query]);

  async function more() {
    if (nextSkip == null) return;
    const at = view.current;
    const skip = nextSkip;
    const seq = ++moreSeq.current;
    const data = await getJson<MailListResponse>(
      `/api/mail?account=${at.account}&folder=${at.folder}&q=${encodeURIComponent(at.query)}&skip=${skip}`,
    );
    if (seq !== moreSeq.current || !sameView(at)) return;
    setMessages((current) => [...current, ...data.messages]);
    setNextSkip(data.nextSkip);
    setCapped(data.capped);
  }

  async function open(id: string) {
    const at = view.current;
    const seq = ++openSeq.current;
    setSelected(id);
    setDetail(null);
    const data = await getJson<MailDetailResponse>(
      `/api/mail/message?account=${at.account}&id=${encodeURIComponent(id)}`,
    );
    if (seq !== openSeq.current || !sameView(at)) return;
    setDetail(data.message);
  }

  const slot = slots[account];

  return (
    <section className="panel" aria-labelledby="posta-title">
      <div className="panel-head">
        <h2 id="posta-title">Posta</h2>
        <div className="account-switch" role="group" aria-label="Casella">
          {(["go2tec", "codeninja"] as const).map((key) => (
            <button
              key={key}
              type="button"
              data-account={key}
              aria-pressed={account === key}
              onClick={() => {
                setAccount(key);
                setDraft("");
                setQuery("");
              }}
            >
              {slots[key].label}
            </button>
          ))}
        </div>
      </div>
      <p className="meta">
        Casella {slot.label}: {slot.email}. Le due caselle restano separate.
      </p>
      <div className="toolbar">
        <label>
          Cartella{" "}
          <select value={folder} onChange={(event) => setFolder(event.target.value as MailFolder)}>
            {MAIL_FOLDERS.map((item) => (
              <option key={item} value={item}>
                {folderLabel(item)}
              </option>
            ))}
          </select>
        </label>
        <form
          className="search"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(draft);
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={`Cerca in ${slot.label}`}
            aria-label={`Cerca nella posta ${slot.label}`}
          />
          <button className="primary" type="submit">
            Cerca
          </button>
        </form>
      </div>
      {error && <p className="error">{error}</p>}
      {connected === false && !loading ? (
        <Missing
          title={`Posta ${slot.label} non collegata`}
          body={`La casella ${slot.email} non è collegata a questo cruscotto. Non mostro messaggi di esempio.`}
          secrets={missing.length > 0 ? missing : slot.missing}
        />
      ) : (
        <div className="mail-grid">
          <div className="list">
            {loading && <p className="meta">Carico la posta…</p>}
            {!loading && messages.length === 0 && <p className="meta">Nessun messaggio in questa vista.</p>}
            {messages.map((message) => (
              <button
                key={message.id}
                type="button"
                className="message"
                aria-current={selected === message.id}
                onClick={() => void open(message.id)}
              >
                <strong className={message.isRead ? undefined : "unread"}>{message.subject}</strong>
                <span className="meta">
                  {message.from} · {formatRome(message.received)}
                  {message.hasAttachments ? " · allegati" : ""}
                </span>
                {message.preview && <span className="meta">{message.preview}</span>}
              </button>
            ))}
            {nextSkip != null && (
              <button className="ghost" type="button" onClick={() => void more()}>
                Carica altri
              </button>
            )}
            {capped && <p className="meta">Questi sono i messaggi più recenti che il cruscotto carica in una volta.</p>}
          </div>
          <article className="reader">
            {!detail && <p>Apri un messaggio per leggerlo. Il testo resta in questa pagina, senza mischiarlo con l’altra casella.</p>}
            {detail && (
              <>
                <h3>{detail.subject}</h3>
                <p>Da {detail.from}</p>
                {detail.to && <p>A {detail.to}</p>}
                {detail.cc && <p>Cc {detail.cc}</p>}
                <p>{formatRome(detail.received)}</p>
                {detail.webLink && (
                  <p>
                    <a href={detail.webLink} target="_blank" rel="noopener noreferrer">
                      Apri in Outlook
                    </a>
                  </p>
                )}
                <pre>{detail.body || "Questo messaggio non ha testo."}</pre>
              </>
            )}
          </article>
        </div>
      )}
    </section>
  );
}
