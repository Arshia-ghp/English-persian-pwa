import { db } from './db';

export async function exportJSON() {
  return {
    format: 'english-persian-pwa',
    version: 1,
    exportedAt: new Date().toISOString(),
    items: await db.items.toArray(),
    reviews: await db.reviews.toArray(),
    settings: await db.settings.toArray(),
    sync: await db.sync.toArray(),
    tombstones: await db.tombstones.toArray(),
  };
}

export async function restoreJSON(data: any) {
  if (data?.format !== 'english-persian-pwa' || data.version !== 1 || !Array.isArray(data.items)) {
    throw Error('ساختار یا نسخه فایل معتبر نیست');
  }
  const rows = data.items.filter(
    (x: any) =>
      x &&
      typeof x.id === 'string' &&
      typeof x.english === 'string' &&
      typeof x.persian === 'string' &&
      x.id.length < 100
  );
  await db.transaction('rw', [db.items, db.reviews, db.settings, db.sync, db.tombstones], async () => {
    await db.items.bulkPut(rows);
    if (Array.isArray(data.reviews)) {
      await db.reviews.bulkPut(data.reviews.filter((x: any) => x?.id && x?.itemId));
    }
    if (Array.isArray(data.settings)) {
      await db.settings.bulkPut(data.settings);
    }
    if (Array.isArray(data.sync)) {
      await db.sync.bulkPut(data.sync);
    }
    if (Array.isArray(data.tombstones)) {
      await db.tombstones.bulkPut(data.tombstones);
    }
  });
  return rows.length;
}

const esc = (s: string) => `"${String(s || '').replace(/"/g, '""')}"`;

export async function exportCSV() {
  const rows = await db.items.filter((x) => !x.deletedAt).toArray();
  const headerRow = ['English', 'Persian', 'Category', 'Example', 'Example Persian', 'Source', 'Notes'];
  const dataRows = rows.map((x) => [x.english, x.persian, x.category, x.example, x.exampleFa, x.source, x.notes]);
  const text = '\uFEFF' + [headerRow, ...dataRows].map((r) => r.map(esc).join(',')).join('\r\n');
  return new Blob([text], { type: 'text/csv;charset=utf-8' });
}

export function parseCSV(text: string) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const parse = (line: string) => {
    const a: string[] = [];
    let v = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"' && q && line[i + 1] === '"') {
        v += '"';
        i++;
      } else if (c === '"') {
        q = !q;
      } else if (c === ',' && !q) {
        a.push(v);
        v = '';
      } else {
        v += c;
      }
    }
    a.push(v);
    return a;
  };
  const first = parse(lines[0] || '').map((x) => x.toLowerCase());
  const header = first.some((x) => ['english', 'front', 'word', 'persian', 'meaning', 'back'].includes(x));
  const ix = (names: string[], fallback: number) => {
    const i = first.findIndex((x) => names.includes(x));
    return i < 0 ? fallback : i;
  };
  return lines
    .slice(header ? 1 : 0)
    .map((l) => {
      const r = parse(l);
      return {
        english: r[ix(['english', 'front', 'word'], 0)] || '',
        persian: r[ix(['persian', 'meaning', 'back'], 1)] || '',
        example: r[ix(['example'], 3)] || '',
        exampleFa: r[ix(['example persian', 'examplefa'], 4)] || '',
      };
    })
    .filter((x) => x.english && x.persian);
}