self.onmessage = (ev) => {
  const { xml = '', offsetHours = 0 } = ev.data || {};
  const text = String(xml);
  const byChannel = new Map();
  const progRe = /<programme\s+([^>]+)>([\s\S]*?)<\/programme>/gi;
  let match;
  let count = 0;

  while ((match = progRe.exec(text)) !== null) {
    const attrs = match[1];
    const inner = match[2];
    const chMatch = attrs.match(/channel="([^"]+)"/i);
    const startMatch = attrs.match(/start="([^"]+)"/i);
    const stopMatch = attrs.match(/stop="([^"]+)"/i);
    if (!chMatch || !startMatch || !stopMatch) continue;

    const titleMatch = inner.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch = inner.match(/<desc[^>]*>([\s\S]*?)<\/desc>/i);

    const start = parseXmltvDate(startMatch[1], offsetHours);
    const stop = parseXmltvDate(stopMatch[1], offsetHours);
    if (!start || !stop) continue;

    const chId = chMatch[1].trim();
    if (!byChannel.has(chId)) byChannel.set(chId, []);
    byChannel.get(chId).push({
      title: decodeXml(titleMatch ? titleMatch[1] : 'Sem titulo'),
      desc: decodeXml(descMatch ? descMatch[1] : ''),
      start,
      stop
    });
    count += 1;
    if (count % 3000 === 0) self.postMessage({ type: 'progress', count });
  }

  const entries = [];
  for (const [channelId, programs] of byChannel.entries()) {
    programs.sort((a, b) => a.start - b.start);
    entries.push({ channelId, programs });
  }
  self.postMessage({ type: 'done', entries });
};

function parseXmltvDate(raw, offsetHours) {
  const m = String(raw).trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-]\d{4})?/);
  if (!m) return 0;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7] ? `${m[7].slice(0, 3)}:${m[7].slice(3)}` : 'Z'}`;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 0;
  return ts + (Number(offsetHours) || 0) * 3600 * 1000;
}

function decodeXml(str) {
  return String(str ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}
