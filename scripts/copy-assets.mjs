// Copies the non-TypeScript files the extension needs into dist/.
import {cpSync} from 'node:fs';

const root = new URL('..', import.meta.url);
for (const file of ['metadata.json', 'stylesheet.css'])
    cpSync(new URL(file, root), new URL(`dist/${file}`, root));
cpSync(new URL('schemas/', root), new URL('dist/schemas/', root), {recursive: true});
