import { readFile, writeFile } from 'node:fs/promises';
const read = (name) => readFile(new URL(name, import.meta.url), 'utf8');
const [page, css, rawEngine, rawApp] = await Promise.all(['index.html','styles.css','engine.mjs','app.mjs'].map(read));
const engine = rawEngine.replace(/^export\s+(?=(?:const|function)\s)/gm, '');
const app = rawApp.replace(/^import\s+\{[^}]+\}\s+from\s+['"]\.\/engine\.mjs['"];\r?\n/, '');
if (app === rawApp || !page.includes('<script type="module" src="./app.mjs"></script>') || !page.includes('<link rel="stylesheet" href="./styles.css">')) throw Error('Entrypoint changed; update the portable packaging rule.');
if (/<\/script/i.test(engine + app) || /<\/style/i.test(css)) throw Error('Inline markup terminator in input.');
const bundled = page
 .replace('<link rel="stylesheet" href="./styles.css">', () => '<style>\n' + css + '\n</style>')
 .replace('<script type="module" src="./app.mjs"></script>', () => '<script type="module">\n' + engine + '\n' + app + '\n</script>')
 .replace('class="brand" href="./"', 'class="brand" href="#page-title"');
await writeFile(new URL('Offcut-Relay.html', import.meta.url), bundled);
