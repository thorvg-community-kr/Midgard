// Twenty days of the raids that never stop against a scripted settlement at three strengths.
// The settlement only stands and fights: its units wait by the seat, whoever falls is gone, and every dawn the
// player has made units again up to the strength. Odin himself is away, so nothing is owed to the player's hand. `node studies/scale-raids/run.mjs balance [days]`
import { isSprout } from '../../packages/engine/src/sprouts';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { RaidKind } from '../../packages/engine/src/raid-progression';
import { settlementMight } from '../../packages/engine/src/town-monsters';
import { Activity } from '../../packages/engine/src/person';
import { add, distance, point, rotated, type Point } from '../../packages/engine/src/geometry';
import { addStandIn, addTower, keepStandIns, ring, settlement, standIn } from './stand-ins';

const days = Number(process.argv[3] ?? 20), dt = 0.1;
interface Day { packs: number; inPacks: number; wave: number; kind: string; lost: number; seat: number; might: number; open: number }

function run(name: string, units: number, towers: number) {
  const { town, camp } = settlement(5, 96, true);
  for (let i = 0; i < towers; ++i) addTower(town, camp, i);
  const posts = new Map<number, Point>();
  const muster = (count: number) => ring(town, camp.center, count, 4, (at) => posts.set(addStandIn(town, at).id, at));
  /** Whoever has chased a raider off comes back to stand by the seat. */
  const comeBack = () => {
    for (const p of town.folk) {
      const post = posts.get(p.id);
      if (!post) continue;
      const gap = distance(p.position, post);
      // Nobody is drawn out along the raiders' trail: past the leash a unit breaks off and comes home.
      if (gap > 9 || (gap > 3 && p.activity === Activity.Idle && !p.ordered)) town.orderMove([p.id], post);
    }
  };
  muster(units);
  const odin = odinOf(town),
    away = [...Array(40).keys()]
      .map((i) => town.grid.nearestWalkable(add(camp.center, rotated(point(34, 0), i * 0.157))))
      .find((at) => town.beasts.every((m) => distance(m.position, at) > 14) &&
        town.map().dungeons().every((site) => distance(site.origin, at) > 14))!;
  const fresh = (): Day => ({ packs: 0, inPacks: 0, wave: 0, kind: '', lost: 0, seat: 1, might: 0, open: 0 });
  let today = fresh();
  const sendPack = town.sendPack.bind(town), summonRaid = town.summonRaid.bind(town);
  town.sendPack = (gate: number) => {
    const count = sendPack(gate);
    if (count) { ++today.packs; today.inPacks += count; }
    return count;
  };
  town.summonRaid = (kind?: RaidKind, warned?: readonly number[]) => {
    const before = town.beasts.length;
    summonRaid(kind, warned);
    today.wave += town.beasts.length - before;
    today.kind = RaidKind[kind ?? RaidKind.Pack];
  };
  const rows: Day[] = [];
  let fell = -1;
  for (let day = 0; day < days && fell < 0; ++day) {
    // Dawn: the player has made units again, and the hurt have mended.
    const standing = town.folk.filter(isSprout);
    for (const p of standing) p.health = standIn.health;
    muster(units - standing.length);
    today = fresh();
    for (let step = 0; town.days === day; ++step) {
      keepStandIns(town);
      if (step % 20 === 0) comeBack();
      // Odin is away with no band: the seat is held by its units, its towers and its own stones.
      if (odin) {
        odin.health = 1;
        odin.position = { ...away };
        odin.path = [];
      }
      town.advance(dt);
      // A tree child that is struck down is gone.
      const before = town.folk.length;
      town.folk = town.folk.filter((p) => !isSprout(p) || (p.health > 0 && p.downedAt < 0));
      today.lost += before - town.folk.length;
      if (camp.health <= 0) { fell = day; break; }
    }
    today.seat = camp.health;
    today.might = settlementMight(town);
    today.open = [...town.open].filter(Boolean).length;
    rows.push(today);
  }
  console.log(`\n${name}: ${units} units, ${towers} towers${fell >= 0 ? ` - the seat fell on day ${fell + 1}` : ' - the seat stood'}`);
  console.log('day | open | packs (creatures) | night wave      | came | lost | seat | might');
  rows.forEach((r, i) =>
    console.log(
      `${String(i + 1).padStart(3)} | ${String(r.open).padStart(4)} | ${String(r.packs).padStart(5)} (${String(r.inPacks).padStart(4)})      | ` +
        `${(r.wave ? `${r.wave} ${r.kind}` : '-').padEnd(15)} | ${String(r.inPacks + r.wave).padStart(4)} | ${String(r.lost).padStart(4)} | ` +
        `${(r.seat <= 0 ? 'fell' : `${Math.round(r.seat * 100)}%`).padStart(4)} | ${r.might.toFixed(0)}`,
    ),
  );
}
run('weak', 12, 0);
run('middling', 40, 2);
run('strong', 100, 4);
