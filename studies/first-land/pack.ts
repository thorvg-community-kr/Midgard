// Build a single offline file from the native game exposures and the traced artwork.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const here = new URL('./', import.meta.url), out = new URL('../../artifacts/art-studies/', here);
let html = await readFile(new URL('index.html', here), 'utf8');
const files = [
  ...['world', 'skull', 'ice', 'rib', 'fire', 'shore', 'hearth'].map(name => [name + '.jpg', 'image/jpeg']),
  ['fire.webm', 'video/webm'], ['hearth.webm', 'video/webm'], ['landforms.svg', 'image/svg+xml'],
  ...['AlegreyaSans-Medium', 'Cinzel-Bold'].map(name => ['../../public/assets/native-fonts/' + name + '.ttf', 'font/ttf']),
];
for (const [file, type] of files) {
  const bytes = await readFile(new URL(file, here));
  html = html.replaceAll('"' + file + '"', '"data:' + type + ';base64,' + bytes.toString('base64') + '"');
}
const licences = await Promise.all(['Cinzel', 'AlegreyaSans'].map(name =>
  readFile(new URL('../../public/licenses/' + name + '-OFL.txt', here), 'utf8')));
html = html.replace('</head>', () => '<script type="text/plain" id="font-licences">' + licences.join('\n') + '</script>\n</head>');
html = html.replace('../founding-shore/index.html', 'founding-shore.html');
await mkdir(out, { recursive: true });
await writeFile(new URL('first-land.html', out), html);
