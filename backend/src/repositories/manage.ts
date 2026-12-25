import { randomBytes } from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import type { AdminComment, AdminPost, AdminUser, AdminUserFilter, Paged } from '../types.js';

/**
 * 어드민의 회원 관리 · 게시글 관리.
 *
 * 공개 화면이 쓰는 `users.ts` · `posts.ts` 와 나눈 이유 — 여기서는 이메일, 지운 글, 탈퇴한 회원까지
 * 내보낸다. 한 함수에 섞어 두면 공개 응답으로 새기 쉽다.
 */

const escapeLike = (raw: string) => raw.replace(/[\\%_]/g, (ch) => '\\' + ch);
const like = (raw: string) => `%${escapeLike(raw)}%`;
const marks = (ids: number[]) => ids.map(() => '?').join(',');

/* ────────────── 회원 ────────────── */

interface UserRow extends RowDataPacket {
  id: number;
  email: string | null;
  kakao: number;
  nickname: string;
  avatar_color: string;
  level: AdminUser['level'];
  role: AdminUser['role'];
  region: AdminUser['region'];
  bio: string | null;
  shop_id: number | null;
  shop_name: string | null;
  suspended: number;
  suspended_until: string | null;
  suspend_reason: string | null;
  admin_memo: string | null;
  withdrawn_at: string | null;
  joined_at: string;
  created_at: string;
  post_count: number;
  comment_count: number;
}

const SELECT_USER = `
  SELECT u.id, u.email, u.kakao_id IS NOT NULL AS kakao, u.nickname, u.avatar_color, u.level, u.role, u.region,
         u.bio, u.shop_id, s.name AS shop_name, COALESCE(u.suspended_until > NOW(), 0) AS suspended,
         u.suspended_until, u.suspend_reason, u.admin_memo, u.withdrawn_at, u.joined_at, u.created_at,
         (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id AND p.deleted_at IS NULL) AS post_count,
         (SELECT COUNT(*) FROM comments c WHERE c.author_id = u.id AND c.deleted_at IS NULL) AS comment_count
    FROM users u LEFT JOIN shops s ON s.id = u.shop_id`;

const toUser = (row: UserRow): AdminUser => ({
  id: row.id,
  nickname: row.nickname,
  avatarColor: row.avatar_color,
  level: row.level,
  role: row.role,
  region: row.region,
  shopId: row.shop_id,
  bio: row.bio,
  joinedAt: row.joined_at,
  email: row.email,
  joinedBy: row.kakao ? '카카오' : row.email ? '이메일' : null,
  createdAt: row.created_at,
  suspendedUntil: row.suspended ? row.suspended_until : null,
  suspendReason: row.suspended ? row.suspend_reason : null,
  memo: row.admin_memo,
  withdrawnAt: row.withdrawn_at,
  shopName: row.shop_name,
  postCount: Number(row.post_count),
  commentCount: Number(row.comment_count),
});

/** 탈퇴한 회원은 '탈퇴' 를 골랐을 때만 나온다 */
const USER_FILTER: Record<AdminUserFilter, string> = {
  all: 'u.withdrawn_at IS NULL',
  회원: "u.withdrawn_at IS NULL AND u.role = '회원'",
  판매자: "u.withdrawn_at IS NULL AND u.role = '판매자'",
  운영진: "u.withdrawn_at IS NULL AND u.role = '운영진'",
  suspended: 'u.withdrawn_at IS NULL AND u.suspended_until > NOW()',
  withdrawn: 'u.withdrawn_at IS NOT NULL',
};

const USER_SORT = { latest: 'u.id DESC', posts: 'post_count DESC, u.id DESC', comments: 'comment_count DESC, u.id DESC' };

export async function listUsers(filter: {
  filter: AdminUserFilter;
  q?: string;
  sort: keyof typeof USER_SORT;
  page: number;
  size: number;
}): Promise<Paged<AdminUser>> {
  const where = [USER_FILTER[filter.filter]];
  const params: unknown[] = [];
  if (filter.q) {
    where.push('(u.nickname LIKE ? OR u.email LIKE ? OR s.name LIKE ?)');
    params.push(like(filter.q), like(filter.q), like(filter.q));
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const [count, rows] = await Promise.all([
    queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM users u LEFT JOIN shops s ON s.id = u.shop_id ${whereSql}`,
      params,
    ),
    query<UserRow>(`${SELECT_USER} ${whereSql} ORDER BY ${USER_SORT[filter.sort]} LIMIT ? OFFSET ?`, [
      ...params,
      filter.size,
      (filter.page - 1) * filter.size,
    ]),
  ]);
  return { items: rows.map(toUser), total: Number(count?.total ?? 0), page: filter.page, size: filter.size };
}

export async function countUsers(): Promise<Record<AdminUserFilter, number>> {
  const names = Object.keys(USER_FILTER) as AdminUserFilter[];
  const row = await queryOne<Record<string, number | null>>(
    `SELECT ${names.map((name, i) => `SUM(${USER_FILTER[name]}) AS c${i}`).join(', ')} FROM users u`,
  );
  return Object.fromEntries(names.map((name, i) => [name, Number(row?.[`c${i}`] ?? 0)])) as Record<AdminUserFilter, number>;
}

export async function getUser(id: number): Promise<AdminUser | null> {
  const row = await queryOne<UserRow>(`${SELECT_USER} WHERE u.id = ?`, [id]);
  return row ? toUser(row) : null;
}

export async function updateUser(
  id: number,
  patch: { nickname?: string; level?: string; role?: string; memo?: string | null },
): Promise<void> {
  const columns = { nickname: patch.nickname, level: patch.level, role: patch.role, admin_memo: patch.memo };
  const entries = Object.entries(columns).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return;
  await execute(`UPDATE users SET ${entries.map(([name]) => `${name} = ?`).join(', ')} WHERE id = ?`, [
    ...entries.map(([, value]) => value),
    id,
  ]);
}

/** days 가 null 이면 무기한 */
export async function suspendUser(id: number, days: number | null, reason: string | null): Promise<void> {
  const until = days === null ? "'9999-12-31 00:00:00'" : 'NOW() + INTERVAL ? DAY';
  await execute(`UPDATE users SET suspended_until = ${until}, suspend_reason = ? WHERE id = ?`, [
    ...(days === null ? [] : [days]),
    reason,
    id,
  ]);
}

export async function unsuspendUser(id: number): Promise<void> {
  await execute('UPDATE users SET suspended_until = NULL, suspend_reason = NULL WHERE id = ?', [id]);
}

/**
 * 탈퇴 — 개인정보를 비우고 줄은 남긴다.
 *
 * ⚠️ `DELETE FROM users` 를 쓰지 않는다. 글·댓글이 CASCADE 로 함께 지워져서, 그 글에 남이 단 댓글까지
 *    사라진다. 약관에도 "이미 올린 게시물은 지워지지 않을 수 있다"고 적어 두었다.
 * 이메일·카카오 번호·휴대폰 확인값을 비우므로 같은 사람이 새로 가입할 수 있다.
 */
export async function withdrawUser(id: number): Promise<void> {
  await withTransaction(async (conn) => {
    await conn.execute(
      `UPDATE users SET email = NULL, password_hash = NULL, kakao_id = NULL, phone_hash = NULL,
              nickname = ?, avatar_color = '#9ca3af', bio = NULL,
              region = DEFAULT(region), level = '새싹', role = '회원', shop_id = NULL,
              suspended_until = NULL, suspend_reason = NULL, admin_memo = NULL, withdrawn_at = NOW()
        WHERE id = ? AND withdrawn_at IS NULL`,
      // 뒤에 붙는 글자는 누가 같은 이름을 먼저 써 두었어도 겹치지 않게 하려는 것이다
      [`탈퇴회원${id}_${randomBytes(2).toString('hex')}`, id],
    );
    // 글 아래 붙는 매장 연락처도 내린다
    await conn.execute(
      "UPDATE shops SET owner_id = NULL, intro = '', kakao_url = '', precon_url = '', verified = 0 WHERE owner_id = ?",
      [id],
    );
    // 신청서에는 담당자 이름과 전화번호 원본이 있다
    await conn.execute('DELETE FROM seller_applications WHERE user_id = ?', [id]);
    await conn.execute('DELETE FROM post_scraps WHERE user_id = ?', [id]);
  });
}

/* ────────────── 게시글 ────────────── */

export type PostState = 'live' | 'notice' | 'deleted';

const POST_STATE: Record<PostState, string> = {
  live: 'p.deleted_at IS NULL',
  notice: 'p.deleted_at IS NULL AND p.is_notice = 1',
  deleted: 'p.deleted_at IS NOT NULL',
};

const POST_SORT = {
  latest: 'p.id DESC',
  views: 'p.views DESC, p.id DESC',
  comments: 'p.comment_count DESC, p.id DESC',
};

interface PostRow extends RowDataPacket {
  id: number;
  board_slug: string;
  board_name: string;
  category: string | null;
  title: string;
  author_id: number;
  nickname: string;
  is_notice: number;
  views: number;
  likes: number;
  comment_count: number;
  created_at: string;
  deleted_at: string | null;
  deleted_by: number | null;
}

const FROM_POST = 'FROM posts p JOIN boards b ON b.id = p.board_id JOIN users u ON u.id = p.author_id';

export async function listPosts(filter: {
  state: PostState;
  board?: string;
  q?: string;
  scope: 'title' | 'all' | 'author';
  authorId?: number;
  sort: keyof typeof POST_SORT;
  page: number;
  size: number;
}): Promise<Paged<AdminPost>> {
  const where = [POST_STATE[filter.state]];
  const params: unknown[] = [];
  if (filter.board) (where.push('b.slug = ?'), params.push(filter.board));
  if (filter.authorId) (where.push('p.author_id = ?'), params.push(filter.authorId));
  if (filter.q) {
    const text = like(filter.q);
    if (filter.scope === 'author') (where.push('u.nickname LIKE ?'), params.push(text));
    else if (filter.scope === 'title') (where.push('p.title LIKE ?'), params.push(text));
    else (where.push('(p.title LIKE ? OR p.content_text LIKE ?)'), params.push(text, text));
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  // 지운 글은 지운 순서로 — 방금 잘못 지운 것을 되살리러 오는 화면이다
  const order = filter.state === 'deleted' && filter.sort === 'latest' ? 'p.deleted_at DESC, p.id DESC' : POST_SORT[filter.sort];

  const [count, rows] = await Promise.all([
    queryOne<{ total: number }>(`SELECT COUNT(*) AS total ${FROM_POST} ${whereSql}`, params),
    query<PostRow>(
      `SELECT p.id, b.slug AS board_slug, b.name AS board_name, p.category, p.title, p.author_id, u.nickname,
              p.is_notice, p.views, p.likes, p.comment_count, p.created_at, p.deleted_at, p.deleted_by
         ${FROM_POST} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...params, filter.size, (filter.page - 1) * filter.size],
    ),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      boardSlug: row.board_slug,
      boardName: row.board_name,
      category: row.category,
      title: row.title,
      authorId: row.author_id,
      authorNickname: row.nickname,
      isNotice: Boolean(row.is_notice),
      views: row.views,
      likes: row.likes,
      commentCount: row.comment_count,
      createdAt: row.created_at,
      deletedAt: row.deleted_at,
      deletedBy: row.deleted_by === null ? null : row.deleted_by === row.author_id ? '본인' : '운영진',
    })),
    total: Number(count?.total ?? 0),
    page: filter.page,
    size: filter.size,
  };
}

/**
 * 다른 게시판으로 옮긴다. 옮긴 곳에 없는 카테고리는 비운다 — 남겨 두면 그 게시판에서 걸러 볼 수 없다.
 * `updated_at` 은 그대로 둔다. 글쓴이가 고친 게 아니다.
 */
export async function movePosts(ids: number[], boardId: number, categories: string[]): Promise<number> {
  const keep = categories.length > 0 ? `IF(category IN (${categories.map(() => '?').join(',')}), category, NULL)` : 'NULL';
  const { affectedRows } = await execute(
    `UPDATE posts SET board_id = ?, category = ${keep}, updated_at = updated_at WHERE id IN (${marks(ids)}) AND deleted_at IS NULL`,
    [boardId, ...categories, ...ids],
  );
  return affectedRows;
}

export async function setNotice(ids: number[], on: boolean): Promise<number> {
  const { affectedRows } = await execute(
    `UPDATE posts SET is_notice = ?, updated_at = updated_at WHERE id IN (${marks(ids)}) AND deleted_at IS NULL`,
    [on ? 1 : 0, ...ids],
  );
  return affectedRows;
}

/* ────────────── 댓글 ────────────── */

interface CommentRow extends RowDataPacket {
  id: number;
  post_id: number;
  board_slug: string;
  post_title: string;
  post_deleted: number;
  author_id: number;
  nickname: string;
  content: string;
  created_at: string;
  deleted_at: string | null;
}

const FROM_COMMENT = `FROM comments c JOIN posts p ON p.id = c.post_id JOIN boards b ON b.id = p.board_id
  JOIN users u ON u.id = c.author_id`;

export async function listComments(filter: {
  deleted: boolean;
  q?: string;
  scope: 'content' | 'author';
  authorId?: number;
  page: number;
  size: number;
}): Promise<Paged<AdminComment>> {
  const where = [filter.deleted ? 'c.deleted_at IS NOT NULL' : 'c.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (filter.authorId) (where.push('c.author_id = ?'), params.push(filter.authorId));
  if (filter.q) (where.push(filter.scope === 'author' ? 'u.nickname LIKE ?' : 'c.content LIKE ?'), params.push(like(filter.q)));
  const whereSql = `WHERE ${where.join(' AND ')}`;

  const [count, rows] = await Promise.all([
    queryOne<{ total: number }>(`SELECT COUNT(*) AS total ${FROM_COMMENT} ${whereSql}`, params),
    query<CommentRow>(
      `SELECT c.id, c.post_id, b.slug AS board_slug, p.title AS post_title, p.deleted_at IS NOT NULL AS post_deleted,
              c.author_id, u.nickname, c.content, c.created_at, c.deleted_at
         ${FROM_COMMENT} ${whereSql} ORDER BY ${filter.deleted ? 'c.deleted_at DESC, ' : ''}c.id DESC LIMIT ? OFFSET ?`,
      [...params, filter.size, (filter.page - 1) * filter.size],
    ),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      postId: row.post_id,
      boardSlug: row.board_slug,
      postTitle: row.post_title,
      postDeleted: Boolean(row.post_deleted),
      authorId: row.author_id,
      authorNickname: row.nickname,
      content: row.content,
      createdAt: row.created_at,
      deletedAt: row.deleted_at,
    })),
    total: Number(count?.total ?? 0),
    page: filter.page,
    size: filter.size,
  };
}

/** 지우기·되살리기를 한 번에. 글이 들고 있는 댓글 수도 같이 맞춘다 */
export async function setCommentsDeleted(ids: number[], deleted: boolean): Promise<number> {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT id, post_id FROM comments WHERE id IN (${marks(ids)}) AND deleted_at IS ${deleted ? '' : 'NOT '}NULL FOR UPDATE`,
      ids,
    );
    const targets = rows as { id: number; post_id: number }[];
    if (targets.length === 0) return 0;

    const targetIds = targets.map((row) => row.id);
    await conn.query(`UPDATE comments SET deleted_at = ${deleted ? 'NOW()' : 'NULL'} WHERE id IN (${marks(targetIds)})`, targetIds);
    for (const postId of new Set(targets.map((row) => row.post_id))) {
      const changed = targets.filter((row) => row.post_id === postId).length;
      await conn.query(
        'UPDATE posts SET comment_count = GREATEST(CAST(comment_count AS SIGNED) + ?, 0), updated_at = updated_at WHERE id = ?',
        [deleted ? -changed : changed, postId],
      );
    }
    return targets.length;
  });
}
