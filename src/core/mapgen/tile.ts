import { RIVALS } from '../../config/balance';
import type { MapData, MoveGraph, Paint, Spawn } from './builder';

/**
 * The city for Rivals: `n` x `n` copies of one map side by side, centred on the origin. Copy
 * (i, j) is the map shifted by ((i - (n-1)/2) * size, (j - (n-1)/2) * size), with its own road
 * graphs, ponds and paint. World wraps holes by one copy width, so the same city repeats
 * wherever the player goes.
 */
export function tileMap(map: MapData, n = RIVALS.tiles): MapData {
  const size = map.size;
  const paint: Paint[] = [];
  const spawns: Spawn[] = [];
  const graphs: MoveGraph[] = [];
  const blocks: MapData['blocks'] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const ox = (i - (n - 1) / 2) * size;
      const oz = (j - (n - 1) / 2) * size;
      const gBase = graphs.length;
      for (const g of map.graphs) graphs.push({ nodes: g.nodes.map((p) => ({ x: p.x + ox, z: p.z + oz })), adj: g.adj });
      for (const p of map.paint) {
        if (p.k === 'rect') paint.push({ ...p, x: p.x + ox, z: p.z + oz });
        else if (p.k === 'circle') paint.push({ ...p, x: p.x + ox, z: p.z + oz });
        else paint.push({ ...p, x: p.x + ox, z: p.z + oz });
      }
      for (const b of map.blocks) blocks.push({ x: b.x + ox, z: b.z + oz, r: b.r });
      for (const s of map.spawns) {
        const c: Spawn = { ...s, x: s.x + ox, z: s.z + oz };
        const mv = s.move;
        if (mv) {
          if (mv.kind === 'graph') c.move = { ...mv, graph: mv.graph + gBase };
          else c.move = { ...mv, x0: mv.x0 + ox, x1: mv.x1 + ox, z0: mv.z0 + oz, z1: mv.z1 + oz };
        }
        spawns.push(c);
      }
    }
  }
  const total = size * n;
  return {
    ...map,
    size: total,
    half: total / 2,
    paint,
    spawns,
    graphs,
    blocks,
    // Start in the middle of the middle copy; no event data (Rivals runs without random events).
    start: { x: map.start.x, z: map.start.z },
    traffic: undefined,
    herd: undefined,
  };
}
