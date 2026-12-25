import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, forbidden, notFound, parse, unauthorized } from '../lib/http.js';
import { requireAuth, requireWriter } from '../lib/auth.js';
import { collectImages, findForbiddenNode, isEmptyDoc } from '../lib/editor.js';
import { toStored } from '../lib/storage.js';
import { recordEvent } from '../lib/visits.js';
import { ensureThumbnail } from '../lib/thumbnail.js';
import * as uploads from '../repositories/uploads.js';
import * as boards from '../repositories/boards.js';
import * as posts from '../repositories/posts.js';
import * as shops from '../repositories/shops.js';
import * as users from '../repositories/users.js';

const listQuery = z.object({
  boardSlug: z.string().max(40).optional(),
  category: z.string().max(40).optional(),
  region: z.string().max(20).optional(),
  q: z.string().max(50).optional(),
  scope: z.enum(posts.SEARCH_SCOPES as [posts.SearchScope, ...posts.SearchScope[]]).optional(),
  authorId: z.coerce.number().int().positive().optional(),
  shopId: z.coerce.number().int().positive().optional(),
  sort: z.enum(['latest', 'popular']).default('latest'),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(50).default(15),
});

/**
 * `writeMode: 'simple'` 게시판(판매자 시세표)에는 링크·표·영상을 받지 않는다.
 *
 * ⚠️ **화면에서 버튼을 뺀 것과 따로 있어야 한다.** 본문 정본은 클라이언트가 보낸 JSON 이라
 *    요청을 직접 만들면 그대로 들어간다 — 게시판 글쓰기 제한과 같은 구조다.
 */
function guardSimple(writeMode: string, contentJson: unknown) {
  if (writeMode !== 'simple') return;
  const found = findForbiddenNode(contentJson);
  if (found) throw badRequest(`이 게시판 글에는 ${found}를 넣을 수 없습니다.`);
}

const dealSchema = z.object({
  model: z.string().trim().min(1).max(60),
  storage: z.string().trim().max(30).default(''),
  carrier: z.enum(['SKT', 'KT', 'LG U+', '알뜰폰']),
  joinType: z.enum(['번호이동', '기기변경', '신규가입']),
  principal: z.number().int().min(0).max(5_000_000),
  plan: z.string().trim().max(100).default(''),
  planMonths: z.number().int().min(0).max(36).default(6),
  addons: z.array(z.string().max(60)).max(10).default([]),
});

/** 질문 글의 선택 항목 — **전부 비워도 된다.** 다 적으라고 하면 질문을 안 쓴다 */
const questionSchema = z.object({
  model: z.string().trim().max(60).default(''),
  carrier: z.enum(['SKT', 'KT', 'LG U+', '알뜰폰']).nullable().default(null),
  joinType: z.enum(['번호이동', '기기변경', '신규가입']).nullable().default(null),
});

const createSchema = z.object({
  boardSlug: z.string().min(1).max(40),
  title: z.string().trim().min(1, '제목을 입력해주세요.').max(200),
  category: z.string().max(40).optional(),
  region: z.string().max(20).optional(),
  /** ProseMirror JSON — 본문 정본 */
  contentJson: z.unknown(),
  /** 공지로 올리기 — 운영진만. 화면에서 가려도 여기서 다시 확인한다 */
  isNotice: z.boolean().optional(),
  deal: dealSchema.optional(),
  question: questionSchema.optional(),
});

/** 글 수정 — 게시판 이동은 허용하지 않는다 (게시판마다 글쓰기 권한이 다르다) */
const updateSchema = z.object({
  title: z.string().trim().min(1, '제목을 입력해주세요.').max(200).optional(),
  category: z.string().max(40).nullable().optional(),
  region: z.string().max(20).nullable().optional(),
  contentJson: z.unknown().optional(),
  question: questionSchema.optional(),
});

const idParam = z.object({ id: z.coerce.number().int().positive() });

const commentSchema = z.object({
  content: z.string().trim().min(1, '댓글 내용을 입력해주세요.').max(2000),
  parentId: z.number().int().positive().optional(),
});

/** 본인 또는 운영진인지 — 글·댓글 수정/삭제 권한 */
const canEdit = (user: { id: number; role: string }, authorId: number) =>
  user.id === authorId || user.role === '운영진';

export default async function postRoutes(app: FastifyInstance) {
  app.get('/posts', async (request) => {
    const filter = parse(listQuery, request.query);
    const result = await posts.listPosts(filter);
    // 1페이지에서는 공지를 위에 붙여 보여준다
    const notices = filter.page === 1 && filter.boardSlug !== 'notice' ? await posts.listNotices(2) : [];
    return { ...result, notices };
  });

  app.get('/posts/:id', async (request) => {
    const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), request.params);
    const post = await posts.getPost(id);
    if (!post) throw notFound('글');

    // 자기 글은 조회수를 올리지 않는다 — 글쓴이가 새로고침할 때마다 오르면 의미가 없다
    const me = request.user;
    if (me?.id !== post.authorId) await posts.increaseViews(id);

    const views = me?.id === post.authorId ? post.views : post.views + 1;
    if (!me) return { ...post, views, liked: false, scrapped: false };

    return { ...post, views, ...(await posts.getMyReaction(id, me.id)) };
  });

  app.post('/posts', { preHandler: requireWriter }, async (request, reply) => {
    const input = parse(createSchema, request.body);
    // ⚠️ 역할은 토큰이 아니라 DB 에서 본다. 토큰 속 값은 로그인 시점 것이라, 로그인한 채로 입점이
    //    승인된 사장님이 다시 로그인하기 전까지 시세표를 못 올린다.
    const user = await users.findById(request.user!.id);
    if (!user) throw unauthorized();

    const board = await boards.getBoard(input.boardSlug);
    if (!board) throw badRequest('없는 게시판입니다.');
    if (board.type === 'news' || board.type === 'spec' || board.type === 'plan') {
      throw forbidden('이 게시판은 어드민에서 관리합니다.');
    }
    if (board.sellerOnly && user.role !== '판매자' && user.role !== '운영진') {
      throw forbidden('인증된 판매자만 글을 쓸 수 있는 게시판입니다.');
    }
    if (board.adminOnly && user.role !== '운영진') {
      throw forbidden('운영진만 글을 쓸 수 있는 게시판입니다.');
    }
    if (isEmptyDoc(input.contentJson)) throw badRequest('내용을 입력해주세요.');
    guardSimple(board.writeMode, input.contentJson);

    // 시세 글은 글쓴이의 매장으로 자동 연결한다 — 남의 매장 이름으로 올리지 못하게
    let deal;
    if (input.deal) {
      const shop = await shops.getShopByOwner(user.id);
      if (!shop) throw forbidden('매장이 등록된 판매자만 시세를 올릴 수 있습니다.');
      deal = { ...input.deal, shopId: shop.id };
    }

    // 공지는 운영진만. 체크박스를 화면에서 숨기는 것만으로는 막히지 않는다
    if (input.isNotice && user.role !== '운영진') {
      throw forbidden('공지는 운영진만 올릴 수 있습니다.');
    }

    const id = await posts.createPost({
      boardSlug: input.boardSlug,
      authorId: user.id,
      title: input.title,
      category: input.category ?? null,
      region: input.region ?? null,
      contentJson: input.contentJson,
      isNotice: input.isNotice,
      deal,
      question: input.question,
    });
    recordEvent(request, 'post');

    await attachImages(id, input.contentJson, 'create');
    return reply.code(201).send(await posts.getPost(id));
  });

  app.post('/posts/:id/like', { preHandler: requireAuth }, async (request) => {
    const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), request.params);
    if (!(await posts.getPost(id))) throw notFound('글');
    return posts.toggleLike(id, request.user!.id);
  });

  /** 수정 화면이 쓸 원본 — 본인·운영진만 */
  app.get('/posts/:id/edit', { preHandler: requireAuth }, async (request) => {
    const { id } = parse(idParam, request.params);
    const post = await posts.getPost(id);
    if (!post) throw notFound('글');
    if (!canEdit(request.user!, post.authorId)) throw forbidden('수정 권한이 없습니다.');
    return post;
  });

  app.patch('/posts/:id', { preHandler: requireWriter }, async (request) => {
    const { id } = parse(idParam, request.params);
    const input = parse(updateSchema, request.body);

    const post = await posts.getPost(id);
    if (!post) throw notFound('글');
    if (!canEdit(request.user!, post.authorId)) throw forbidden('수정 권한이 없습니다.');
    if (input.contentJson !== undefined && isEmptyDoc(input.contentJson)) {
      throw badRequest('내용을 입력해주세요.');
    }
    // ⚠️ 등록할 때만 막으면 **쓴 뒤에 고치면서** 링크를 넣을 수 있다
    if (input.contentJson !== undefined) {
      const board = await boards.getBoard(post.boardSlug);
      if (board) guardSimple(board.writeMode, input.contentJson);
    }

    await posts.updatePost(id, input);
    // 본문을 안 건드린 수정(말머리만 변경 등)이면 이미지 연결은 그대로 둔다
    if (input.contentJson !== undefined) await attachImages(id, input.contentJson, 'update');

    return posts.getPost(id);
  });

  app.delete('/posts/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parse(idParam, request.params);
    const post = await posts.getPost(id);
    if (!post) throw notFound('글');
    if (!canEdit(request.user!, post.authorId)) throw forbidden('삭제 권한이 없습니다.');

    await posts.softDeletePost(id, request.user!.id);
    // 본인이 지웠으면 사진도 청소 대상으로. 운영진이 지운 글은 되살릴 수 있게 한 달 붙들어 둔다
    // (`uploads.releaseDeletedPosts`)
    if (request.user!.id === post.authorId) await uploads.unlinkUploadsOfPost(id);
    return reply.code(204).send();
  });

  /** 되살리기 — 운영진만. 잘못 지웠거나 신고가 반려됐을 때 */
  app.post('/posts/:id/restore', { preHandler: requireAuth }, async (request) => {
    const { id } = parse(idParam, request.params);
    if (request.user!.role !== '운영진') throw forbidden('운영진만 복구할 수 있습니다.');
    if (!(await posts.restorePost(id))) throw notFound('되살릴 글');
    // 사진이 아직 남아 있으면 다시 묶는다 — 안 그러면 다음 뒷정리 때 지워진다
    const post = await posts.getPost(id);
    if (post) await uploads.linkUploadsToPost(id, collectImages(post.contentJson).map(toStored));
    return { ok: true };
  });

  /**
   * 스크랩 토글.
   *
   * "켜라/꺼라" 가 아니라 토글인 이유 — 화면이 들고 있는 상태와 서버가 어긋나도
   * 한 번 더 누르면 맞춰진다.
   */
  app.post('/posts/:id/scrap', { preHandler: requireAuth }, async (request) => {
    const { id } = parse(idParam, request.params);
    if (!(await posts.getPost(id))) throw notFound('글');
    return posts.toggleScrap(id, request.user!.id);
  });

  /** 내 스크랩 목록 — 본인 것만 본다 */
  app.get('/me/scraps', { preHandler: requireAuth }, async (request) => {
    const { page, size } = parse(
      z.object({
        page: z.coerce.number().int().min(1).default(1),
        size: z.coerce.number().int().min(1).max(50).default(20),
      }),
      request.query,
    );
    return posts.listScrappedPosts(request.user!.id, page, size);
  });

  app.get('/posts/:id/comments', async (request) => {
    const { id } = parse(idParam, request.params);
    return { items: await withMyLikes(id, await posts.listComments(id), request.user?.id) };
  });

  app.post('/posts/:id/comments', { preHandler: requireWriter }, async (request, reply) => {
    const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), request.params);
    const input = parse(commentSchema, request.body);
    if (!(await posts.getPost(id))) throw notFound('글');

    await posts.createComment({
      postId: id,
      authorId: request.user!.id,
      content: input.content,
      parentId: input.parentId ?? null,
    });
    recordEvent(request, 'comment');
    return reply.code(201).send({ items: await withMyLikes(id, await posts.listComments(id), request.user!.id) });
  });

  app.patch('/comments/:id', { preHandler: requireWriter }, async (request) => {
    const { id } = parse(idParam, request.params);
    const comment = await posts.getComment(id);
    if (!comment) throw notFound('댓글');
    if (!canEdit(request.user!, comment.author_id)) throw forbidden('수정 권한이 없습니다.');

    const { content } = parse(commentSchema.pick({ content: true }), request.body);
    await posts.updateComment(id, content);
    return { items: await withMyLikes(comment.post_id, await posts.listComments(comment.post_id), request.user!.id) };
  });

  app.delete('/comments/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parse(idParam, request.params);
    const comment = await posts.getComment(id);
    if (!comment) throw notFound('댓글');
    if (!canEdit(request.user!, comment.author_id)) throw forbidden('삭제 권한이 없습니다.');

    await posts.softDeleteComment(id, comment.post_id);
    return reply.code(204).send();
  });

  app.post('/comments/:id/like', { preHandler: requireAuth }, async (request) => {
    const { id } = parse(idParam, request.params);
    const comment = await posts.getComment(id);
    if (!comment) throw notFound('댓글');
    return posts.toggleCommentLike(id, request.user!.id);
  });
}

/**
 * 본문에 실제로 쓰인 이미지만 글에 묶고, 첫 이미지의 썸네일을 준비한다.
 *
 * 본문에서 빠진 이미지는 연결이 끊겨 청소 대상이 된다.
 * 썸네일을 만든 뒤에 글에 저장해야, 저장된 주소가 실제로 있는 파일을 가리킨다.
 */
async function attachImages(postId: number, contentJson: unknown, mode: 'create' | 'update') {
  // uploads.url 과 같은 형식(도메인 없는 경로)으로 맞춘다.
  // 어긋나면 글에 쓰인 이미지가 "안 쓰인 것"으로 분류돼 청소 때 지워진다.
  const images = collectImages(contentJson).map(toStored);

  if (mode === 'create') await uploads.linkUploadsToPost(postId, images);
  else await uploads.relinkUploadsToPost(postId, images);

  const first = images[0];
  if (!first) return;
  const thumb = await ensureThumbnail(first);
  await posts.setThumbUrl(postId, thumb);
}

/** 댓글 목록에 "내가 좋아요 눌렀는지" 를 붙인다 (비로그인이면 그대로) */
async function withMyLikes<T extends { id: number }>(postId: number, items: T[], userId?: number) {
  if (!userId || items.length === 0) return items;
  const liked = new Set(await posts.getMyLikedCommentIds(postId, userId));
  return items.map((c) => ({ ...c, liked: liked.has(c.id) }));
}
