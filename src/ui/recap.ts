import type { Run } from '../sim/run';
import { h } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
function shape(tag: string, attributes: Record<string, string | number>, text?: string) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text) node.textContent = text;
  return node;
}

/** HP after each room. Gates are dashed lines, and a death ends in a red dot at zero. */
export function hpGraph(run: Run): Node {
  const width = 358, height = 84, left = 26, right = 8, top = 8, bottom = 16;
  const most = Math.max(run.loadout.stats.maxHp, ...run.log.map((r) => Math.max(r.hpBefore, r.hpAfter)), 1);
  const x = (room: number) => left + ((width - left - right) * room) / Math.max(1, run.log.length);
  const y = (hp: number) => top + (height - top - bottom) * (1 - Math.max(0, hp) / most);
  const svg = shape('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'HP after each room' });
  for (const hp of [0, most]) {
    svg.append(shape('line', { x1: left, x2: width - right, y1: y(hp), y2: y(hp), stroke: '#35474a' }), shape('text', { x: left - 4, y: y(hp) + 4, 'text-anchor': 'end', class: 'axis' }, String(Math.round(hp))));
  }
  for (let room = run.roomsPerStretch; room < run.log.length; room += run.roomsPerStretch) svg.append(shape('line', { x1: x(room), x2: x(room), y1: top, y2: height - bottom, stroke: '#ffd27a', 'stroke-dasharray': '3 4', opacity: 0.6 }));
  const points = [[x(0), y(run.log[0]?.hpBefore ?? most)], ...run.log.map((r, i) => [x(i + 1), y(r.hpAfter)])];
  svg.append(shape('polyline', { points: points.map((p) => p.join(',')).join(' '), fill: 'none', stroke: '#ff8d85', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
  const [endX, endY] = points[points.length - 1];
  svg.append(shape('circle', { cx: endX, cy: endY, r: 4, fill: run.phase === 'dead' ? '#ff3b30' : '#7ddc6a' }));
  svg.append(shape('text', { x: left, y: height - 3, class: 'axis' }, 'Start'), shape('text', { x: width - right, y: height - 3, 'text-anchor': 'end', class: 'axis' }, `Room ${run.log.length}`));
  return svg;
}

/** The biggest few sources, longest first. */
export function sources(title: string, totals: Record<string, number>, kind: string, most = 5): Node | null {
  const rows = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  const all = rows.reduce((sum, [, n]) => sum + n, 0);
  return h('div', { class: 'sources' }, h('h2', null, title), ...rows.slice(0, most).map(([name, n]) => {
    const fill = h('i', null);
    fill.style.width = `${(100 * n) / rows[0][1]}%`;
    return h('div', { class: `bar ${kind}` }, fill, h('span', null, name), h('b', null, `${Math.round(n)} · ${Math.round((100 * n) / all)}%`));
  }));
}
