import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import AdminLayout from '../../components/admin/AdminLayout.astro';
import BaseLayout from '../../components/layout/BaseLayout.astro';

/**
 * Phase 28 (A11Y-02): the parts of the shared layout every page gets. A skip link is the first
 * thing a keyboard user reaches, main is its target and is never a Tab stop, the header nav has
 * a name, the mobile menu button reports whether the menu is open, and the notifications link
 * says how many are unread in words rather than in a badge only.
 */

interface RenderOptions {
  user?: { id: string; isAdmin: boolean } | null;
  unread?: number;
}

/** A D1 stand-in for the one query the header runs: the unread notification count. */
function stubDb(unread: number) {
  return {
    prepare: () => ({
      bind: () => ({
        first: async () => ({ count: unread }),
      }),
    }),
  };
}

async function render({ user = null, unread = 0 }: RenderOptions = {}): Promise<Document> {
  const container = await AstroContainer.create();
  const html = await container.renderToString(BaseLayout, {
    props: { title: 'Example', description: 'd' },
    slots: { default: '<h1>Example page</h1>' },
    request: new Request('https://ratemyplace.org/example'),
    partial: false,
    locals: {
      user,
      session: null,
      runtime: { env: { DB: stubDb(unread) } },
    } as unknown as App.Locals,
  });
  return parse(html);
}

/** Parse a whole page. The head's stylesheet links are dropped first, so happy-dom does not fetch the web fonts. */
function parse(html: string): Document {
  return new DOMParser().parseFromString(html.replace(/<link\b[^>]*>/g, ''), 'text/html') as unknown as Document;
}

describe('skip link and main target', () => {
  it('puts the skip link first in body', async () => {
    const doc = await render();
    const first = doc.body.firstElementChild;
    expect(first?.tagName).toBe('A');
    expect(first?.getAttribute('href')).toBe('#main-content');
    expect(first?.textContent?.trim()).toBe('Skip to main content');
  });

  it('keeps the skip link visually hidden until it has focus', async () => {
    const doc = await render();
    const classes = (doc.body.firstElementChild?.getAttribute('class') ?? '').split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['sr-only', 'focus:not-sr-only']));
  });

  it('gives main the target id and takes it out of the Tab order', async () => {
    const doc = await render();
    const main = doc.querySelector('main');
    expect(main?.id).toBe('main-content');
    expect(main?.getAttribute('tabindex')).toBe('-1');
    expect(doc.querySelectorAll('main')).toHaveLength(1);
  });
});

describe('header navigation', () => {
  it('names the header nav', async () => {
    const doc = await render();
    const nav = doc.querySelector('header nav');
    expect(nav?.getAttribute('aria-label')).toBe('Main');
  });

  it('ties the mobile menu button to the menu and starts it collapsed', async () => {
    const doc = await render();
    const button = doc.getElementById('mobile-menu-button');
    expect(button?.getAttribute('aria-expanded')).toBe('false');
    expect(button?.getAttribute('aria-controls')).toBe('mobile-menu');
    expect(button?.getAttribute('aria-label')).toBe('Toggle menu');
    expect(doc.getElementById('mobile-menu')).not.toBeNull();
    expect(button?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says how many notifications are unread in the link name', async () => {
    const doc = await render({ user: { id: 'u1', isAdmin: false }, unread: 3 });
    const link = doc.querySelector('header .hidden.lg\\:flex a[href="/profile"][aria-label]');
    expect(link?.getAttribute('aria-label')).toBe('Notifications, 3 unread');
    // The label carries the count, so the badge and the bell are hidden from the reader.
    const badge = link?.querySelector('span');
    expect(badge?.textContent?.trim()).toBe('3');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    expect(link?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('links the council district pages from the desktop row and the mobile menu', async () => {
    // T17 (her brief of 2026-12-06, item 4): "Council districts" points at /districts/, the address Pages serves
    // without a redirect. It is in the row wherever the row shows, and always in the mobile menu.
    const doc = await render();
    const desktop = doc.querySelector('header .hidden.lg\\:flex a[href="/districts/"]');
    expect(desktop?.textContent?.trim()).toBe('Council districts');
    expect(desktop?.getAttribute('class')?.split(/\s+/)).not.toContain('hidden');
    const mobile = doc.querySelector('#mobile-menu a[href="/districts/"]');
    expect(mobile?.textContent?.trim()).toBe('Council districts');
    // right after Map in both
    for (const scope of ['header .hidden.lg\\:flex', '#mobile-menu']) {
      const hrefs = Array.from(doc.querySelectorAll(`${scope} a`)).map((a) => a.getAttribute('href'));
      expect(hrefs[hrefs.indexOf('/map') + 1]).toBe('/districts/');
    }
  });

  // T17 fix F1: between 768 and 1023px the row showed but hid the link, and the menu button was hidden, so the
  // link could not be reached. The row now starts at lg and the button covers every width below it. Tailwind's
  // display classes are read here as the built CSS applies them (mobile first, the widest matching breakpoint wins).
  const BREAKPOINTS: [string, number][] = [['', 0], ['sm', 640], ['md', 768], ['lg', 1024], ['xl', 1280]];
  const DISPLAY = ['hidden', 'block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid'];
  function shownAt(el: Element, width: number, ignoreHidden = false): boolean {
    let shown = true;
    const classes = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    for (const [bp, min] of BREAKPOINTS) {
      if (width < min) break;
      for (const c of classes) {
        const i = c.indexOf(':');
        const [pre, val] = i < 0 ? ['', c] : [c.slice(0, i), c.slice(i + 1)];
        if (pre !== bp || !DISPLAY.includes(val)) continue;
        if (val === 'hidden' && bp === '' && ignoreHidden) continue;
        shown = val !== 'hidden';
      }
    }
    return shown;
  }
  /** Shown with every ancestor shown. openMenu: the menu script has removed the menu's own "hidden". */
  function visibleAt(el: Element | null, width: number, openMenu = false): boolean {
    for (let e = el; e && e.tagName !== 'BODY'; e = e.parentElement) {
      if (!shownAt(e, width, openMenu && e.id === 'mobile-menu')) return false;
    }
    return el !== null;
  }
  const WIDTHS = [320, 375, 640, 767, 768, 800, 900, 1000, 1023, 1024, 1100, 1279, 1280, 1440];
  const STATES: [string, RenderOptions][] = [
    ['signed out', {}],
    ['signed in', { user: { id: 'u1', isAdmin: false }, unread: 3 }],
    ['admin', { user: { id: 'u2', isAdmin: true }, unread: 0 }],
  ];

  it('reaches the council district pages at every width, in every sign-in state', async () => {
    for (const [who, options] of STATES) {
      const doc = await render(options);
      const button = doc.getElementById('mobile-menu-button');
      for (const width of WIDTHS) {
        const inRow = visibleAt(doc.querySelector('header .hidden.lg\\:flex a[href="/districts/"]'), width);
        const menuButton = visibleAt(button, width);
        const inMenu = menuButton && visibleAt(doc.querySelector('#mobile-menu a[href="/districts/"]'), width, true);
        expect({ who, width, reachable: inRow || inMenu }).toEqual({ who, width, reachable: true });
        // one way at a time: the row from lg up, the menu button below it
        expect({ who, width, inRow, menuButton }).toEqual({ who, width, inRow: width >= 1024, menuButton: width < 1024 });
        // the menu stays shut until the button opens it
        expect(visibleAt(doc.querySelector('#mobile-menu a[href="/districts/"]'), width)).toBe(false);
      }
    }
  });

  it('reaches the housing records link below lg and from xl up (1024 to 1279px is left as it was)', async () => {
    for (const [who, options] of STATES) {
      const doc = await render(options);
      for (const width of WIDTHS) {
        const inRow = visibleAt(doc.querySelector('header .hidden.lg\\:flex a[href="https://data.ratemyplace.org"]'), width);
        const inMenu = visibleAt(doc.getElementById('mobile-menu-button'), width)
          && visibleAt(doc.querySelector('#mobile-menu a[href="https://data.ratemyplace.org"]'), width, true);
        expect({ who, width, reachable: inRow || inMenu })
          .toEqual({ who, width, reachable: width < 1024 || width >= 1280 });
      }
    }
  });

  it('keeps the plain name when nothing is unread', async () => {
    const doc = await render({ user: { id: 'u1', isAdmin: false }, unread: 0 });
    const link = doc.querySelector('header .hidden.lg\\:flex a[href="/profile"][aria-label]');
    expect(link?.getAttribute('aria-label')).toBe('Notifications');
    expect(link?.querySelector('span')).toBeNull();
  });
});

describe('admin navigation', () => {
  async function renderAdmin(): Promise<Document> {
    const container = await AstroContainer.create();
    const html = await container.renderToString(AdminLayout, {
      props: { title: 'Reviews', currentPage: 'reviews' },
      slots: { default: '<h1>Reviews</h1>' },
      request: new Request('https://ratemyplace.org/admin/reviews'),
      partial: false,
      locals: {
        user: { id: 'admin-1', isAdmin: true },
        session: null,
        runtime: { env: { DB: stubDb(0) } },
      } as unknown as App.Locals,
    });
    return parse(html);
  }

  it('names the admin nav and marks the current page', async () => {
    const doc = await renderAdmin();
    const nav = doc.querySelector('nav[aria-label="Admin"]');
    expect(nav).not.toBeNull();
    const current = Array.from(nav!.querySelectorAll('a[aria-current]'));
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute('aria-current')).toBe('page');
    expect(current[0].getAttribute('href')).toBe('/admin/reviews');
    for (const icon of Array.from(nav!.querySelectorAll('svg'))) expect(icon.getAttribute('aria-hidden')).toBe('true');
  });

  it('switches the focus indicator to white on the dark admin bar', async () => {
    const doc = await renderAdmin();
    const bar = Array.from(doc.querySelectorAll('div')).find((el) =>
      (el.getAttribute('class') ?? '').split(/\s+/).includes('bg-slate-800'),
    );
    expect((bar?.getAttribute('class') ?? '').split(/\s+/)).toContain('[--focus-ring:#fff]');
  });
});
