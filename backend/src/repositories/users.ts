import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne } from '../db/pool.js';
import type { Me, PublicUser } from '../types.js';

export interface UserRow extends RowDataPacket {
  id: number;
  /** 카카오 가입자는 없다 */
  email: string | null;
  password_hash: string | null;
  kakao_id: string | null;
  nickname: string;
  avatar_color: string;
  level: PublicUser['level'];
  role: PublicUser['role'];
  region: PublicUser['region'];
  shop_id: number | null;
  bio: string | null;
  joined_at: string;
  suspended_until: string | null;
  suspend_reason: string | null;
  withdrawn_at: string | null;
  /** 지금 글쓰기가 막혀 있는지 — DB 시계로 잰다 (서버 시간대에 흔들리지 않게) */
  suspended: number;
}

const SELECT = 'SELECT *, COALESCE(suspended_until > NOW(), 0) AS suspended FROM users';

export const toPublic = (row: UserRow): PublicUser => ({
  id: row.id,
  nickname: row.nickname,
  avatarColor: row.avatar_color,
  level: row.level,
  role: row.role,
  region: row.region,
  shopId: row.shop_id,
  bio: row.bio,
  joinedAt: row.joined_at,
});

/** 본인에게만 내려주는 형태 — 이메일 포함 */
export const toMe = (row: UserRow): Me => ({
  ...toPublic(row),
  email: row.email,
  suspendedUntil: row.suspended ? row.suspended_until : null,
  suspendReason: row.suspended ? row.suspend_reason : null,
});

export async function findByEmail(email: string) {
  return queryOne<UserRow>(`${SELECT} WHERE email = ?`, [email]);
}

export async function findById(id: number) {
  return queryOne<UserRow>(`${SELECT} WHERE id = ?`, [id]);
}

export async function emailTaken(email: string) {
  return Boolean(await queryOne('SELECT 1 FROM users WHERE email = ?', [email]));
}

export async function findByKakaoId(kakaoId: string) {
  return queryOne<UserRow>(`${SELECT} WHERE kakao_id = ?`, [kakaoId]);
}

export async function phoneTaken(phoneHash: string) {
  return Boolean(await queryOne('SELECT 1 FROM users WHERE phone_hash = ?', [phoneHash]));
}

export async function nicknameTaken(nickname: string) {
  return Boolean(await queryOne('SELECT 1 FROM users WHERE nickname = ?', [nickname]));
}

/** 이메일 가입은 email·passwordHash·phoneHash, 카카오 가입은 kakaoId 를 채운다 */
export interface NewUser {
  email?: string | null;
  passwordHash?: string | null;
  kakaoId?: string | null;
  phoneHash?: string | null;
  nickname: string;
  region: string;
  avatarColor: string;
}

export async function createUser(input: NewUser): Promise<number> {
  const result = await execute(
    `INSERT INTO users (email, password_hash, kakao_id, phone_hash, nickname, region, avatar_color)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.email ?? null,
      input.passwordHash ?? null,
      input.kakaoId ?? null,
      input.phoneHash ?? null,
      input.nickname,
      input.region,
      input.avatarColor,
    ],
  );
  return result.insertId;
}

export async function listRecentUsers(limit = 6): Promise<PublicUser[]> {
  const rows = await query<UserRow>(`${SELECT} WHERE withdrawn_at IS NULL ORDER BY joined_at DESC, id DESC LIMIT ?`, [limit]);
  return rows.map(toPublic);
}

export async function countUsers(): Promise<number> {
  const row = await queryOne<RowDataPacket & { total: number }>('SELECT COUNT(*) AS total FROM users WHERE withdrawn_at IS NULL');
  return row?.total ?? 0;
}

/** 최근 N일 안에 가입한 회원 수 */
export async function countRecentUsers(days = 7): Promise<number> {
  const row = await queryOne<RowDataPacket & { total: number }>(
    'SELECT COUNT(*) AS total FROM users WHERE withdrawn_at IS NULL AND joined_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)',
    [days],
  );
  return row?.total ?? 0;
}

/**
 * 번호로 회원 찾기 — 입점 신청을 승인할 때 신청자의 계정을 찾는 데 쓴다.
 *
 * ⚠️ **카카오로 가입한 회원은 `phone_hash` 가 NULL 이라 안 걸린다.** 그래서 지금은 로그인한
 *    회원만 신청을 받아 계정을 바로 적어 둔다. 이 함수는 가입 없이 받던 때의 신청에만 쓴다.
 */
export async function findByPhoneHash(phoneHash: string) {
  return queryOne<UserRow>(`${SELECT} WHERE phone_hash = ?`, [phoneHash]);
}

/**
 * 입점 승인 — 역할을 판매자로 올리고 매장을 붙인다 (`lib/seller.ts` 에서만 부른다).
 * 운영진은 그대로 둔다. 판매자로 바꾸면 자기 신청을 승인하는 순간 어드민에서 쫓겨난다.
 */
export async function makeSeller(userId: number, shopId: number): Promise<void> {
  await execute("UPDATE users SET role = IF(role = '운영진', role, '판매자'), shop_id = ? WHERE id = ?", [shopId, userId]);
}
