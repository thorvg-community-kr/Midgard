import { describe, expect, it } from 'vitest'
import { Structure } from '../../packages/engine/src/building-catalog'
import { distance, point } from '../../packages/engine/src/geometry'
import * as mining from '../../packages/engine/src/mining'
import { ensureOdin, newOdinTown } from '../../packages/engine/src/odin-player'
import { Activity } from '../../packages/engine/src/person'
import { freehandRoad } from '../../packages/engine/src/road-network'
import { makeSprout } from '../../packages/engine/src/sprouts'

// The user, 2026-12-03: "At some point the workers gather in one place and stop working." Workers stood about their
// homes once all within reach was felled though the rest of the shore stood, and went to mend roads the horde had only
// scuffed, standing there through the battle.
describe('workers keep working', () => {
  const town = () => {
    const t = newOdinTown(5)
    ensureOdin(t)
    const fire = t.placed.find((b) => b.kind === Structure.Campfire)!
    const workers = [0, 1].map((i) =>
      makeSprout(
        t,
        0,
        t.grid.nearestWalkable(point(fire.center.x + 1 + i * 0.6, fire.center.y + 1)),
        'worker'
      )
    )
    return { t, fire, workers }
  }
  it('go to gather beyond their usual reach when nothing near is left', () => {
    const { t, fire, workers } = town()
    const clear = () => {
      for (let y = 0; y < t.world.height(); ++y)
        for (let x = 0; x < t.world.width(); ++x)
          if (distance(point(x + 0.5, y + 0.5), fire.center) <= 14) {
            t.world.at(x, y).trees = 0
            if (mining.deposit(t.world, x, y)) t.world.at(x, y).quarried = true
          }
    }
    for (let s = 0; s < 20; ++s) {
      clear()
      for (let k = 0; k < 10; ++k) t.advance(0.1)
    }
    for (const p of workers) expect([Activity.Felling, Activity.Mining]).toContain(p.task)
  })
  it('leave a laid road the horde has only worn to its mending by nobody', () => {
    const { t, fire, workers } = town()
    const door = fire.door()
    let road = null
    for (let a = 0; a < 16 && !road; ++a) {
      const path = freehandRoad(
        [0, 2, 4, 6].map((s) =>
          point(door.x + Math.cos(a / 2.5) * s, door.y + Math.sin(a / 2.5) * s)
        ),
        0.2
      )
      if (t.canBuildRoad(path).ok && t.buildRoad(path)) road = t.network.roads().at(-1)!
    }
    road!.built = 1
    road!.wear = 0.4
    for (let k = 0; k < 50; ++k) t.advance(0.1)
    for (const p of workers) expect(p.task).not.toBe(Activity.Roadwork)
  })
})
