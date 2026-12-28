/** Makes the pages of the site from docs/, which stays as it is, so that it can be read on GitHub too */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const REPO = 'https://github.com/SBortz/boundlessdb/blob/main/';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf-8');
const pages = new URL('pages/', import.meta.url);
rmSync(pages, { recursive: true, force: true });
mkdirSync(pages);
cpSync(new URL('public/', import.meta.url), new URL('public/', pages), { recursive: true });

/** What looks like a link in code is none: `commands[name](data)` */
const outsideCode = (text, change) =>
  text.split(/(^```[\s\S]*?^```|`[^`\n]+`)/m).map((part, i) => (i % 2 ? part : change(part))).join('');

/** @param from The folder of the page in the repository */
function write(name, text, source, from = 'docs/') {
  const linked = outsideCode(text, part => part.replace(/\]\((?!https?:|#)([^)\s]+)\)/g, (_, link) => {
    const [path, anchor = ''] = new URL(link, `file:///${from}`).pathname.slice(1).concat(link.includes('#') ? `#${link.split('#')[1]}` : '').split('#');
    const hash = anchor && `#${anchor}`;
    if (path === 'docs/README.md') return '](/)';
    if (path === 'examples/kitchen/README.md') return `](/kitchen${hash})`;
    return /^docs\/[^/]+\.md$/.test(path) ? `](/${path.slice(5, -3)}${hash})` : `](${REPO}${path}${hash})`;
  }));
  writeFileSync(new URL(name, pages), `---\nsource: ${source}\n---\n\n${linked}`);
}

for (const file of readdirSync(new URL('../docs/', import.meta.url))) {
  if (file.endsWith('.md') && file !== 'README.md') write(file, read(`docs/${file}`), `docs/${file}`);
}
write('kitchen.md', read('examples/kitchen/README.md'), 'examples/kitchen/README.md', 'examples/kitchen/');
const start = read('README.md').match(/## Quick Start\n([\s\S]*?)(?=\n## )/)[1];
write('quick-start.md', `# Quick Start\n${start}\n\n## Next\n\n- [Making decisions](docs/decisions.md): what \`execute()\` does, and how to test it\n- [The kitchen](examples/kitchen/README.md): a whole application in small\n`, 'README.md', '');
cpSync(new URL('index.md', import.meta.url), new URL('index.md', pages));
