import type {
  AppState,
  Bar,
  Cue,
  HungItem,
  ScheduledCue,
  StageSettings,
} from '@flycue/shared';

interface Envelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const body = (await res.json()) as Envelope<T>;
  if (!body.ok) throw new Error(body.error ?? `请求失败 ${res.status}`);
  return body.data as T;
}

export const api = {
  state: () => request<AppState>('/state'),

  updateSettings: (patch: Partial<StageSettings>) =>
    request<StageSettings>('/settings', { method: 'PUT', body: JSON.stringify(patch) }),

  updateBar: (id: number, patch: Partial<Bar>) =>
    request<Bar>(`/bars/${id}`, { method: 'PUT', body: JSON.stringify(patch) }),

  addItem: (barId: number, item: Omit<HungItem, 'id'>) =>
    request<Bar>(`/bars/${barId}/items`, { method: 'POST', body: JSON.stringify(item) }),

  removeItem: (barId: number, itemId: string) =>
    request<Bar>(`/bars/${barId}/items/${itemId}`, { method: 'DELETE' }),

  rectify: (barId: number, signoffName: string) =>
    request<Bar>(`/bars/${barId}/rectify`, {
      method: 'POST',
      body: JSON.stringify({ signoffName }),
    }),

  override: (barId: number, confirmerA: string, confirmerB: string) =>
    request<Bar>(`/bars/${barId}/override`, {
      method: 'POST',
      body: JSON.stringify({ confirmerA, confirmerB }),
    }),

  clearSafety: (barId: number) =>
    request<Bar>(`/bars/${barId}/clear-safety`, { method: 'POST' }),

  cues: () => request<Cue[]>('/cues'),

  createCue: (cue: Cue) =>
    request<Cue>('/cues', { method: 'POST', body: JSON.stringify(cue) }),

  updateCue: (id: string, patch: Partial<Cue>) =>
    request<Cue>(`/cues/${id}`, { method: 'PUT', body: JSON.stringify(patch) }),

  deleteCue: (id: string) =>
    request<Cue>(`/cues/${id}`, { method: 'DELETE' }),

  simulate: (cue: Cue) =>
    request<ScheduledCue>('/simulate', { method: 'POST', body: JSON.stringify(cue) }),

  preview: (cueId: string) => request<ScheduledCue>(`/preview/${cueId}`),

  arm: (cueId: string) => request<ScheduledCue>(`/show/arm/${cueId}`, { method: 'POST' }),
  go: () => request<boolean>('/show/go', { method: 'POST' }),
  setAuto: (on: boolean) =>
    request<boolean>('/show/auto', { method: 'POST', body: JSON.stringify({ on }) }),
  pause: () => request<boolean>('/show/pause', { method: 'POST' }),
  resume: () => request<boolean>('/show/resume', { method: 'POST' }),
  estop: () => request<boolean>('/show/estop', { method: 'POST' }),
  resetEStop: () => request<boolean>('/show/reset-estop', { method: 'POST' }),
  resetShow: () => request<boolean>('/show/reset', { method: 'POST' }),
  resetSeed: () => request<AppState>('/reset-seed', { method: 'POST' }),
};
