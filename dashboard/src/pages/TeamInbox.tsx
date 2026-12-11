import { useEffect, useState, type FormEvent } from 'react';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { InboxError, loginInboxAgent, teamInboxApi, type InboxLogin } from '../services/teamInbox';
import './TeamInbox.css';

const refreshInterval = 15_000;
type InboxApi = ReturnType<typeof teamInboxApi>;

function AgentManager({ api }: { api: InboxApi }) {
  const agents = useQuery({ queryKey: ['team-inbox', 'agents'], queryFn: api.agents });
  const [confirmId, setConfirmId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const deactivate = useMutation({
    mutationFn: api.deactivate,
    onSuccess: () => {
      setConfirmId('');
      void agents.refetch();
    },
  });
  const createAgent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setCreateError('');
    setCreating(true);
    try {
      await api.createAgent(String(fields.get('name')), String(fields.get('email')), String(fields.get('password')));
      form.reset();
      void agents.refetch();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Unable to create the agent');
    } finally {
      setCreating(false);
    }
  };

  return (
    <details className="ti-panel ti-agents">
      <summary>Manage agents</summary>
      <form onSubmit={createAgent} className="ti-agent-form">
        <label>
          Name
          <input name="name" required maxLength={100} />
        </label>
        <label>
          Email
          <input name="email" required type="email" maxLength={190} />
        </label>
        <label>
          Password
          <input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />
        </label>
        <button className="ti-primary" disabled={creating}>
          Add agent
        </button>
      </form>
      <p>Share the agent sign-in link and their login details with the agent.</p>
      {(createError || deactivate.error?.message || agents.error?.message) && (
        <p role="alert">{createError || deactivate.error?.message || agents.error?.message}</p>
      )}
      <ul className="ti-agent-list">
        {agents.data?.map(agent => (
          <li key={agent.id}>
            <span>
              <strong>{agent.name}</strong>
              <small>{agent.email}</small>
            </span>
            {!agent.active ? (
              <span>Disabled</span>
            ) : confirmId === agent.id ? (
              <span className="ti-actions">
                <button disabled={deactivate.isPending} onClick={() => deactivate.mutate(agent.id)}>
                  Disable access
                </button>
                <button onClick={() => setConfirmId('')}>Cancel</button>
              </span>
            ) : (
              <button onClick={() => setConfirmId(agent.id)}>Disable</button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Inbox({ login, onSignOut }: { login?: InboxLogin; onSignOut?: () => void }) {
  const mode = login ? 'agent' : 'admin';
  const admin = mode === 'admin';
  const api = teamInboxApi(mode, login?.token);
  const [sessionChoice, setSessionChoice] = useState('');
  const [sessionOffset, setSessionOffset] = useState(0);
  const [chatOffset, setChatOffset] = useState(0);
  const [selection, setSelection] = useState<{ sessionId: string; chatId: string }>();
  const [draft, setDraft] = useState('');
  const sessions = useQuery({
    queryKey: ['team-inbox', mode, 'sessions', sessionOffset],
    queryFn: () => api.sessions(sessionOffset),
    refetchInterval: refreshInterval,
    retry: false,
  });
  const session = sessions.data?.items.find(item => item.id === sessionChoice) ?? sessions.data?.items[0];
  const sessionId = session?.id ?? '';
  const chatId = selection?.sessionId === sessionId ? selection?.chatId : undefined;
  const chats = useQuery({
    queryKey: ['team-inbox', mode, 'chats', sessionId, chatOffset],
    queryFn: () => api.chats(sessionId, chatOffset),
    enabled: Boolean(sessionId && session?.status === 'ready' && !sessions.isError),
    refetchInterval: refreshInterval,
    retry: false,
  });
  const active =
    chats.isError || sessions.isError || session?.status !== 'ready'
      ? undefined
      : chats.data?.items.find(chat => chat.id === chatId);
  const history = useQuery({
    queryKey: ['team-inbox', mode, 'history', sessionId, active?.id],
    queryFn: () => api.history(sessionId, active!.id),
    enabled: Boolean(active),
    refetchInterval: refreshInterval,
    retry: false,
  });
  const agents = useQuery({ queryKey: ['team-inbox', 'agents'], queryFn: api.agents, enabled: admin });
  const assignment = useMutation({
    mutationFn: (agentId: string | null) => api.assign(sessionId, active!.id, agentId),
    onSuccess: () => chats.refetch(),
  });
  const reply = useMutation({
    mutationFn: (text: string) => api.reply(sessionId, active!.id, text),
    onSuccess: () => {
      setDraft('');
      void history.refetch();
      void chats.refetch();
    },
  });
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: onSignOut,
    onError: error => {
      if (error instanceof InboxError && error.status === 401) onSignOut?.();
    },
  });
  const expired = [sessions.error, chats.error, history.error, reply.error].some(
    error => error instanceof InboxError && error.status === 401,
  );
  useEffect(() => {
    if (!admin && expired) onSignOut?.();
  }, [admin, expired, onSignOut]);

  const clearConversation = (next = '') => {
    setSelection(next ? { sessionId, chatId: next } : undefined);
    setDraft('');
    assignment.reset();
    reply.reset();
  };
  const goToSessions = (offset: number) => {
    setSessionOffset(offset);
    setSessionChoice('');
    setChatOffset(0);
    clearConversation();
  };
  const goToChats = (offset: number) => {
    setChatOffset(offset);
    clearConversation();
  };
  const busy = reply.isPending || assignment.isPending;
  const error = sessions.error || chats.error || history.error || assignment.error || reply.error || logout.error;

  return (
    <section className={`ti ${admin ? '' : 'ti-portal'}`}>
      <header className="ti-title">
        <div>
          <h1>Team Inbox</h1>
          {login && <p>{login.name}</p>}
        </div>
        {admin ? (
          <a href="/agent-inbox" target="_blank" rel="noreferrer">
            Agent sign-in ↗
          </a>
        ) : (
          <button onClick={() => logout.mutate()} disabled={logout.isPending}>
            Sign out
          </button>
        )}
      </header>
      {admin && <AgentManager api={api} />}
      {error && (
        <p className="ti-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="ti-grid">
        <aside className="ti-panel ti-chats">
          <label>
            WhatsApp account
            <select
              value={sessionId}
              disabled={busy || !sessions.data?.items.length}
              onChange={event => {
                setSessionChoice(event.target.value);
                goToChats(0);
              }}
            >
              {!sessionId && <option value="">No accounts available</option>}
              {sessions.data?.items.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <div className="ti-actions">
            {sessionOffset > 0 && (
              <button disabled={busy} onClick={() => goToSessions(Math.max(0, sessionOffset - 50))}>
                Previous accounts
              </button>
            )}
            {sessions.data?.nextOffset != null && (
              <button disabled={busy} onClick={() => goToSessions(sessions.data!.nextOffset!)}>
                More accounts
              </button>
            )}
          </div>
          <h2>{admin ? 'All chats' : 'My chats'}</h2>
          {sessions.isPending && <p>Loading accounts…</p>}
          {!sessionId && sessions.isSuccess && (
            <p>{admin ? 'Connect a WhatsApp account first.' : 'No chats have been assigned to you.'}</p>
          )}
          {session && session.status !== 'ready' && <p>This WhatsApp account is {session.status}.</p>}
          {chats.isLoading && <p>Loading chats…</p>}
          {chats.isSuccess && chats.data.items.length === 0 && <p>No chats on this page.</p>}
          {!chats.isError &&
            !sessions.isError &&
            session?.status === 'ready' &&
            chats.data?.items.map(chat => (
              <button
                className="ti-chat"
                key={chat.id}
                aria-pressed={active?.id === chat.id}
                disabled={busy}
                onClick={() => clearConversation(chat.id)}
              >
                <strong>{chat.name || chat.id}</strong>
                {chat.lastMessage && <small>{chat.lastMessage}</small>}
                {admin && (
                  <small>
                    {chat.agentId
                      ? (agents.data?.find(agent => agent.id === chat.agentId)?.name ?? 'Assigned')
                      : 'Unassigned'}
                  </small>
                )}
              </button>
            ))}
          <div className="ti-actions">
            {chatOffset > 0 && (
              <button disabled={busy} onClick={() => goToChats(Math.max(0, chatOffset - 50))}>
                Previous chats
              </button>
            )}
            {chats.data?.nextOffset != null && (
              <button disabled={busy} onClick={() => goToChats(chats.data!.nextOffset!)}>
                More chats
              </button>
            )}
          </div>
        </aside>
        <div className="ti-panel ti-thread">
          {active ? (
            <>
              <header className="ti-thread-title">
                <h2>{active.name || active.id}</h2>
                {admin && (
                  <label>
                    Assigned agent
                    <select
                      value={active.agentId ?? ''}
                      disabled={busy || !agents.isSuccess}
                      onChange={event => assignment.mutate(event.target.value || null)}
                    >
                      <option value="">Unassigned</option>
                      {agents.data
                        ?.filter(agent => agent.active || agent.id === active.agentId)
                        .map(agent => (
                          <option key={agent.id} value={agent.id} disabled={!agent.active}>
                            {agent.name}
                            {agent.active ? '' : ' (disabled)'}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </header>
              <div className="ti-messages" aria-label="Recent messages">
                {history.isPending && <p>Loading messages…</p>}
                {history.isSuccess && history.data.length === 0 && <p>No recent messages.</p>}
                {!history.isError &&
                  [...(history.data ?? [])]
                    .sort((a, b) => a.timestamp - b.timestamp)
                    .map(message => (
                      <article key={message.id} className={message.fromMe ? 'ti-outgoing' : ''}>
                        {message.body || `[${message.type}]`}
                        <small>{new Date(message.timestamp * 1000).toLocaleString()}</small>
                      </article>
                    ))}
              </div>
              {!history.isError && (
                <form
                  className="ti-reply"
                  onSubmit={event => {
                    event.preventDefault();
                    if (draft.trim()) reply.mutate(draft.trim());
                  }}
                >
                  <textarea
                    aria-label="Reply"
                    placeholder="Write a reply"
                    maxLength={4096}
                    value={draft}
                    onChange={event => setDraft(event.target.value)}
                    disabled={reply.isPending}
                  />
                  <button className="ti-primary" disabled={busy || !draft.trim()}>
                    Send
                  </button>
                </form>
              )}
            </>
          ) : (
            <p>Select a chat to open the conversation.</p>
          )}
        </div>
      </div>
    </section>
  );
}

export function TeamInbox() {
  return <Inbox />;
}

export function AgentInboxPortal() {
  const [login, setLogin] = useState<InboxLogin>();
  const [client] = useState(() => new QueryClient());
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState('');
  const signOut = () => {
    client.clear();
    setLogin(undefined);
  };
  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setLoginError('');
    setSigningIn(true);
    try {
      setLogin(await loginInboxAgent(String(fields.get('email')), String(fields.get('password'))));
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Unable to sign in');
    } finally {
      setSigningIn(false);
    }
  };

  if (login)
    return (
      <QueryClientProvider client={client}>
        <Inbox login={login} onSignOut={signOut} />
      </QueryClientProvider>
    );

  return (
    <main className="ti ti-portal ti-login">
      <form className="ti-panel" onSubmit={signIn}>
        <h1>Team Inbox</h1>
        <label>
          Agent email
          <input name="email" type="email" required maxLength={190} autoComplete="username" />
        </label>
        <label>
          Password
          <input name="password" type="password" required maxLength={128} autoComplete="current-password" />
        </label>
        {loginError && <p role="alert">{loginError}</p>}
        <button className="ti-primary" disabled={signingIn}>
          Sign in
        </button>
        <a href="/">Dashboard sign-in</a>
      </form>
    </main>
  );
}
