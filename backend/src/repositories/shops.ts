import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne } from '../db/pool.js';
import type { Shop } from '../types.js';

interface ShopRow extends RowDataPacket {
  id: number;
  slug: string;
  name: string;
  region: string;
  area: string;
  owner_id: number | null;
  intro: string;
  kakao_url: string;
  precon_url: string;
  rating: string;
  review_count: number;
  verified: number;
}

const toShop = (row: ShopRow): Shop => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  region: row.region as Shop['region'],
  area: row.area,
  ownerId: row.owner_id,
  intro: row.intro,
  kakaoUrl: row.kakao_url,
  preconUrl: row.precon_url,
  // DECIMAL 은 드라이버가 문자열로 준다
  rating: Number(row.rating),
  reviewCount: row.review_count,
  verified: Boolean(row.verified),
});

export async function listShops(): Promise<Shop[]> {
  const rows = await query<ShopRow>('SELECT * FROM shops ORDER BY verified DESC, review_count DESC');
  return rows.map(toShop);
}

export async function getShopBySlug(slug: string): Promise<Shop | null> {
  const row = await queryOne<ShopRow>('SELECT * FROM shops WHERE slug = ?', [slug]);
  return row ? toShop(row) : null;
}

export async function getShopByOwner(userId: number): Promise<Shop | null> {
  const row = await queryOne<ShopRow>('SELECT * FROM shops WHERE owner_id = ?', [userId]);
  return row ? toShop(row) : null;
}

export async function slugTaken(slug: string) {
  return Boolean(await queryOne('SELECT 1 FROM shops WHERE slug = ?', [slug]));
}

export interface NewShop {
  slug: string;
  name: string;
  region: string;
  area: string;
  ownerId: number | null;
}

/** 입점 신청을 승인할 때 만든다 (`lib/seller.ts`). 평점·후기는 0 으로 시작한다 */
export async function createShop(input: NewShop): Promise<number> {
  const result = await execute(
    `INSERT INTO shops (slug, name, region, area, owner_id, verified)
     VALUES (?, ?, ?, ?, ?, 1)`,
    [input.slug, input.name, input.region, input.area, input.ownerId],
  );
  return result.insertId;
}

/**
 * 매장이 자기 정보를 고친다 — 소개와 글 아래 붙는 링크 두 개.
 *
 * ⚠️ **주소는 반드시 `lib/shopLinks.ts` 를 거친 값을 넣는다.** 여기서 검사하지 않는다 —
 *    저장소는 형식을 모르는 자리이고, 검사를 두 군데 두면 한쪽만 고치게 된다.
 */
export interface ShopPatch {
  intro?: string;
  kakaoUrl?: string;
  preconUrl?: string;
}

export async function updateShop(id: number, patch: ShopPatch): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch.intro !== undefined) (sets.push('intro = ?'), params.push(patch.intro));
  if (patch.kakaoUrl !== undefined) (sets.push('kakao_url = ?'), params.push(patch.kakaoUrl));
  if (patch.preconUrl !== undefined) (sets.push('precon_url = ?'), params.push(patch.preconUrl));
  if (sets.length === 0) return;
  params.push(id);
  await execute(`UPDATE shops SET ${sets.join(', ')} WHERE id = ?`, params);
}
