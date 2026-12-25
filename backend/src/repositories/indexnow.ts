import type { RowDataPacket } from 'mysql2';
import { execute, query } from '../db/pool.js';

/** 네이버에 이미 알린 주소 → 그때의 수정 시각 */
export async function listNotified(): Promise<Map<string, string>> {
  const rows = await query<RowDataPacket & { path: string; stamp: string }>('SELECT path, stamp FROM indexnow_pages');
  return new Map(rows.map((row) => [row.path, row.stamp]));
}

const CHUNK = 500;

export async function saveNotified(pages: [path: string, stamp: string][]): Promise<void> {
  for (let i = 0; i < pages.length; i += CHUNK) {
    const part = pages.slice(i, i + CHUNK);
    await execute(
      `REPLACE INTO indexnow_pages (path, stamp) VALUES ${part.map(() => '(?, ?)').join(', ')}`,
      part.flat(),
    );
  }
}

export async function removeNotified(paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += CHUNK) {
    const part = paths.slice(i, i + CHUNK);
    await execute(`DELETE FROM indexnow_pages WHERE path IN (${part.map(() => '?').join(', ')})`, part);
  }
}
