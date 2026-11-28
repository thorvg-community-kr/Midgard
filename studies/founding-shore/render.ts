// From the repository root: node --experimental-strip-types studies/founding-shore/render.ts --standalone
// The master SVG holds the traced parts and joint pivots. Each WebGL exposure is shared by the shore and both specimen sizes.
import { chromium } from '@playwright/test';
import type * as WebCanvas from '@thorvg/webcanvas';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { callings, exposures, studies } from './callings.ts';
import { atlasColumns, pose, poseCount, residents, rowsPerResident } from './motion.ts';

const here = new URL('./', import.meta.url);
const dist = import.meta.resolve('@thorvg/webcanvas');
const artwork = await readFile(new URL('shore.svg', here), 'utf8');
const wasm = await readFile(new URL('thorvg.wasm', dist));
const poses = residents.map(who => Array.from({ length: poseCount }, (_, i) => pose(who, i)));
const browser = await chromium.launch({
  headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
});
let placements = '';
try {
  const page = await browser.newPage();
  await page.setContent('<base href="' + new URL('./', dist).href + '">');
  await page.addScriptTag({ path: fileURLToPath(new URL('webcanvas.js', dist)) });
  const result = await page.evaluate(async ({ artwork, poses, names, columns, perResident, wasmURL }) => {
    const api = (window as Window & { ThorVG?: typeof WebCanvas }).ThorVG;
    if (!api) throw new Error('WebCanvas did not load.');
    const tvg = await api.init({ renderer: 'gl', locateFile: () => wasmURL });
    const svg = new DOMParser().parseFromString(artwork, 'image/svg+xml');
    const serial = new XMLSerializer();
    const wrap = (width: number, height: number, body: string) =>
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + width +
      '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' + body + '</svg>';
    function plate(source: string, width: number, height: number): string {
      const element = document.createElement('canvas');
      const canvas = new tvg.Canvas(element, { width, height, enableDevicePixelRatio: false });
      const picture = new tvg.Picture().load(source, { type: 'svg' }).size(width, height);
      canvas.add(picture).render();
      const uri = element.toDataURL('image/webp', .94);
      canvas.remove(picture);
      picture.dispose();
      canvas.destroy();
      return uri;
    }
    const shore = plate(artwork, 1500, 639);
    const slots = [...svg.querySelectorAll('[data-slot]')].map(node => {
      const matrix = (node as SVGGraphicsElement).transform.baseVal.consolidate()!.matrix;
      const label = node.getAttribute('data-slot')!;
      const spec = { label, x: matrix.e, y: matrix.f, w: 100 * matrix.a, h: 100 * matrix.d };
      node.remove();
      return spec;
    });
    const ground = plate(serial.serializeToString(svg), 1500, 639);
    const rows: string[] = [], still: string[] = [];
    for (const [row, name] of names.entries()) {
      const actor = svg.getElementById(name);
      if (!actor) throw new Error('Missing resident ' + name);
      const joints = [...actor.querySelectorAll('[data-joint]')];
      for (const [col, sample] of poses[row].entries()) {
        for (const joint of joints) {
          const state = sample[joint.getAttribute('data-joint')!];
          if (!state) throw new Error('Missing motion for ' + joint.id);
          joint.setAttribute('transform', 'translate(' + state.x + ' ' + state.y + ') rotate(' +
            state.angle + ' ' + joint.getAttribute('data-pivot') + ')');
        }
        // Translate the whole rig into its cell, retaining its internal paint order.
        const paths = actor.innerHTML.replace(/ id="[^"]+"/g, '');
        const tile = (column: number, line: number) => '<g transform="translate(' + (100 * column) + ' ' +
          (100 * line) + ')">' + paths + '</g>';
        rows.push(tile(col % columns, row * perResident + Math.floor(col / columns)));
        if (col === 0) still.push(tile(row, 0));
      }
    }
    const cast = plate(wrap(300, 100, still.join('')), 900, 300);
    // Two rows per resident leave room for fine facial details in the full-size scene.
    const lines = names.length * perResident;
    const atlas = plate(wrap(columns * 100, lines * 100, rows.join('')), columns * 192, lines * 192);
    const air = svg.getElementById('chimney-wisp');
    if (!air) throw new Error('Missing chimney wisp.');
    const smoke = plate(wrap(100, 100, serial.serializeToString(air)), 160, 160);
    const proofParts = ['ivar-face', 'ivar-helmet', 'ivar-beard', 'ivar-shield', 'cottage-walls', 'cottage-roof', 'cottage-chimney'];
    const cutouts = proofParts.map((id, i) => {
      const part = svg.getElementById(id)!;
      const [w, h] = part.getAttribute('data-source-size')!.split(' ').map(Number);
      const size = 84 / Math.max(w, h);
      return '<g transform="translate(' + (100 * i + (100 - w * size) / 2) + ' ' + ((100 - h * size) / 2) +
        ') scale(' + size + ')">' + part.firstElementChild!.innerHTML + '</g>';
    });
    const parts = plate(wrap(700, 100, cutouts.join('')), 980, 140);
    tvg.term();
    return { images: { shore, ground, residents: cast, 'resident-poses': atlas, smoke, parts }, slots };
  }, { artwork, poses, names: residents, columns: atlasColumns, perResident: rowsPerResident, wasmURL: 'data:application/wasm;base64,' + wasm.toString('base64') });

  for (const [name, uri] of Object.entries(result.images)) {
    if (!uri.startsWith('data:image/webp;base64,')) throw new Error('Empty plate ' + name);
    await writeFile(new URL(name + '.webp', here), Buffer.from(uri.split(',')[1], 'base64'));
  }
  placements = result.slots.map(({ label, x, y, w, h }) =>
    '<i aria-hidden="true" class="piece ' + (label === 'smoke' ? 'smoke' : 'sprite ' + label) + '" style="left:' +
    (x / 10) + '%;top:' + (100 * y / 426).toFixed(4) + '%;width:' + (w / 10).toFixed(4) + '%;height:' +
    (100 * h / 426).toFixed(4) + '%"></i>',
  ).join('\n              ');
} finally {
  await browser.close();
}

const player = await build({ entryPoints: [fileURLToPath(new URL('viewer.ts', here))], bundle: true,
  write: false, target: 'es2022', format: 'iife', minify: true });
const index = new URL('index.html', here);
let html = await readFile(index, 'utf8');
html = html.replace(/<ul class="cast"[^>]*>/, '<ul class="cast" style="--atlas-width:' + exposures * 100 + '%;--atlas-height:' + studies.length * 100 + '%">');
const inks: Record<string, number[]> = JSON.parse(await readFile(
  new URL('../../packages/content/assets/saga-palette.json', here), 'utf8'));
const hex = (name: string) => '#' + Buffer.from(inks[name]).toString('hex').toUpperCase();
const chips = [
  ['First breath', 'breath', 'firstDawn'], ['Ridge &amp; bay', 'shoreRidge', 'bay'], ['Sand &amp; tide', 'sand', 'blood'],
  ['Deep sea', 'blood', 'deepBlood'], ['Meadow &amp; fir', 'meadow', 'pine'], ['Iron', 'rime', 'frost'], ['Wool dyes', 'madder', 'lapis'],
].map(([label, lit, shade]) => '            <div style="--lit:' + hex(lit) + '; --shade:' + hex(shade) +
  '"><dt>' + label + '</dt><dd>' + hex(lit) + ' / ' + hex(shade) + '</dd></div>');
html = html.replace(/(<dl class="palette"[^>]*>)[\s\S]*?<\/dl>/, '$1\n' + chips.join('\n') + '\n          </dl>');
const cards = callings.map((entry, i) => {
  const choices = studies.filter(item => item.role === entry.role);
  const selectId = entry.role === 'Settler' ? 'settler-work' : 'warrior-cut';
  const activity = choices.length > 1 ? '<select class="work-choice" id="' + selectId + '" aria-label="' + entry.role + ' activity">' +
    choices.map(item => '<option value="' + studies.indexOf(item) + '">' + item.label + '</option>').join('') + '</select>' :
    '<p class="calling">' + entry.label + '</p>';
  return '<li id="' + entry.role.toLowerCase() + '" style="--stock:' + entry.stock + ';--action-row:' + (100 * i / (studies.length - 1)) +
    '%;--portrait-column:' + (100 * i / (callings.length - 1)) + '%"><span class="outfit large" aria-hidden="true"></span>' +
    '<div class="specimen"><h3>' + entry.role + '</h3>' + activity +
    '<div class="scale"><span class="outfit" aria-hidden="true"></span>Village scale</div></div></li>';
});
html = html.replace(/<!-- callings -->[\s\S]*?<!-- end callings -->/,
  () => '<!-- callings -->\n          ' + cards.join('\n          ') + '\n          <!-- end callings -->');
html = html.replace(/<!-- placements -->[\s\S]*?<!-- end placements -->/,
  () => '<!-- placements -->\n              ' + placements + '\n              <!-- end placements -->');
html = html.replace(/<script id="motion-player">[\s\S]*?<\/script>/,
  () => '<script id="motion-player">' + player.outputFiles[0].text.trim() + '</script>');
await writeFile(index, html);
if (process.argv.includes('--standalone')) {
  html = html.replace('../first-land/index.html', 'first-land.html');
  const files = [
    'calling-actions.webp', 'calling-portraits.webp', 'calling-wardrobe.svg', 'opening-shore.webp', 'sword-contact.webp', 'sword-cuts.webm',
    'ground.webp', 'smoke.webp', 'resident-poses.webp', 'parts.webp', 'shore.svg', 'village-in-game.webp', 'village-in-game.webm',
    'work-and-combat.webm', 'work-and-combat.webp',
    '../../public/docs/devlog/trees-and-mountains/trees-after-felling.webp',
    '../../public/assets/native-fonts/AlegreyaSans-Medium.ttf', '../../public/assets/native-fonts/Cinzel-Bold.ttf',
  ];
  for (const file of files) {
    const bytes = await readFile(new URL(file, here));
    const mime = file.endsWith('.ttf') ? 'font/ttf' : file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.webm') ? 'video/webm' : 'image/webp';
    const uri = 'data:' + mime + ';base64,' + bytes.toString('base64');
    html = html.replaceAll('src="' + file + '"', 'src="' + uri + '"')
      .replaceAll('poster="' + file + '"', 'poster="' + uri + '"')
      .replaceAll('href="' + file + '"', 'href="' + uri + '"')
      .replaceAll('url("' + file + '")', 'url("' + uri + '")');
  }
  const licences = await Promise.all(['Cinzel', 'AlegreyaSans'].map(name =>
    readFile(new URL('../../public/licenses/' + name + '-OFL.txt', here), 'utf8')));
  html = html.replace('</head>', () => '<script type="text/plain" id="font-licences">' + licences.join('\n') + '</script>\n</head>');
  const out = new URL('../../artifacts/art-studies/', here);
  await mkdir(out, { recursive: true });
  await writeFile(new URL('founding-shore.html', out), html);
}
