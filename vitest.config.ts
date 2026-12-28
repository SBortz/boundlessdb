import {defineConfig} from 'vitest/config';

export default defineConfig({
    resolve: {
        // The examples import the package by its name, as you would
        alias: [
            {find: /^boundlessdb$/, replacement: new URL('./src/index.ts', import.meta.url).pathname},
            {find: /^boundlessdb\/testing$/, replacement: new URL('./src/testing.ts', import.meta.url).pathname},
        ],
    },
    test: {
        globals: true,
        include: ['test/**/*.test.ts', 'examples/**/*.test.ts'],
        // Has its own package.json and its own job in the workflow
        exclude: ['**/node_modules/**', 'examples/scalable-kitchen/**'],
    },
});
