import { demoIdFromPath, parseRoute, type Route } from './router';

type Address = Pick<Location, 'pathname' | 'search' | 'hash'>;
type NavigationFlags = { cold: boolean; capture: boolean; base?: string };
export type NavigationPlan =
  | { kind: 'render'; route: Route }
  | { kind: 'tidy'; url: string; route: Route }
  | { kind: 'leave'; url: string };

export function demoPath(id: string, base: string): string {
  return `${base}demo/${id}/`;
}

function coldLegacyDemo(address: Address, flags: NavigationFlags, route: Route): route is Extract<Route, { name: 'demo' }> {
  const base = flags.base ?? '/';
  return flags.cold && !flags.capture && route.name === 'demo' && !address.hash.includes('?')
    && (address.pathname === base || address.pathname === `${base}index.html`);
}

export function needsDemoCatalog(address: Address, flags: NavigationFlags): boolean {
  return demoIdFromPath(address.pathname, flags.base) !== undefined
    || (flags.cold && !flags.capture && coldLegacyDemo(address, flags, parseRoute(address.hash)));
}

export function planNavigation(address: Address, flags: NavigationFlags, hasDemo: (id: string) => boolean): NavigationPlan {
  const base = flags.base ?? '/';
  const { pathname, search, hash } = address;
  const hashRoute = parseRoute(hash);
  const pathId = demoIdFromPath(pathname, base);
  if (pathId === undefined) {
    if (!coldLegacyDemo(address, flags, hashRoute)) return { kind: 'render', route: hashRoute };
    return hasDemo(hashRoute.id)
      ? { kind: 'leave', url: demoPath(hashRoute.id, base) + search }
      : { kind: 'tidy', url: base + search, route: { name: 'home' } };
  }

  const home = base + search;
  if (!hasDemo(pathId)) return { kind: 'leave', url: home };
  const path = demoPath(pathId, base);
  const route = { name: 'demo', id: pathId } as const;
  const render = { kind: 'render', route } as const;
  const hasHashQuery = hash.includes('?');
  if (hashRoute.name === 'demo' && hashRoute.id === pathId) {
    return hasHashQuery ? render : { kind: 'tidy', url: path + search, route };
  }
  if (hash === '#/') return { kind: 'leave', url: home };
  if (hashRoute.name === 'demo' && !hasHashQuery && !flags.capture) {
    return { kind: 'leave', url: hasDemo(hashRoute.id) ? demoPath(hashRoute.id, base) + search : home };
  }
  if (hashRoute.name !== 'home' || hash.startsWith('#/')) return { kind: 'leave', url: home + hash };
  return pathname === path ? render : { kind: 'tidy', url: path + search + hash, route };
}

export function reportablePath({ hash, pathname, search }: Address, base = '/'): string {
  const id = demoIdFromPath(pathname, base);
  if (id !== undefined) return demoPath(id, base).slice(0, -1) + search;
  const route = hash.replace(/^#\/?/, '').split('?')[0];
  return `${pathname}${pathname.endsWith('/') ? '' : '/'}${route}${search}`;
}

const DESCRIPTION_LIMIT = 200;

export function shareDescription(entry: { blurb: string; shareDescription?: string }): string {
  if (entry.shareDescription !== undefined) return entry.shareDescription;
  const blurb = entry.blurb.trim();
  if (blurb.length <= DESCRIPTION_LIMIT) return blurb;
  let sentenceEnd = 0;
  for (const match of blurb.slice(0, DESCRIPTION_LIMIT + 1).matchAll(/[.!?](?=\s)/gu)) sentenceEnd = match.index + 1;
  if (sentenceEnd >= 80) return blurb.slice(0, sentenceEnd);
  const words = blurb.slice(0, DESCRIPTION_LIMIT);
  const boundary = words.search(/\s+\S*$/u);
  return words.slice(0, boundary < 0 ? -1 : boundary).trimEnd() + '…';
}
