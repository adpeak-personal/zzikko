import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne } from '../db/pool.js';
import { listSpecs } from './content.js';
import type { ModelPriceReport, ModelPriceRow, PhoneSpec, SiseSections } from '../types.js';

/** 기종 가격 리포트 저장소. 시세 리포트처럼 `posts` 와 섞지 않는다 */

interface ReportRow extends RowDataPacket {
  id: number;
  spec_id: number;
  slug: string;
  title: string;
  summary: string;
  sections: SiseSections | string;
  prices: ModelPriceRow[] | string;
  published: number;
  published_at: string | null;
  views: number;
  written_at: string;
  created_at: string;
  updated_at: string;
}

/** JSON 칼럼은 드라이버가 파싱해 주기도 하고 문자열로 주기도 한다 */
const json = <T>(value: T | string): T => (typeof value === 'string' ? (JSON.parse(value) as T) : value);

const toReport = (row: ReportRow, spec: PhoneSpec, siseSlugs: Map<string, string>): ModelPriceReport => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  summary: row.summary,
  sections: json(row.sections),
  prices: json(row.prices).map((price) => ({ ...price, siseSlug: siseSlugs.get(price.region) ?? null })),
  published: Boolean(row.published),
  publishedAt: row.published_at,
  views: row.views,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  writtenAt: row.written_at,
  spec,
});

/** 지역 이름 → 발행된 시세 글 주소. 저장해 두면 글을 내렸을 때 죽은 링크가 남아 읽을 때 찾는다 */
async function publishedSiseSlugs(): Promise<Map<string, string>> {
  const rows = await query<RowDataPacket & { region: string; slug: string }>(
    'SELECT s.region, r.slug FROM sise_reports r JOIN sise_sheets s ON s.id = r.sheet_id WHERE r.published = 1',
  );
  return new Map(rows.map((row) => [row.region, row.slug]));
}

async function find(where: string, params: unknown[]): Promise<ModelPriceReport[]> {
  const [rows, specs, slugs] = await Promise.all([
    query<ReportRow>(`SELECT * FROM model_price_reports ${where}`, params),
    listSpecs({ all: true }),
    publishedSiseSlugs(),
  ]);
  const byId = new Map(specs.map((spec) => [spec.id, spec]));
  return rows.flatMap((row) => {
    const spec = byId.get(row.spec_id);
    return spec ? [toReport(row, spec, slugs)] : [];
  });
}

export const listReports = ({ publishedOnly }: { publishedOnly: boolean }) =>
  find(publishedOnly ? 'WHERE published = 1 ORDER BY written_at DESC' : 'ORDER BY written_at DESC', []);

export const getReport = async (id: number) => (await find('WHERE id = ?', [id]))[0] ?? null;

export const getPublishedReport = async (slug: string) =>
  (await find('WHERE slug = ? AND published = 1', [slug]))[0] ?? null;

export const findBySpec = async (specId: number) => (await find('WHERE spec_id = ?', [specId]))[0] ?? null;

export interface ReportBody {
  title: string;
  summary: string;
  sections: SiseSections;
  prices: ModelPriceRow[];
}

export async function createReport(specId: number, slug: string, body: ReportBody): Promise<number> {
  const { insertId } = await execute(
    `INSERT INTO model_price_reports (spec_id, slug, title, summary, sections, prices)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [specId, slug, body.title, body.summary, JSON.stringify(body.sections), JSON.stringify(body.prices)],
  );
  return insertId;
}

/** 새 시세로 글을 갈아끼운다. 주소와 발행 상태는 그대로 둔다 — 내렸다 올리면 그 사이 검색에서 사라진다 */
export async function replaceReport(id: number, body: ReportBody): Promise<void> {
  await execute(
    `UPDATE model_price_reports
        SET title = ?, summary = ?, sections = ?, prices = ?, written_at = NOW()
      WHERE id = ?`,
    [body.title, body.summary, JSON.stringify(body.sections), JSON.stringify(body.prices), id],
  );
}

export interface ReportPatch {
  title?: string;
  summary?: string;
  sections?: SiseSections;
  published?: boolean;
}

export async function updateReport(id: number, patch: ReportPatch): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  const put = (column: string, value: unknown) => {
    sets.push(`${column} = ?`);
    params.push(value);
  };
  if (patch.title !== undefined) put('title', patch.title);
  if (patch.summary !== undefined) put('summary', patch.summary);
  if (patch.sections !== undefined) put('sections', JSON.stringify(patch.sections));
  if (patch.published !== undefined) {
    put('published', patch.published ? 1 : 0);
    // 처음 발행한 시각은 한 번만 찍는다
    if (patch.published) sets.push('published_at = COALESCE(published_at, NOW())');
  }
  if (!sets.length) return;
  await execute(`UPDATE model_price_reports SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export async function deleteReport(id: number): Promise<boolean> {
  const { affectedRows } = await execute('DELETE FROM model_price_reports WHERE id = ?', [id]);
  return affectedRows > 0;
}

export async function increaseViews(id: number): Promise<void> {
  // updated_at 은 사이트맵 lastmod 로 나가므로 조회수 때문에 바뀌면 안 된다
  await execute('UPDATE model_price_reports SET views = views + 1, updated_at = updated_at WHERE id = ?', [id]);
}

export async function listPublishedSlugs(): Promise<{ slug: string; updatedAt: string }[]> {
  const rows = await query<RowDataPacket & { slug: string; updated_at: string }>(
    'SELECT slug, updated_at FROM model_price_reports WHERE published = 1 ORDER BY published_at DESC',
  );
  return rows.map((row) => ({ slug: row.slug, updatedAt: row.updated_at }));
}
