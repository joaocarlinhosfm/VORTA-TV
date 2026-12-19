import { clamp } from '../core/utils.js';

export const MAIN_FORMATIONS = {
  '4-3-3': [[8, 50], [22, 16], [22, 38], [22, 62], [22, 84], [35, 25], [33, 50], [35, 75], [45, 18], [46, 50], [45, 82]],
  '4-4-2': [[8, 50], [22, 16], [22, 38], [22, 62], [22, 84], [35, 16], [35, 38], [35, 62], [35, 84], [45, 36], [45, 64]],
  '4-2-3-1': [[8, 50], [21, 16], [21, 38], [21, 62], [21, 84], [31, 36], [31, 64], [40, 18], [40, 50], [40, 82], [47, 50]],
  '3-4-3': [[8, 50], [21, 24], [21, 50], [21, 76], [34, 15], [34, 38], [34, 62], [34, 85], [45, 20], [46, 50], [45, 80]],
  '3-5-2': [[8, 50], [21, 24], [21, 50], [21, 76], [34, 14], [33, 33], [31, 50], [33, 67], [34, 86], [46, 36], [46, 64]],
  '5-3-2': [[8, 50], [21, 12], [20, 31], [19, 50], [20, 69], [21, 88], [34, 28], [33, 50], [34, 72], [46, 36], [46, 64]],
  '4-1-4-1': [[8, 50], [21, 16], [21, 38], [21, 62], [21, 84], [30, 50], [39, 16], [39, 38], [39, 62], [39, 84], [47, 50]],
  '3-4-2-1': [[8, 50], [21, 24], [21, 50], [21, 76], [32, 16], [32, 38], [32, 62], [32, 84], [41, 34], [41, 66], [47, 50]],
  '4-3-1-2': [[8, 50], [21, 16], [21, 38], [21, 62], [21, 84], [32, 26], [31, 50], [32, 74], [40, 50], [47, 36], [47, 64]],
  '5-4-1': [[8, 50], [21, 12], [20, 31], [19, 50], [20, 69], [21, 88], [34, 18], [34, 40], [34, 60], [34, 82], [46, 50]]
};

export function generateDynamicFormation(formationStr) {
  const nums = String(formationStr || '')
    .split(/[^0-9]+/)
    .map((n) => parseInt(n, 10))
    .filter((n) => n > 0 && n <= 6);

  const totalOutfield = nums.reduce((sum, n) => sum + n, 0);
  if (!nums.length || totalOutfield !== 10) return MAIN_FORMATIONS['4-3-3'];

  const coords = [[8, 50]];
  const lineCount = nums.length;
  nums.forEach((count, lineIdx) => {
    const x = lineCount === 1 ? 34 : Math.round(20 + (lineIdx / (lineCount - 1)) * 26);
    for (let i = 0; i < count; i += 1) {
      const y = count === 1 ? 50 : Math.round(14 + (i / (count - 1)) * 72);
      coords.push([x, y]);
    }
  });
  return coords;
}

export function detectInvertX(rosterPlayers) {
  if (!Array.isArray(rosterPlayers) || !rosterPlayers.length) return false;
  const rightBack = rosterPlayers.find((p) => {
    const abbr = String(p.positionAbbr || '').toUpperCase();
    return abbr === 'RB' || abbr === 'RWB';
  });
  if (rightBack && Number(rightBack.formationPlace) === 2) return false;
  const leftBack = rosterPlayers.find((p) => {
    const abbr = String(p.positionAbbr || '').toUpperCase();
    return abbr === 'LB' || abbr === 'LWB';
  });
  return Boolean(leftBack && Number(leftBack.formationPlace) === 2);
}

export function getPlayerCoords(formation, formationPlace, options = {}) {
  const { mode = 'full', side = 'home', invertX = false } = options;
  const key = String(formation || '4-3-3').trim();
  const template = MAIN_FORMATIONS[key] || generateDynamicFormation(key);
  const idx = clamp((parseInt(formationPlace, 10) || 1) - 1, 0, template.length - 1);

  let [baseX, baseY] = template[idx];
  if (invertX) baseY = 100 - baseY;

  if (mode === 'home' || mode === 'away') {
    return { x: clamp(Math.round(((baseX - 6) / 42) * 82 + 9), 8, 92), y: clamp(baseY, 10, 90) };
  }
  if (side === 'away') {
    return { x: clamp(100 - baseX, 6, 94), y: clamp(100 - baseY, 10, 90) };
  }
  return { x: clamp(baseX, 6, 94), y: clamp(baseY, 10, 90) };
}
