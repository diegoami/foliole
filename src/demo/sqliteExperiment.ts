import { installBrowserWorkspace } from '../store/installBrowserWorkspace';
import { createEmptyReviewSession } from '../store/workspaceReviewReading';
import {
  useWorkspaceStore,
  WORKSPACE_STORAGE_KEY,
  type WorkspacePersistedState
} from '../store/workspaceStore';

import { applyDemoMarkdownImport } from './demoMarkdownImport';

const endpoint = '/workspace';

function statusLabel() {
  const label = document.createElement('output');
  label.style.cssText =
    'position:fixed;right:14px;bottom:10px;background:#224740;color:white;padding:6px 12px;z-index:99999;font:13px system-ui;border-radius:6px';
  label.setAttribute('aria-live', 'polite');
  document.body.append(label);
  return label;
}

// Keep Foliole's synchronous state transitions in memory. Serialize writes to SQLite.
function workspaceStorage(raw: string | null, revision: string, label: HTMLOutputElement): Storage {
  let pending = Promise.resolve();
  let failed = false;
  const values = new Map<string, string>();
  if (raw) values.set(WORKSPACE_STORAGE_KEY, raw);
  async function persist(body: string) {
    if (failed) return;
    const response = await fetch(endpoint, {
      method: 'PUT',
      body,
      headers: { 'Content-Type': 'application/json', 'If-Match': revision }
    });
    if (!response.ok) throw new Error(String(response.status));
    revision = response.headers.get('ETag')!;
    if (values.get(WORKSPACE_STORAGE_KEY) === body) label.value = 'SQLite · saved ' + revision;
  }
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
    setItem(key, body) {
      if (failed) throw new Error('Reload the experiment before editing');
      values.set(key, body);
      if (key !== WORKSPACE_STORAGE_KEY) return;
      label.value = 'SQLite · saving…';
      pending = pending
        .then(() => persist(body))
        .catch(() => {
          failed = true;
          label.value = 'Unsaved · connection or version conflict. Reload before editing.';
          label.style.background = '#912c27';
        });
    }
  };
}

export async function installExperiment(initial: WorkspacePersistedState) {
  const label = statusLabel();
  label.value = 'SQLite · loading…';
  const response = await fetch(endpoint, { cache: 'no-store' });
  if (!response.ok) throw new Error('Workspace unavailable');
  const revision = response.headers.get('ETag')!;
  const raw = await response.text();
  const storage = workspaceStorage(raw, revision, label);
  if (!raw) {
    const source = await fetch('/chapter');
    if (!source.ok) throw new Error('Chapter unavailable');
    const imported = applyDemoMarkdownImport(
      initial,
      await source.json(),
      new Date().toISOString()
    );
    initial = { ...imported.state, reviewSession: createEmptyReviewSession() };
  }
  label.value = 'SQLite · loaded ' + revision;
  installBrowserWorkspace(useWorkspaceStore, storage, initial);
  return { startupRouteNodeId: useWorkspaceStore.getState().activeNodeId };
}
