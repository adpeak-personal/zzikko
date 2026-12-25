import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound, parse } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { collectImages } from '../lib/editor.js';
import { toStored } from '../lib/storage.js';
import * as boards from '../repositories/boards.js';
import * as manage from '../repositories/manage.js';
import * as posts from '../repositories/posts.js';
import * as shops from '../repositories/shops.js';
import * as uploads from '../repositories/uploads.js';
import * as users from '../repositories/users.js';

/** 어드민 — 회원 관리 · 게시글 관리 */

const idParam = z.object({ id: z.coerce.number().int().positive() });
const idsSchema = z.object({ ids: z.array(z.number().int().positive()).min(1, '하나 이상 골라주세요.').max(100) });
const search = z.string().trim().max(50).optional();
const page = z.coerce.number().int().min(1).default(1);
const size = z.coerce.number().int().min(1).max(100).default(30);
const authorId = z.coerce.number().int().positive().optional();

const LEVELS = ['새싹', '눈팅러', '단골', '고수', '성지지기'] as const;

const userPatch = z.object({
  nickname: z.string().trim().min(2, '닉네임은 2자 이상이어야 합니다.').max(30).optional(),
  level: z.enum(LEVELS).optional(),
  role: z.enum(['회원', '판매자', '운영진']).optional(),
  memo: z.string().trim().max(1000).nullable().optional(),
});

export default async function manageRoutes(app: FastifyInstance) {
  // 플러그인 안에만 걸린다 — 다른 라우트로 번지지 않는다
  app.addHook('preHandler', requireAdmin);

  /* ────────────── 회원 ────────────── */

  app.get('/admin/users', async (request) => {
    const filter = parse(
      z.object({
        filter: z.enum(['all', '회원', '판매자', '운영진', 'suspended', 'withdrawn']).default('all'),
        q: search,
        sort: z.enum(['latest', 'posts', 'comments']).default('latest'),
        page,
        size,
      }),
      request.query,
    );
    const [list, counts] = await Promise.all([manage.listUsers(filter), manage.countUsers()]);
    return { ...list, counts };
  });

  const find = async (params: unknown) => {
    const { id } = parse(idParam, params);
    const user = await manage.getUser(id);
    if (!user) throw notFound('회원');
    return user;
  };

  /**
   * 권한·제한·탈퇴를 바꿀 수 있는 상대인지.
   * 자기 자신을 막는 건 마지막 운영진이 스스로 잠기는 일을 없애려는 것이다.
   */
  const guard = (user: { id: number; role: string; withdrawnAt: string | null }, me: number, what: string) => {
    if (user.withdrawnAt) throw badRequest('이미 탈퇴한 회원입니다.');
    if (user.id === me) throw badRequest(`내 계정은 여기서 ${what} 수 없습니다.`);
  };

  app.get('/admin/users/:id', async (request) => {
    const user = await find(request.params);
    const [recentPosts, recentComments] = await Promise.all([
      manage.listPosts({ state: 'live', scope: 'title', sort: 'latest', authorId: user.id, page: 1, size: 5 }),
      manage.listComments({ deleted: false, scope: 'content', authorId: user.id, page: 1, size: 5 }),
    ]);
    return { user, recentPosts: recentPosts.items, recentComments: recentComments.items };
  });

  app.patch('/admin/users/:id', async (request) => {
    const user = await find(request.params);
    if (user.withdrawnAt) throw badRequest('이미 탈퇴한 회원입니다.');
    const patch: Parameters<typeof manage.updateUser>[1] = parse(userPatch, request.body);

    if (patch.role !== undefined && patch.role !== user.role) {
      guard(user, request.user!.id, '권한을 바꿀');
      // 매장 없는 판매자는 시세를 올려도 연락처가 붙지 않는다. 매장은 신청을 승인할 때 만들어진다
      if (patch.role === '판매자' && !(await shops.getShopByOwner(user.id))) {
        throw badRequest('연결된 매장이 없습니다. 판매자 신청을 받아 승인하면 매장과 함께 판매자가 됩니다.');
      }
      // 이름표도 권한을 따라간다 — 어긋나면 운영진이 아닌 사람 이름 옆에 '운영진' 이 붙는다
      if (patch.role === '운영진') patch.level = '운영진';
      else if (user.level === '운영진' && patch.level === undefined) patch.level = patch.role === '판매자' ? '성지지기' : '새싹';
    } else if (user.role === '운영진') {
      delete patch.level;
    }

    if (patch.nickname !== undefined && patch.nickname !== user.nickname) {
      const taken = await users.nicknameTaken(patch.nickname);
      // 대소문자만 바꾸는 건 자기 이름에 걸린 것이라 통과시킨다
      if (taken && patch.nickname.toLowerCase() !== user.nickname.toLowerCase()) throw badRequest('이미 쓰고 있는 닉네임입니다.');
    }
    if (patch.memo === '') patch.memo = null;

    await manage.updateUser(user.id, patch);
    request.log.info({ by: request.user!.id, user: user.id, fields: Object.keys(patch) }, '회원 정보 변경');
    return manage.getUser(user.id);
  });

  app.post('/admin/users/:id/suspend', async (request) => {
    const user = await find(request.params);
    guard(user, request.user!.id, '제한할');
    if (user.role === '운영진') throw badRequest('운영진은 제한할 수 없습니다. 권한을 먼저 내려주세요.');
    const { days, reason } = parse(
      z.object({ days: z.number().int().min(1).max(365).nullable(), reason: z.string().trim().max(200).optional() }),
      request.body,
    );
    await manage.suspendUser(user.id, days, reason || null);
    request.log.info({ by: request.user!.id, user: user.id, days }, '글쓰기 제한');
    return manage.getUser(user.id);
  });

  app.post('/admin/users/:id/unsuspend', async (request) => {
    const user = await find(request.params);
    await manage.unsuspendUser(user.id);
    request.log.info({ by: request.user!.id, user: user.id }, '글쓰기 제한 해제');
    return manage.getUser(user.id);
  });

  /** 탈퇴 — 되돌릴 수 없어서 닉네임을 그대로 적어야 넘어간다 */
  app.post('/admin/users/:id/withdraw', async (request) => {
    const user = await find(request.params);
    guard(user, request.user!.id, '탈퇴시킬');
    if (user.role === '운영진') throw badRequest('운영진은 탈퇴시킬 수 없습니다. 권한을 먼저 내려주세요.');
    const { nickname } = parse(z.object({ nickname: z.string() }), request.body);
    if (nickname.trim() !== user.nickname) throw badRequest('닉네임이 맞지 않습니다.');
    await manage.withdrawUser(user.id);
    request.log.info({ by: request.user!.id, user: user.id }, '회원 탈퇴 처리');
    return manage.getUser(user.id);
  });

  /* ────────────── 게시글 ────────────── */

  app.get('/admin/posts', async (request) =>
    manage.listPosts(
      parse(
        z.object({
          state: z.enum(['live', 'notice', 'deleted']).default('live'),
          board: z.string().max(40).optional(),
          q: search,
          scope: z.enum(['title', 'all', 'author']).default('all'),
          authorId,
          sort: z.enum(['latest', 'views', 'comments']).default('latest'),
          page,
          size,
        }),
        request.query,
      ),
    ),
  );

  app.post('/admin/posts/delete', async (request) => {
    const { ids } = parse(idsSchema, request.body);
    let changed = 0;
    for (const id of ids) if (await posts.softDeletePost(id, request.user!.id)) changed += 1;
    request.log.info({ by: request.user!.id, ids }, '글 삭제');
    return { changed };
  });

  app.post('/admin/posts/restore', async (request) => {
    const { ids } = parse(idsSchema, request.body);
    let changed = 0;
    for (const id of ids) {
      if (!(await posts.restorePost(id))) continue;
      changed += 1;
      // 사진이 아직 남아 있으면 다시 묶는다 — 안 그러면 다음 뒷정리 때 지워진다
      const post = await posts.getPost(id);
      if (post) await uploads.linkUploadsToPost(id, collectImages(post.contentJson).map(toStored));
    }
    return { changed };
  });

  app.post('/admin/posts/notice', async (request) => {
    const { ids, on } = parse(idsSchema.extend({ on: z.boolean() }), request.body);
    return { changed: await manage.setNotice(ids, on) };
  });

  app.post('/admin/posts/move', async (request) => {
    const { ids, boardSlug } = parse(idsSchema.extend({ boardSlug: z.string().min(1).max(40) }), request.body);
    const board = await boards.getBoard(boardSlug);
    if (!board) throw badRequest('없는 게시판입니다.');
    // 이 게시판들은 글이 아니라 기사·기종·요금제를 보여준다 — 옮기면 어디에도 안 보인다
    if (['news', 'spec', 'plan'].includes(board.type)) throw badRequest('이 게시판으로는 글을 옮길 수 없습니다.');
    return { changed: await manage.movePosts(ids, board.id, board.categories ?? []) };
  });

  /* ────────────── 댓글 ────────────── */

  app.get('/admin/comments', async (request) => {
    const { state, ...filter } = parse(
      z.object({
        state: z.enum(['live', 'deleted']).default('live'),
        q: search,
        scope: z.enum(['content', 'author']).default('content'),
        authorId,
        page,
        size,
      }),
      request.query,
    );
    return manage.listComments({ ...filter, deleted: state === 'deleted' });
  });

  app.post('/admin/comments/delete', async (request) => {
    const { ids } = parse(idsSchema, request.body);
    request.log.info({ by: request.user!.id, ids }, '댓글 삭제');
    return { changed: await manage.setCommentsDeleted(ids, true) };
  });

  app.post('/admin/comments/restore', async (request) => {
    const { ids } = parse(idsSchema, request.body);
    return { changed: await manage.setCommentsDeleted(ids, false) };
  });
}
