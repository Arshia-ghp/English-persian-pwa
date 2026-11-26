import { db } from './db';
import type { Item } from './model';

export interface SyncAdapter {
  push(items: Item[], tombstones: any[]): Promise<void>;
  pull(since?: string): Promise<{ items: Item[]; tombstones: any[]; revision: string }>;
}

export class SupabaseAdapter implements SyncAdapter {
  constructor(private client: any) {}

  async push(items: Item[], tombstones: any[]) {
    const {
      data: { user },
    } = await this.client.auth.getUser();
    if (!user) throw Error('ابتدا وارد حساب Supabase شوید');
    const rows = [
      ...items.map((x) => ({ user_id: user.id, id: x.id, payload: x, updated_at: x.updatedAt })),
      ...tombstones.map((x) => ({
        user_id: user.id,
        id: x.id,
        payload: { deletedAt: x.deletedAt },
        updated_at: x.deletedAt,
      })),
    ];
    if (rows.length) {
      const { error } = await this.client.from('sync_records').upsert(rows, { onConflict: 'user_id,id' });
      if (error) throw error;
    }
  }

  async pull(since = '1970-01-01T00:00:00.000Z') {
    const {
      data: { user },
    } = await this.client.auth.getUser();
    if (!user) throw Error('ابتدا وارد حساب Supabase شوید');
    const { data, error } = await this.client
      .from('sync_records')
      .select('id,payload,updated_at')
      .eq('user_id', user.id)
      .gt('updated_at', since)
      .limit(5000);
    if (error) throw error;
    return {
      items: (data || []).filter((x: any) => x.payload?.english).map((x: any) => x.payload),
      tombstones: (data || [])
        .filter((x: any) => x.payload?.deletedAt)
        .map((x: any) => ({
          id: x.id,
          deletedAt: x.payload.deletedAt,
          revision: Date.parse(x.updated_at),
        })),
      revision: new Date().toISOString(),
    };
  }
}

export class SheetsAdapter implements SyncAdapter {
  constructor(private url: string, private pin: string) {}

  private async call(action: string, payload: any = {}) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 10000);
    try {
      const r = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, pin: this.pin, ...payload }),
        signal: c.signal,
      });
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!j.ok) throw Error(j.error || 'خطای Sheets');
      return j;
    } finally {
      clearTimeout(t);
    }
  }

  async push(items: Item[], tombstones: any[]) {
    await this.call('push', { items, tombstones });
  }

  async pull(since = '') {
    const r = await this.call('pull', { since });
    return {
      items: r.items || [],
      tombstones: r.tombstones || [],
      revision: r.revision || new Date().toISOString(),
    };
  }
}

export async function synchronize(adapter: SyncAdapter) {
  const key = 'sync-lock';
  if (localStorage.getItem(key)) throw Error('همگام‌سازی دیگری در حال اجراست');
  localStorage.setItem(key, String(Date.now()));
  try {
    const [items, tombs, meta] = await Promise.all([
      db.items.toArray(),
      db.tombstones.toArray(),
      db.sync.get('revision'),
    ]);
    await adapter.push(
      items.filter((x) => !x.deletedAt),
      tombs
    );
    const pulled = await adapter.pull(meta?.value);
    await db.transaction('rw', db.items, db.tombstones, db.sync, async () => {
      for (const remote of pulled.items) {
        const local = await db.items.get(remote.id);
        if (!local || Date.parse(remote.updatedAt) > Date.parse(local.updatedAt)) {
          await db.items.put(remote);
        }
      }
      for (const t of pulled.tombstones) {
        const local = await db.items.get(t.id);
        if (local && Date.parse(t.deletedAt) >= Date.parse(local.updatedAt)) {
          await db.items.update(t.id, { deletedAt: t.deletedAt, updatedAt: t.deletedAt });
        }
      }
      await db.sync.put({ key: 'revision', value: pulled.revision, updatedAt: new Date().toISOString() });
    });
    return pulled.items.length;
  } finally {
    localStorage.removeItem(key);
  }
}