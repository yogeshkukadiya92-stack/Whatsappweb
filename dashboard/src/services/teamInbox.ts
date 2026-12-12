import { API_BASE_URL, refreshSupabaseSession } from './api';
import { getStoredApiKey } from '../utils/authStorage';

export interface InboxAgent {
  id: string;
  name: string;
  email: string;
  active: boolean;
}

export interface InboxSession {
  id: string;
  name: string;
  status: string;
}

export interface InboxChat {
  id: string;
  name: string;
  timestamp: number;
  lastMessage?: string;
  agentId: string | null;
}

interface InboxMessage {
  id: string;
  body: string;
  type: string;
  timestamp: number;
  fromMe: boolean;
}

interface Page<T> {
  items: T[];
  nextOffset: number | null;
}

export interface InboxLogin {
  token: string;
  name: string;
}

export class InboxError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function send<T>(path: string, token?: string, init: RequestInit = {}, admin = false): Promise<T> {
  const url = `${API_BASE_URL}/team-inbox${path}`;
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const apiKey = admin ? getStoredApiKey() : null;
  if (apiKey) headers.set('X-API-Key', apiKey);
  let response = await fetch(url, { ...init, headers, cache: 'no-store' });
  if (admin && response.status === 401) {
    const refreshed = await refreshSupabaseSession();
    if (refreshed) {
      headers.set('X-API-Key', refreshed);
      response = await fetch(url, { ...init, headers, cache: 'no-store' });
    }
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const message = Array.isArray(error?.message) ? error.message.join('. ') : error?.message;
    throw new InboxError(response.status, typeof message === 'string' ? message : 'Team Inbox request failed');
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const loginInboxAgent = (email: string, password: string) =>
  send<InboxLogin>('/login', undefined, { method: 'POST', body: JSON.stringify({ email, password }) });

export function teamInboxApi(mode: 'admin' | 'agent', token?: string) {
  const request = <T>(path: string, init?: RequestInit) => send<T>(`/${mode}${path}`, token, init, mode === 'admin');
  const chatPath = (sessionId: string, chatId: string) =>
    `/sessions/${encodeURIComponent(sessionId)}/chats/${encodeURIComponent(chatId)}`;
  return {
    sessions: (offset: number) => request<Page<InboxSession>>(`/sessions?offset=${offset}`),
    chats: (sessionId: string, offset: number) =>
      request<Page<InboxChat>>(`/sessions/${encodeURIComponent(sessionId)}/chats?offset=${offset}`),
    history: (sessionId: string, chatId: string) => request<InboxMessage[]>(`${chatPath(sessionId, chatId)}/history`),
    reply: (sessionId: string, chatId: string, text: string) =>
      request(`${chatPath(sessionId, chatId)}/reply`, { method: 'POST', body: JSON.stringify({ text }) }),
    assign: (sessionId: string, chatId: string, agentId: string | null) =>
      request<void>(`${chatPath(sessionId, chatId)}/assignment`, { method: 'PUT', body: JSON.stringify({ agentId }) }),
    agents: () => request<InboxAgent[]>('/agents'),
    createAgent: (name: string, email: string, password: string) =>
      request<InboxAgent>('/agents', { method: 'POST', body: JSON.stringify({ name, email, password }) }),
    deactivate: (id: string) => request<void>(`/agents/${encodeURIComponent(id)}/deactivate`, { method: 'PATCH' }),
    logout: () => request<void>('/logout', { method: 'POST' }),
  };
}
