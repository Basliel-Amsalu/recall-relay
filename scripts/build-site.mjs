import {mkdir, copyFile} from 'node:fs/promises';
await mkdir(new URL('../dist/shared/', import.meta.url), {recursive: true});
for (const file of ['index.html', 'app.js', 'storage.js', 'styles.css', 'icon.svg']) await copyFile(new URL(`../site/${file}`, import.meta.url), new URL(`../dist/${file}`, import.meta.url));
await copyFile(new URL('../shared/scheduler.js', import.meta.url), new URL('../dist/shared/scheduler.js', import.meta.url));
console.log('Static practice site built in dist/');
