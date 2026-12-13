export function Missing({ title, body, secrets }: { title: string; body: string; secrets: string[] }) {
  return (
    <div className="missing">
      <p className="missing-title">{title}</p>
      <p>{body}</p>
      {secrets.length > 0 && (
        <details>
          <summary>Cosa configurare</summary>
          <ul className="secrets">
            {secrets.map((secret) => (
              <li key={secret}>
                <code>{secret}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
