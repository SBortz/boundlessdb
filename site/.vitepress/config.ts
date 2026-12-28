import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'BoundlessDB',
  titleTemplate: ':title · BoundlessDB',
  description: 'An event store for TypeScript without streams',
  srcDir: 'pages',
  outDir: '../ui/public/docs',
  base: '/docs/',
  cleanUrls: true,
  sitemap: { hostname: 'https://boundlessdb.dev/docs/' },
  appearance: 'dark',
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/docs/favicon.svg' }],
    ['link', { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: '/docs/inter.woff2' }],
  ],
  markdown: { theme: { dark: 'tokyo-night', light: 'github-light' } },
  themeConfig: {
    logo: '/favicon.svg',
    logoLink: { link: 'https://boundlessdb.dev', target: '_self' },
    search: { provider: 'local' },
    outline: { level: [2, 3], label: 'On this page' },
    nav: [
      { text: 'Docs', link: '/', activeMatch: '.' },
      { text: 'Demo', link: 'https://boundlessdb.dev/demo.html', target: '_self' },
      { text: 'Giraflow', link: 'https://giraflow.dev', target: '_self' },
    ],
    sidebar: [
      { text: 'Begin', items: [{ text: 'Quick start', link: '/quick-start' }, { text: 'The kitchen, an example', link: '/kitchen' }] },
      {
        text: 'Learn',
        items: [
          { text: 'Making decisions', link: '/decisions' },
          { text: 'Queries', link: '/queries' },
          { text: 'Keys', link: '/keys' },
          { text: 'Subscriptions and projections', link: '/live' },
          { text: 'From model to code', link: '/from-model-to-code' },
        ],
      },
      {
        text: 'Run',
        items: [
          { text: 'Stacks', link: '/stacks' },
          { text: 'Storages', link: '/storages' },
          { text: 'A log that lives for years', link: '/long-life' },
          { text: 'Operations', link: '/operations' },
        ],
      },
      { text: 'Look up', items: [{ text: 'API reference', link: '/api' }, { text: 'How queries work inside', link: '/sqlite-queries' }] },
    ],
    socialLinks: [
      { icon: 'github', link: 'https://github.com/SBortz/boundlessdb' },
      { icon: 'npm', link: 'https://www.npmjs.com/package/boundlessdb' },
      { icon: 'youtube', link: 'https://www.youtube.com/@giraflowdev' },
    ],
    editLink: { pattern: ({ frontmatter }) => `https://github.com/SBortz/boundlessdb/edit/main/${frontmatter.source}`, text: 'Improve this page on GitHub' },
    footer: { message: 'Design it with <a href="https://giraflow.dev">Giraflow</a>, build it with <a href="https://boundlessdb.dev">BoundlessDB</a>. An open-source hobby project.', copyright: 'MIT license' },
  },
});
