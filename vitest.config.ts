import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

const EXCLUDE = ['tests/**', 'client/scratch/**', 'node_modules/**', 'dist/**', '.claude/**'];

// Tests that change process.env.TZ while running. A new zone only takes effect
// in a separate process, not in a worker thread, so these run in forks.
const TZ_TESTS = [
  'client/src/lib/dates.test.ts',
  'client/src/lib/calendarExport.test.ts',
  'client/src/components/admin/tournamentMatchesLogic.test.ts',
];

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    exclude: EXCLUDE,
    // Everything else shares one jsdom per worker (vmThreads keeps each file
    // isolated): ~9 s instead of ~48 s, which went to creating 200 jsdoms.
    projects: [
      { extends: true, test: { name: 'unit', pool: 'vmThreads', exclude: [...EXCLUDE, ...TZ_TESTS] } },
      { extends: true, test: { name: 'time-zones', pool: 'forks', include: TZ_TESTS } },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'dist/',
        'test/',
        '**/*.d.ts',
        '**/*.config.*',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './client/src'),
    },
  },
});
