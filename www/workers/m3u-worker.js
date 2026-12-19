self.onmessage = (ev) => {
  const { text = '' } = ev.data || {};
  const lines = String(text).split(/\r?\n/);
  const categoriesMap = new Map();
  const channels = [];
  let pending = null;
  let seq = 1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const attrsPart = commaIdx >= 0 ? line.slice(8, commaIdx) : line.slice(8);
      const name = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : `Canal ${seq}`;
      const group = matchAttr(attrsPart, 'group-title') || 'Geral';
      const logo = matchAttr(attrsPart, 'tvg-logo') || '';
      const epgId = matchAttr(attrsPart, 'tvg-id') || '';
      const chNo = matchAttr(attrsPart, 'tvg-chno') || String(seq);

      const catId = `cat_${slug(group)}`;
      if (!categoriesMap.has(catId)) {
        categoriesMap.set(catId, { id: catId, name: group, count: 0 });
      }
      categoriesMap.get(catId).count += 1;

      pending = {
        id: `m3u_${seq}`,
        num: parseInt(chNo, 10) || seq,
        name,
        logo,
        epgId,
        categoryId: catId,
        categoryName: group,
        streamType: 'm3u'
      };
      seq += 1;
    } else if (!line.startsWith('#') && pending) {
      pending.url = line;
      channels.push(pending);
      pending = null;
    }

    if (i > 0 && i % 4000 === 0) {
      self.postMessage({ type: 'progress', pct: Math.min(95, Math.round((i / lines.length) * 100)) });
    }
  }

  self.postMessage({ type: 'done', categories: Array.from(categoriesMap.values()), channels });
};

function matchAttr(str, key) {
  const re = new RegExp(`${key}="([^"]*)"`, 'i');
  const m = str.match(re);
  return m ? m[1].trim() : '';
}

function slug(v) {
  return String(v).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'geral';
}
