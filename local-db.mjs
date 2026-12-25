// Stands in for Cloudflare D1 when the app runs on a computer. Only the calls this app uses.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

const folder = new URL('./migrations/', import.meta.url);
export function localDb(path = ':memory:') {
  const db = new DatabaseSync(path); db.exec('CREATE TABLE IF NOT EXISTS d1_migrations (name TEXT PRIMARY KEY)');
  for (const f of readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) if (!db.prepare('SELECT 1 FROM d1_migrations WHERE name = ?').get(f)) { db.exec('BEGIN;' + readFileSync(new URL(f, folder), 'utf8') + ';COMMIT'); db.prepare('INSERT INTO d1_migrations VALUES (?)').run(f); }
  // SQLite reports the changes of the last write, so reads must answer 0 themselves
  const run = (sql, args) => { const q = db.prepare(sql), before = db.prepare('SELECT total_changes() AS n').get().n, results = q.all(...args).map(r => ({ ...r })); return { success: true, results, meta: { changes: db.prepare('SELECT total_changes() AS n').get().n - before } }; };
  const statement = (sql, args = []) => {
    if (args.some(a => a === undefined)) throw new Error('D1_TYPE_ERROR: undefined cannot be saved');
    return { go: () => run(sql, args), bind: (...a) => statement(sql, a), first: async column => { const r = run(sql, args).results[0] ?? null; return column && r ? r[column] : r; }, all: async () => run(sql, args), run: async () => run(sql, args) };
  };
  return { prepare: sql => statement(sql), async batch(list) { db.exec('BEGIN'); try { const r = list.map(s => s.go()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }, exec: async sql => { db.exec(sql); }, close: () => db.close() };
}
