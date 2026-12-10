/** Minimal hash router: works from file://, static hosting and the sync server alike. */
import { useSyncExternalStore } from 'react';

export interface Route {
  /** 'home' or 'project'. */
  page: 'home' | 'project';
  projectId?: string;
  section: string;
  /** Extra path segments after the section. */
  rest: string[];
}

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'p' && parts[1]) {
    return { page: 'project', projectId: parts[1], section: parts[2] ?? 'overview', rest: parts.slice(3) };
  }
  return { page: 'home', section: '', rest: [] };
}

function subscribe(cb: () => void): () => void {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
  return parseHash(hash);
}

export function projectHref(projectId: string, section = 'overview', ...rest: string[]): string {
  return `#/p/${encodeURIComponent(projectId)}/${[section, ...rest].map(encodeURIComponent).join('/')}`;
}

export function navigate(href: string): void {
  if (window.location.hash !== href) window.location.hash = href;
}
