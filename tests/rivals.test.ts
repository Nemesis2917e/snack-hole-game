import { describe, expect, it } from 'vitest';
import { MAPS, RIVALS, TOUR_UPGRADES } from '../src/config/balance';
import { generateMap } from '../src/core/mapgen';
import { defaultSave, migrate, serialize } from '../src/core/save';
import { buyTourUp, rivalsMap, rivalsRoundConfig, tourRoundConfig, tourStartLevel, tourUpCost } from '../src/core/tour';
import { World } from '../src/core/world';

describe('tour upgrades', () => {
  it('start with no effect and cost coins, one level at a time', () => {
    const s = defaultSave(0);
    const base = tourRoundConfig('suburb', s);
    expect(base.startLevel).toBe(tourStartLevel('suburb'));
    expect(buyTourUp(s, 'growth')).toBe(false);
    s.tour.coins = tourUpCost(s, 'growth');
    expect(buyTourUp(s, 'growth')).toBe(true);
    expect(s.tour.coins).toBe(0);
    expect(tourRoundConfig('suburb', s).xpMult).toBeGreaterThan(base.xpMult);
  });

  it('never start a map within reach of its goal', () => {
    const s = defaultSave(0);
    s.tour.up.startSize = 8;
    for (const m of MAPS) expect(tourStartLevel(m.id, s)).toBeLessThan(m.goal);
  });

  it('stop at their cap and survive a save round trip', () => {
    const s = defaultSave(0);
    s.tour.coins = 1e9;
    for (const u of TOUR_UPGRADES) while (buyTourUp(s, u.id));
    for (const u of TOUR_UPGRADES) expect(s.tour.up[u.id]).toBe(u.max);
    const back = migrate(JSON.parse(serialize(s)));
    expect(back.tour.up).toEqual(s.tour.up);
    expect(back.tour.coins).toBe(s.tour.coins);
  });
});

describe('rivals', () => {
  it('builds a repeating city with rival holes and no timer', () => {
    const base = generateMap('suburb');
    const city = rivalsMap(base);
    expect(city.size).toBe(base.size * RIVALS.tiles);
    expect(rivalsMap(base)).toBe(city);
    const w = new World(city, rivalsRoundConfig('suburb', defaultSave(0)), { seed: 3 });
    expect(w.holes.filter((h) => h.rival).length).toBe(RIVALS.count);
    expect(w.timeLeft).toBe(Infinity);
  });

  it('wraps the player at the seam and keeps every hole inside the city', () => {
    const base = generateMap('suburb');
    const w = new World(rivalsMap(base), rivalsRoundConfig('suburb', defaultSave(0)), { seed: 4 });
    w.main.x = base.size / 2 - 0.1;
    w.main.z = 0;
    w.input = { x: 1, z: 0 };
    let wrapped = false;
    for (let i = 0; i < 90; i++) {
      w.step(1 / 30);
      if (w.events.some((e) => e.k === 'wrap')) wrapped = true;
      w.events.length = 0;
    }
    expect(wrapped).toBe(true);
    for (const h of w.holes) expect(Math.abs(h.x)).toBeLessThanOrEqual(base.size / 2 + 1);
  });

  it('lets a bigger hole swallow a smaller one, which restarts smaller and shielded', () => {
    const w = new World(rivalsMap(generateMap('suburb')), rivalsRoundConfig('suburb', defaultSave(0)), { seed: 5 });
    const [me, rival] = [w.holes[0], w.holes[1]];
    me.shield = rival.shield = 0;
    me.level = 12;
    me.baseR = me.r = 6;
    rival.level = 2;
    rival.baseR = rival.r = 1.5;
    rival.x = me.x;
    rival.z = me.z;
    w.step(1 / 30);
    expect(me.kills).toBe(1);
    expect(rival.shield).toBeGreaterThan(0);
    expect(w.rivalCoins).toBeGreaterThan(0);
  });

  it('puts eaten props back so the city does not run out', () => {
    const w = new World(rivalsMap(generateMap('suburb')), rivalsRoundConfig('suburb', defaultSave(0)), { seed: 6 });
    const gone = new Set<number>();
    let back = 0;
    for (let i = 0; i < 30 * 200; i++) {
      w.step(1 / 30);
      w.events.length = 0;
      if (i % 30 !== 0) continue;
      for (const o of w.objects) {
        if (o.state === 2) gone.add(o.id);
        else if (o.state === 0 && gone.delete(o.id)) back++;
      }
    }
    expect(back).toBeGreaterThan(0);
  });
});
