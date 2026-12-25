import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne } from '../db/pool.js';
import type { MySellerApplication, SellerApplication, SellerApplicationStatus } from '../types.js';

interface Row extends RowDataPacket {
  id: number;
  shop_name: string;
  manager: string;
  phone: string;
  region: string;
  area: string | null;
  carriers: unknown;
  channel: string | null;
  message: string | null;
  status: SellerApplicationStatus;
  memo: string | null;
  shop_id: number | null;
  user_id: number | null;
  user_nickname: string | null;
  created_at: string;
}

/** JSON 컬럼은 드라이버 설정에 따라 배열로 올 때도, 문자열로 올 때도 있다 */
function toCarriers(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

const toApplication = (row: Row): SellerApplication => ({
  id: row.id,
  shopName: row.shop_name,
  manager: row.manager,
  phone: row.phone,
  region: row.region,
  area: row.area,
  carriers: toCarriers(row.carriers),
  channel: row.channel,
  message: row.message,
  status: row.status,
  memo: row.memo,
  shopId: row.shop_id,
  userId: row.user_id,
  userNickname: row.user_nickname,
  createdAt: row.created_at,
});

/** 신청한 회원의 닉네임까지 — 운영진이 누구 계정인지 보고 승인한다 */
const SELECT = `SELECT a.*, u.nickname AS user_nickname
  FROM seller_applications a LEFT JOIN users u ON u.id = a.user_id`;

/**
 * 신청 폼이 받는 것은 다섯 가지뿐이다 (2026-12-24).
 *
 * ⚠️ `carriers` · `channel` · `message` 칸은 DB 와 타입에 **그대로 남겨 둔다.** 예전에 받은
 *    기록이 들어 있어서 어드민에서 계속 보여야 하기 때문이다. 새로 받지만 않는다 —
 *    물어볼 게 많을수록 신청을 중간에 그만둔다. 나머지는 전화로 묻는 편이 빠르다.
 */
export interface NewApplication {
  userId: number;
  shopName: string;
  manager: string;
  phone: string;
  region: string;
  area?: string;
}

export async function createApplication(input: NewApplication): Promise<number> {
  const result = await execute(
    `INSERT INTO seller_applications (user_id, shop_name, manager, phone, region, area)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [input.userId, input.shopName, input.manager, input.phone, input.region, input.area ?? null],
  );
  return result.insertId;
}

/**
 * 그 회원의 진행 중이거나 승인된 신청. 있으면 새로 받지 않고 이걸 보여준다.
 *
 * '보류' 는 뺀다 — 한 번 보류됐다고 다시 신청할 길까지 막지는 않는다.
 */
export async function findOpenByUser(userId: number): Promise<(MySellerApplication & { id: number }) | null> {
  const row = await queryOne<Row>(
    `SELECT id, shop_name, status, created_at FROM seller_applications
      WHERE user_id = ? AND status <> '보류' ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  return row ? { id: row.id, shopName: row.shop_name, status: row.status, createdAt: row.created_at } : null;
}

export async function listApplications(status?: SellerApplicationStatus): Promise<SellerApplication[]> {
  const rows = status
    ? await query<Row>(`${SELECT} WHERE a.status = ? ORDER BY a.created_at DESC`, [status])
    : await query<Row>(`${SELECT} ORDER BY a.created_at DESC`);
  return rows.map(toApplication);
}

export async function countByStatus(): Promise<{ status: SellerApplicationStatus; count: number }[]> {
  const rows = await query<RowDataPacket & { status: SellerApplicationStatus; n: number }>(
    'SELECT status, COUNT(*) AS n FROM seller_applications GROUP BY status',
  );
  return rows.map((row) => ({ status: row.status, count: Number(row.n) }));
}

export async function getApplication(id: number): Promise<SellerApplication | null> {
  const row = await queryOne<Row>(`${SELECT} WHERE a.id = ?`, [id]);
  return row ? toApplication(row) : null;
}

export async function updateApplication(
  id: number,
  patch: { status?: SellerApplicationStatus; memo?: string | null },
): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch.status !== undefined) {
    sets.push('status = ?');
    params.push(patch.status);
  }
  if (patch.memo !== undefined) {
    sets.push('memo = ?');
    params.push(patch.memo);
  }
  if (sets.length === 0) return;

  params.push(id);
  await execute(`UPDATE seller_applications SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function deleteApplication(id: number): Promise<void> {
  await execute('DELETE FROM seller_applications WHERE id = ?', [id]);
}

/** 승인하면서 만든 매장을 적어 둔다 — 두 번 승인해도 매장이 둘 생기지 않게 하는 표시다 */
export async function setShop(id: number, shopId: number): Promise<void> {
  await execute('UPDATE seller_applications SET shop_id = ? WHERE id = ?', [shopId, id]);
}

/**
 * 승인됐는데 아직 매장이 안 붙은 신청들. **가입 없이 받던 때의 신청(`user_id` 없음)만** 해당한다.
 *
 * 승인할 때 그 번호로 가입한 회원이 없으면 매장을 못 만든다. 그래서 **나중에 그 번호로
 * 가입하는 순간** 자동으로 판매자가 되게 하려고, 가입 끝에서 이 목록을 훑는다
 * (`lib/seller.ts` → `activateByPhoneHash`). 운영진이 승인하러 두 번 들어오지 않아도 된다.
 *
 * ⚠️ **번호로 거르지 않고 목록을 받아 가는 이유**는, 맞춰볼 열쇠가 HMAC 해시라
 *    SQL 로는 비교할 수 없기 때문이다(`lib/phone.ts`). "승인했는데 아직 가입 안 한 사람" 은
 *    원래 몇 명뿐이라 전부 받아도 부담이 없다.
 */
export async function listApprovedUnlinked(): Promise<SellerApplication[]> {
  const rows = await query<Row>(
    `${SELECT}
      WHERE a.status = '승인' AND a.shop_id IS NULL AND a.user_id IS NULL
      ORDER BY a.created_at DESC`,
  );
  return rows.map(toApplication);
}
