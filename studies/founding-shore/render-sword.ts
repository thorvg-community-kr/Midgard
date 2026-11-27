// Render the opening frame and the playable warrior on the same shore with the game's WebGL renderer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startSession } from '../../scripts/readme-media/capture-session.mjs';

const here = new URL('./', import.meta.url);
const frames = await mkdtemp(join(tmpdir(), 'midgard-sword-'));
const session = await startSession();
try {
  const page = await session.page(640, 320);
  const stage = await page.evaluateHandle(async () => {
    const [{ initializeWebCanvas }, { WebCanvasAdapter }, { SceneNode }, { breathPanel }, { dawnShore },
      { Calling, Person, Race, Role }, { foundingPeople }, { PersonParts, personSprite, seatHead, stridePose },
      { showEquipment }, { animateAction }] = await Promise.all([
      import('/apps/web/src/native/startup-canvas.ts'), import('/packages/native-renderer/src/webcanvas-adapter.ts'),
      import('/packages/native-renderer/src/paint.ts'), import('/packages/native-renderer/src/saga-breath-panel.ts'),
      import('/packages/native-renderer/src/saga-shore.ts'), import('/packages/engine/src/person.ts'),
      import('/packages/engine/src/ymir-born.ts'), import('/packages/native-renderer/src/world-sprites.ts'),
      import('/packages/native-renderer/src/person-equipment.ts'), import('/packages/native-renderer/src/action-motion.ts'),
    ]);
    const tvg = await initializeWebCanvas('gl');
    function surface(width: number, height: number) {
      const element = document.createElement('canvas');
      element.width = width;
      element.height = height;
      return { element, canvas: new tvg.Canvas(element, { width, height, enableDevicePixelRatio: false }) };
    }

    const film = surface(672, 378), filmAdapter = new WebCanvasAdapter(tvg), opening = breathPanel();
    opening.pose(0, 2, 2);
    opening.scene.transform([0.42, 0, 0, 0, 0.42, 0, 0, 0, 1]);
    film.canvas.add(filmAdapter.sync(opening.scene));
    film.canvas.update().render();
    const frame = film.element.toDataURL('image/webp', 0.96);
    filmAdapter.dispose();
    film.canvas.destroy();

    const { element, canvas } = surface(640, 272);
    const labels = document.createElement('div');
    labels.innerHTML = '<span>Sword cut</span><span>Downward cut</span>';
    document.body.replaceChildren(element, labels);
    const sheet = document.createElement('style');
    sheet.textContent = '@font-face{font-family:Alegreya;src:url(/assets/native-fonts/AlegreyaSans-Medium.ttf)}' +
      'body{margin:0;background:#faf5e9;color:#352f40}canvas{display:block}body>div{background:#faf5e9;height:48px;display:grid;' +
      'grid-template-columns:1fr 1fr;place-items:center;font:21px Alegreya,serif}';
    document.head.append(sheet);
    await document.fonts.ready;
    const root = new SceneNode(), coast = dawnShore(790), adapter = new WebCanvasAdapter(tvg);
    // Keep the shore's aspect ratio and put the warriors on the dry sand below the wet line.
    root.add(coast.scene.transform([0.34, 0, 48, 0, 0.34, -37, 0, 0, 1]));
    const crew = [{ x: 28, y: -9 }, { x: 14, y: -1 }].map((aim, i) => {
      const founder = foundingPeople[0];
      const warrior = new Person(i + 1, founder.name, Role.Resident, Calling.Warrior, Race.Human, 5, { x: 0, y: 0 });
      warrior.past = founder.past;
      warrior.level = 5;
      for (const [slot, item] of ['sword', 'shield', 'helmet'].entries()) warrior.inventory[slot] = { item, quantity: 1 };
      Object.assign(warrior.equipment, { weapon: 1, offhand: 2, head: 3 });
      const parts = new PersonParts(), sprite = personSprite(warrior, parts);
      root.add(sprite.transform([5.3, 0, 124 + 320 * i, 0, 5.3, 224, 0, 0, 1]));
      showEquipment(parts, 'sword', 'iron', true);
      return { aim, parts };
    });
    canvas.add(adapter.sync(root));
    return {
      frame,
      draw(index: number) {
        coast.pose(index / 30, 0.72);
        const alphas = crew.map(({ parts, aim }) => {
          stridePose(parts, 0, false);
          animateAction(parts, 'sword', index / 40, 1, aim);
          seatHead(parts);
          return parts.swordTrail.alpha;
        });
        adapter.sync(root);
        canvas.update().render();
        return alphas;
      },
      close() { adapter.dispose(); canvas.destroy(); },
    };
  });
  const filmFrame = await stage.evaluate(scene => scene.frame);
  await writeFile(new URL('opening-shore.webp', here), Buffer.from(filmFrame.split(',')[1], 'base64'));
  for (let frame = 0; frame < 40; frame++) {
    const alpha = await stage.evaluate((scene, frame) => scene.draw(frame), frame);
    if (frame === 4 || frame === 39) assert.deepEqual(alpha, [0, 0]);
    if (frame === 30) assert(alpha.every(value => value > 100));
    await page.screenshot({ path: join(frames, String(frame).padStart(2, '0') + '.png') });
  }
  await stage.evaluate(scene => scene.close());
  assert.deepEqual(session.errors, []);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(frames, '29.png'), '-lossless', '1',
    fileURLToPath(new URL('sword-contact.webp', here))]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '30', '-i', join(frames, '%02d.png'),
    '-an', '-c:v', 'libvpx', '-crf', '6', '-b:v', '650k', '-threads', '2', '-pix_fmt', 'yuv420p',
    fileURLToPath(new URL('sword-cuts.webm', here))]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '30', '-i', join(frames, '%02d.png'),
    '-loop', '0', '-lossless', '1', '-c:v', 'libwebp_anim', fileURLToPath(new URL('sword-cuts.webp', here))]);
} finally {
  await session.close();
  await rm(frames, { recursive: true, force: true });
}
