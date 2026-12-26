// Stands in for Cloudflare R2 when the app runs on a computer. Only the calls this app uses.
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function localFiles(folder) {
  const path = key => join(folder, key.replace(':', '-')), ready = mkdir(folder, { recursive: true }); // Windows allows no colon in a file name
  return {
    async list() { await ready; const names = (await readdir(folder)).filter(n => !n.endsWith('.part')); return { truncated: false, objects: await Promise.all(names.map(async n => ({ key: n.replace('-', ':'), size: (await stat(join(folder, n))).size }))) }; },
    async get(key) { await ready; try { const body = await readFile(path(key)); return { body, size: body.length }; } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    async put(key, body) { await ready; const part = `${path(key)}.${crypto.randomUUID()}.part`; try { await writeFile(part, body); await rename(part, path(key)); } catch (e) { await rm(part, { force: true }); throw e; } },
    async delete(key) { await ready; await rm(path(key), { force: true }); },
  };
}
