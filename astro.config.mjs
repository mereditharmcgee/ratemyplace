// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';

import tailwindcss from '@tailwindcss/vite';

import react from '@astrojs/react';

const COMMIT_SHA = /^[0-9a-f]{40}$/i;
const releaseCandidate =
  process.env.CF_PAGES_COMMIT_SHA ?? process.env.GITHUB_SHA ?? '';
const buildReleaseId = COMMIT_SHA.test(releaseCandidate.trim())
  ? releaseCandidate.trim().toLowerCase()
  : 'unknown';

// https://astro.build/config
export default defineConfig({
  output: 'server',
  adapter: cloudflare({
    // The council district pages are plain files (public/districts/, built by
    // dashboard/council-preview). The adapter excludes them by file name
    // (/districts/7/index.html), but visitors ask for /districts/7/ and
    // /districts/7, so those addresses are excluded from the SSR function too.
    // Exact paths, no "/districts/*": Pages refuses a splat that overlaps the
    // adapter's own file entries.
    routes: {
      extend: {
        exclude: [
          '/districts', '/districts/', '/districts/how-to-use',
          ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => [`/districts/${n}`, `/districts/${n}/`]),
        ].map((pattern) => ({ pattern })),
      },
    },
  }),

  redirects: {
    '/scoring': '/methodology',
    '/review': '/review/new',
  },

  vite: {
    define: {
      __RMP_BUILD_RELEASE_ID__: JSON.stringify(buildReleaseId),
    },
    plugins: [tailwindcss()],
    server: {
      watch: {
        // This repo lives in a Google Drive synced folder. Ignore Drive's
        // temp-upload churn so the dev file watcher doesn't reload-loop.
        // Dev-only; no effect on build or runtime.
        ignored: ['**/.tmp.driveupload/**']
      }
    }
  },

  integrations: [react()]
});
