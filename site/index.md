---
layout: home
title: Documentation
hero:
  name: BoundlessDB
  text: Documentation
  tagline: An event store without streams. A decision reads exactly the events it depends on.
  image: { src: /art-boundless.webp, alt: '' }
  actions:
    - { theme: brand, text: Quick start, link: /quick-start }
    - { theme: alt, text: The kitchen, link: /kitchen }
features:
  - { title: Making decisions, details: 'Read, decide, append. What happens if somebody else was faster, and how to test it in the words of the model.', link: /decisions }
  - { title: Queries, details: 'What a decision looks at: by type and key, with and, with or, and typed.', link: /queries }
  - { title: Keys, details: 'What connects events. It comes from the configuration, so you can change your mind later, for old events too.', link: /keys }
  - { title: Subscriptions and projections, details: 'Screens that are always up to date, and read models that survive a restart.', link: /live }
  - { title: Storages, details: 'SQLite, PostgreSQL, the browser, or one of your own.', link: /storages }
  - { title: From model to code, details: 'Design it with Giraflow, build it here, and let a test keep both the same.', link: /from-model-to-code }
---
