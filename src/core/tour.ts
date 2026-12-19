import { MAPS, MAP_CLEARED_FRACTION, RIVALS, TOUR, TOUR_UP, TOUR_UPGRADES, type MapDef, type MapId, type TourUpDef, type TourUpId } from '../config/balance';
import { buildRoundConfig, mapDef, mapMaxLevel, type RoundConfig } from './economy';
import type { MapData } from './mapgen/builder';
import { tileMap } from './mapgen/tile';
import type { RoundSummary } from './round';
import { defaultSave, type SaveData } from './save';

/**
 * Casual Tour: the maps in order with the base hole and no timer, cash or shop (TOUR in
 * config/balance.ts). Progress lives in `save.tour` and touches nothing else in the save.
 */

/**
 * Size level (0-based) the hole starts at on a Tour map: the map's entry size plus the Starting Size
 * upgrade, which never takes it within TOUR_UP.goalMargin sizes of the goal.
 */
export function tourStartLevel(mapId: MapId, save?: SaveData): number {
  const base = mapId === MAPS[0].id ? 0 : Math.min(TOUR.entryLevel, mapMaxLevel(mapId));
  const bonus = save ? save.tour.up.startSize : 0;
  if (bonus <= 0) return base;
  const cap = Math.min(mapMaxLevel(mapId), Math.max(base, mapDef(mapId).goal - TOUR_UP.goalMargin));
  return Math.min(cap, base + bonus);
}

export function nextTourMap(mapId: MapId): MapDef | undefined {
  return MAPS[MAPS.findIndex((m) => m.id === mapId) + 1];
}

/**
 * A Tour round: the base hole plus the Tour upgrades in `save` (none when absent), no abilities,
 * helpers or golden props, no timer. Props pay coins (not cash) at TOUR_UP.coinRate.
 */
export function tourRoundConfig(mapId: MapId, save?: SaveData): RoundConfig {
  const up = save ? save.tour.up : defaultSave(0).tour.up;
  return {
    ...buildRoundConfig(defaultSave(0), mapId),
    casual: true,
    roundTime: Infinity,
    startLevel: tourStartLevel(mapId, save),
    mapMul: 1,
    speedMult: 1 + TOUR_UP.speedPerLevel * up.speed,
    xpMult: 1 + TOUR_UP.growthPerLevel * up.growth,
    magnetLevel: TOUR.magnetLevel + TOUR_UP.magnetPerLevel * up.magnet,
    cashMult: TOUR_UP.coinRate * (1 + TOUR_UP.coinPerLevel * up.coins),
    goldChance: 0,
  };
}

/** A Rivals round on the repeating city of `mapId`: the Tour hole and upgrades, AI holes, no timer, no goal. */
export function rivalsRoundConfig(mapId: MapId, save?: SaveData): RoundConfig {
  return { ...tourRoundConfig(mapId, save), casual: false, rivals: RIVALS.count, endless: true };
}

const tiled = new WeakMap<MapData, MapData>();

/** The repeating city Rivals plays on (built once per map, so the renderer keeps its ground). */
export function rivalsMap(map: MapData): MapData {
  let t = tiled.get(map);
  if (!t) tiled.set(map, (t = tileMap(map)));
  return t;
}

// ---------------------------------------------------------------- Tour upgrades

export function tourUpDef(id: TourUpId): TourUpDef {
  return TOUR_UPGRADES.find((u) => u.id === id)!;
}

/** Coins the next level of an upgrade costs (Infinity at the cap). */
export function tourUpCost(save: SaveData, id: TourUpId): number {
  const d = tourUpDef(id);
  const lvl = save.tour.up[id];
  return lvl >= d.max ? Infinity : Math.ceil(d.base * Math.pow(d.growth, lvl));
}

export function buyTourUp(save: SaveData, id: TourUpId): boolean {
  const cost = tourUpCost(save, id);
  if (!(cost <= save.tour.coins)) return false;
  save.tour.coins -= cost;
  save.tour.up[id] += 1;
  return true;
}

/** What the upgrade does now and after the next level, for the card. */
export function tourUpEffectText(save: SaveData, id: TourUpId): string {
  const lvl = save.tour.up[id];
  const d = tourUpDef(id);
  const at = (l: number) => {
    switch (id) {
      case 'startSize':
        return `+${l} size`;
      case 'growth':
        return `+${Math.round(TOUR_UP.growthPerLevel * 100 * l)}% growth`;
      case 'speed':
        return `+${Math.round(TOUR_UP.speedPerLevel * 100 * l)}% speed`;
      case 'magnet':
        return `magnet ${(TOUR.magnetLevel + TOUR_UP.magnetPerLevel * l).toFixed(1)}`;
      case 'coins':
        return `+${Math.round(TOUR_UP.coinPerLevel * 100 * l)}% coins`;
    }
  };
  return lvl >= d.max ? `${at(lvl)} (max)` : `${at(lvl)} → ${at(lvl + 1)}`;
}

/** Coins a Tour or Rivals round paid, whole. */
export function coinsFor(cash: number): number {
  return Math.max(0, Math.floor(cash));
}

/** Why a Tour map is still closed, or null once it is open. */
export function tourLockReason(save: SaveData, id: MapId): string | null {
  if (save.tour.maps[id]) return null;
  const prev = MAPS[MAPS.findIndex((m) => m.id === id) - 1];
  return `Reach size ${prev.goal + 1} on ${prev.name}`;
}

/**
 * Opens the map after `mapId` once `level` reaches its goal, and selects it for the next PLAY;
 * returns it when it was closed until now.
 */
export function openNextTourMap(save: SaveData, mapId: MapId, level: number): MapId | null {
  const next = nextTourMap(mapId);
  if (!next || save.tour.maps[next.id] || level < mapDef(mapId).goal) return null;
  save.tour.maps[next.id] = true;
  save.tour.selectedMap = next.id;
  return next.id;
}

/** Every Tour map's goal is reached: the Tour is complete. */
export function tourComplete(save: SaveData): boolean {
  return MAPS.every((m) => save.tour.bestLevel[m.id] >= m.goal);
}

/** Stars across every Tour map. */
export function tourStarTotal(save: SaveData): number {
  return MAPS.reduce((n, m) => n + tourStars(save, m.id), 0);
}

/** Stars on a Tour map: goal reached, map cleared, cleared within par. */
export function tourStars(save: SaveData, id: MapId): number {
  const t = save.tour;
  const clear = t.bestClear[id];
  return (t.bestLevel[id] >= mapDef(id).goal ? 1 : 0) + (clear > 0 ? 1 : 0) + (clear > 0 && clear <= TOUR.par[id] ? 1 : 0);
}

/** What settling a Tour round changed, for the results screen. */
export interface TourSettlement {
  cleared: boolean;
  starsBefore: number;
  stars: number;
  /** New records (not reported the first time the map is played). */
  bestLevel: boolean;
  bestPercent: boolean;
  bestTime: boolean;
  /** Map opened by this round, if any. */
  opened: MapId | null;
  /** This round completed the Tour, or earned its last missing star. */
  finished: boolean;
  perfect: boolean;
}

/** Books a finished Tour round into `save.tour`: records, clear time and the next map. */
export function settleTour(save: SaveData, r: RoundSummary): TourSettlement {
  const t = save.tour;
  const id = r.mapId;
  const starsBefore = tourStars(save, id);
  t.coins += coinsFor(r.cash);
  const finishedBefore = tourComplete(save);
  const allBefore = tourStarTotal(save);
  const played = t.bestPct[id] > 0;
  const cleared = r.percentEaten >= MAP_CLEARED_FRACTION;
  const bestLevel = played && r.level > t.bestLevel[id];
  const bestPercent = played && r.percentEaten > t.bestPct[id] + 1e-6;
  const bestTime = cleared && t.bestClear[id] > 0 && r.time < t.bestClear[id];
  t.bestLevel[id] = Math.max(t.bestLevel[id], r.level);
  t.bestPct[id] = Math.max(t.bestPct[id], r.percentEaten);
  if (cleared && (t.bestClear[id] === 0 || r.time < t.bestClear[id])) t.bestClear[id] = r.time;
  const opened = openNextTourMap(save, id, r.level);
  const allStars = MAPS.length * 3;
  return {
    cleared,
    starsBefore,
    stars: tourStars(save, id),
    bestLevel,
    bestPercent,
    bestTime,
    opened,
    finished: !finishedBefore && tourComplete(save),
    perfect: allBefore < allStars && tourStarTotal(save) === allStars,
  };
}
