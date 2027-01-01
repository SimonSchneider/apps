// The AI assistants that can use the app for someone, in apps that have tools for them.
import { useEffect, useState } from "preact/hooks";
import { api, loginUrl, type Agent, type AgentRequest } from "../api.ts";
import { app } from "../app.ts";
import { errorMessage } from "../errors.ts";
import { HttpError } from "../sync/syncer.ts";
import { showToast } from "./toast.tsx";

/** Those that the user let in, and how to connect another. */
export function Agents() {
  const { look, texts } = app;
  const { classes, date } = look;
  const t = texts.agents!;
  const [agents, setAgents] = useState<Agent[]>();
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<Agent>();
  const load = () => api.agents().then(setAgents, (err) => setError(errorMessage(err)));
  useEffect(() => void load(), []);
  const remove = (agent: Agent) => {
    setRemoving(undefined);
    void api.removeAgent(agent.id).then(load, (err) => showToast({ text: errorMessage(err) }));
  };
  return (
    <look.Screen title={t.title} back="/account" returns>
      <p class="hint lead">{t.text}</p>
      <look.Copy {...t.address} what="address" value={`${location.origin}/mcp`} />
      <p class="hint">{t.hint}</p>
      {error && <p class="hint">{error}</p>}
      {agents && agents.length > 0 && (
        <ul class="rows" aria-label={t.connected}>
          {agents.map((a) => (
            <li key={a.id}>
              <span>
                {a.name}
                <small>{t.dates(date(a.createdAt), date(a.usedAt))}</small>
              </span>
              <button type="button" class={classes.row} aria-label={t.removeLabel(a.name)} onClick={() => setRemoving(a)}>
                {t.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      {removing && <look.Confirm {...t.confirm} title={t.confirm.title(removing.name)} onClose={() => setRemoving(undefined)} onConfirm={() => remove(removing)} />}
    </look.Screen>
  );
}

/** Where an assistant sends people to ask for access: /connect. */
export function Connect() {
  const { look, texts } = app;
  const { classes } = look;
  const t = texts.agents!;
  const query = location.search;
  const [asked, setAsked] = useState<AgentRequest>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const failed = (err: unknown) => {
    const status = err instanceof HttpError ? err.status : 0;
    if (status === 401) return location.assign(loginUrl());
    setError(status === 400 ? t.invalid : errorMessage(err));
    setBusy(false);
  };
  useEffect(() => void api.agentRequest(query).then(setAsked, failed), []);
  const allow = () => {
    setBusy(true);
    void api.allowAgent(query).then(({ redirect }) => location.assign(redirect), failed);
  };
  return (
    <look.Screen title={t.connect} back="/account/assistants" returns>
      {error && <p class="empty">{error}</p>}
      {asked && !error && (
        <>
          <p>{t.asks(asked)}</p>
          {typeof t.can === "string" ? <p>{t.can}</p> : t.can}
          <p class="hint">{t.where(asked)}</p>
          <button type="button" class={classes.main} disabled={busy} onClick={allow}>
            {t.allow}
          </button>
          <button type="button" class={classes.below} disabled={busy} onClick={() => location.assign(asked.deny)}>
            {t.deny}
          </button>
        </>
      )}
    </look.Screen>
  );
}
