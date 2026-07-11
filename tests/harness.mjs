import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../pota-planner.html', import.meta.url), 'utf8');
const m = html.match(/\/\/ @LOGIC-START([\s\S]*?)\/\/ @LOGIC-END/);
if (!m) throw new Error('@LOGIC region not found in pota-planner.html');
export const POTA = new Function(`"use strict";${m[1]};return POTA;`)();
