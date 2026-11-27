// Run from the repository root with node --experimental-strip-types studies/founding-shore/render-callings.ts.
import { writeFile } from 'node:fs/promises';
import { startSession } from '../../scripts/readme-media/capture-session.mjs';
import { callings, exposures, studies } from './callings.ts';

const session = await startSession();
try {
  const page = await session.page(900, 375);
  const rendered = await page.evaluate(async ({ rows, roles, exposures }) => {
    const [{ initializeWebCanvas }, { Person, Role, Calling, Race }, { foundingPeople }, { WebCanvasAdapter },
      { PersonParts, personSprite, stridePose, seatHead }, { showEquipment, materialOf }, { equippedItem, itemSpec }, actions,
      { animateFieldWork }, { animatePrayer }, { Mood }, { personPortrait }, { portraitBackdrop }] = await Promise.all([
      import('/apps/web/src/native/startup-canvas.ts'), import('/packages/engine/src/person.ts'),
      import('/packages/engine/src/ymir-born.ts'), import('/packages/native-renderer/src/webcanvas-adapter.ts'),
      import('/packages/native-renderer/src/world-sprites.ts'), import('/packages/native-renderer/src/person-equipment.ts'),
      import('/packages/engine/src/equipment.ts'),
      import('/packages/native-renderer/src/action-motion.ts'), import('/packages/native-renderer/src/work-motion.ts'),
      import('/packages/native-renderer/src/devotion-effects.ts'), import('/packages/engine/src/person-look.ts'),
      import('/packages/native-renderer/src/person-portrait.ts'), import('/packages/native-renderer/src/portrait-background.ts'),
    ]);
    const actual = Object.values(Calling).filter(name => typeof name === 'string');
    if (actual.join(',') !== roles.map(role => role.role).join(',')) throw new Error('Missing calling from the worksheet');
    const tvg = await initializeWebCanvas('gl');
    function sheet(w: number, h: number) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    }
    const tile = 144, atlas = sheet(tile * exposures, tile * rows.length), portraits = sheet(120 * roles.length, 140);
    const walk = atlas.getContext('2d')!, faces = portraits.getContext('2d')!;
    const specimen = sheet(tile, tile), canvas = new tvg.Canvas(specimen, { width: tile, height: tile, enableDevicePixelRatio: false });
    const adapter = new WebCanvasAdapter(tvg);
    const tools = { fell: 'axe', mine: 'pickaxe', build: 'hammer', till: 'hoe', water: 'wateringCan', reap: 'sickle',
      walk: null, sword: 'sword', downstroke: 'sword', bow: 'bow', frost: 'staff', prayer: null, lyre: null } as const;
    try {
      for (const [row, study] of rows.entries()) {
        const calling = Calling[study.role], founder = calling === Calling.Settler ? foundingPeople[1] :
          calling === Calling.Warrior ? foundingPeople[0] : undefined;
        const p = new Person(row + 1, founder?.name ?? study.role, Role.Resident, calling, Race.Human, study.seed, { x: 0, y: 0 });
        if (founder) p.past = founder.past;
        if (calling === Calling.Warrior) {
          p.level = itemSpec('sword')!.minimumLevel;
          p.inventory[0] = { item: 'shield', quantity: 1 }; p.equipment.offhand = 1;
          p.inventory[1] = { item: 'helmet', quantity: 1 }; p.equipment.head = 2;
          p.inventory[2] = { item: 'sword', quantity: 1 }; p.equipment.weapon = 3;
        }
        if (row < roles.length) {
          const portrait = personPortrait(p, Mood.Content, 120, 140, portraitBackdrop());
          const handle = adapter.sync(portrait);
          canvas.add(handle).render();
          faces.drawImage(specimen, 0, 0, 120, 140, row * 120, 0, 120, 140);
          canvas.remove(handle);
        }
        const parts = new PersonParts(), sprite = personSprite(p, parts);
        const tool = tools[study.motion];
        // A level sword and a tipped staff reach almost twice as far forward as the feet.
        const footX = tool === 'sword' || study.motion === 'frost' ? 45 : 62;
        const scale = study.motion === 'frost' ? 2.94 : 3.3;
        sprite.transform([scale, 0, footX, 0, scale, 124, 0, 0, 1]);
        const handle = adapter.sync(sprite);
        canvas.add(handle);
        const weapon = equippedItem(p, 'weapon');
        if (tool === 'sword' && weapon?.visual !== tool) throw new Error('The warrior must equip the sword to demonstrate a cut');
        showEquipment(parts, tool, tool === 'sword' ? materialOf(weapon) : study.motion === 'mine' ? 'stone' : 'wood', tool === 'sword');
        if (study.motion === 'lyre') { parts.lute.opacity(0); parts.luteHeld.opacity(255); }
        for (let i = 0; i < exposures; i++) {
          const u = i / exposures, stride = u * Math.PI * 2;
          stridePose(parts, stride, study.motion === 'walk');
          switch (study.motion) {
            case 'walk': {
              const sway = 0.055 * Math.sin(stride);
              parts.cape.transform([1, sway, -sway * parts.capeTop, 0, 1, 0, 0, 0, 1]);
              break;
            }
            case 'fell': case 'mine': case 'build': actions.animateWork(parts, tool, u, 1, 0.73); break;
            case 'till': case 'water': case 'reap': animateFieldWork(parts, study.motion === 'water', u * 1.25, tool); break;
            case 'sword': actions.animateAction(parts, tool, u, 1, { x: 28, y: -9 }); break;
            case 'downstroke': actions.animateAction(parts, tool, u, 1, { x: 14, y: -1 }); break;
            case 'bow': actions.animateCast(parts, 'aimed', tool, u); break;
            case 'frost': actions.animateCast(parts, 'frost', tool, u); break;
            case 'prayer': animatePrayer(parts, u * 2, 2); break;
            case 'lyre': actions.animateLyre(parts, u * 2); break;
          }
          seatHead(parts);
          adapter.sync(sprite); canvas.update().render();
          walk.drawImage(specimen, i * tile, row * tile);
        }
        canvas.remove(handle);
      }
      return { actions: atlas.toDataURL('image/webp', 0.94), portraits: portraits.toDataURL('image/webp', 0.95) };
    } finally {
      adapter.dispose(); canvas.destroy();
    }
  }, { rows: studies, roles: callings, exposures });
  for (const [name, uri] of Object.entries(rendered)) {
    if (!uri.startsWith('data:image/webp;base64,')) throw new Error('Empty render of ' + name);
    await writeFile(new URL('calling-' + name + '.webp', import.meta.url), Buffer.from(uri.split(',')[1], 'base64'));
  }
  if (session.errors.length) throw new Error(session.errors.join('\n'));
} finally {
  await session.close();
}
