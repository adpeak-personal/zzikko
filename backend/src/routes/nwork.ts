import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound, parse } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import * as nwork from '../repositories/nwork.js';
import { profileExists, profileTakenBy } from '../repositories/blogProfiles.js';

/* 네이버 작업 계정 — 전부 운영진 전용 */

const idParam = z.object({ id: z.coerce.number().int().positive() });

const boolParam = z.enum(['1', '0']).transform((value) => value === '1');

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  /** 검색어에 걸리는 것을 빼고 본다 */
  exclude: boolParam.optional(),
  role: z.string().trim().max(20).optional(),
  /** 용도가 비어 있는 것만 보기 */
  noRole: boolParam.optional(),
  usable: boolParam.optional(),
  working: boolParam.optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(10).max(200).default(50),
});

// 컬럼 길이에 맞춘다 (n_id 100 · n_pwd 100 · 메모 255 · task_role 20)
const role = z.string().trim().min(1, '용도를 입력해주세요.').max(20);
/** '미사용' 은 용도를 안 정한 계정에 쓰는 값이라 종류로 만들 수 없다 */
const assertNotReserved = (name: string) => {
  if (name === nwork.NO_ROLE) throw badRequest(`'${nwork.NO_ROLE}'은 용도를 안 정한 계정에 쓰는 이름이라 만들 수 없습니다.`);
};

const findRole = async (name: string) =>
  (await nwork.listRoles()).find((item) => item.name.toLowerCase() === name.toLowerCase());

const accountBase = {
  loginId: z.string().trim().min(1, '아이디를 입력해주세요.').max(100),
  memo1: z.string().max(255).default(''),
  memo2: z.string().max(255).default(''),
  memo3: z.string().max(255).default(''),
  usable: z.boolean().default(true),
  role: role.default('미사용'),
  working: z.boolean().default(false),
  /**
   * 붙일 블로그 작업 프로필 이름 (`blog_profiles.name`). 빈 문자열이면 떼어 낸다.
   *
   * ⚠️ `.default('')` 를 주면 안 된다 — 프로필을 모르는 화면이 저장할 때마다
   * 조용히 떨어져 나간다. **보낸 경우에만** 바꾼다.
   */
  profile: z.string().trim().max(100).optional(),
};

const createSchema = z.object({ ...accountBase, password: z.string().min(1, '비밀번호를 입력해주세요.').max(100) });
// 수정할 때 비밀번호는 바꿀 때만 보낸다
const updateSchema = z.object({ ...accountBase, password: z.string().max(100).optional() });

const bulkSchema = z
  .object({
    ids: z.array(z.number().int().positive()).min(1, '계정을 선택해주세요.').max(1000),
    role: role.optional(),
    usable: z.boolean().optional(),
    working: z.boolean().optional(),
  })
  .refine((v) => v.role !== undefined || v.usable !== undefined || v.working !== undefined, '바꿀 항목을 골라주세요.');

const importSchema = z.object({
  // 한 줄에 하나: 아이디|비밀번호|메모 (메모는 없어도 된다)
  text: z.string().max(200_000),
  role: role.default('미사용'),
});

/**
 * 적어 넣은 프로필을 쓸 수 있는지.
 *
 * - 없는 이름이면 막는다 — 오타면 계정이 어느 프로필에도 안 붙어 작업에서 빠진다.
 * - ⚠️ **이미 다른 계정이 쓰는 프로필이어도 막는다.** 프로필 하나에 아이디 하나가 원칙이다.
 *   둘을 붙이면 같은 크롬 폴더를 두 계정이 나눠 쓰게 되는데, 네이버는 브라우저 하나에
 *   한 계정만 로그인시키므로 돌릴 때마다 로그아웃→로그인을 반복하게 된다.
 */
async function checkProfile(name: string | undefined, accountId?: number) {
  if (!name) return;
  if (!(await profileExists(name))) {
    throw badRequest(`'${name}' 프로필이 없습니다. 블로그 프로필 화면에서 먼저 만들어 주세요.`);
  }
  const owner = await profileTakenBy(name, accountId);
  if (owner) {
    throw badRequest(`'${name}' 프로필은 이미 ${owner} 가 쓰고 있습니다. 프로필 하나에 아이디 하나만 붙입니다.`);
  }
}

export default async function nworkRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAdmin);

  app.get('/admin/nwork', async (request) => {
    const filter = parse(listQuery, request.query);
    // 집계도 같은 조건을 받는다 — 화면의 숫자가 지금 보이는 범위와 맞아야 한다
    const [list, summary, roles] = await Promise.all([nwork.listAccounts(filter), nwork.summary(filter), nwork.listRoles()]);
    return { ...list, summary, roles };
  });

  /* 용도 종류 — 이름으로 가리킨다. 화면을 열어 둔 사이 바뀌었을 수 있어 매번 다시 확인한다 */
  app.post('/admin/nwork/roles', async (request, reply) => {
    const { name } = parse(z.object({ name: role }), request.body);
    assertNotReserved(name);
    if (await findRole(name)) throw badRequest(`'${name}' 용도가 이미 있습니다.`);
    await nwork.addRole(name);
    return reply.code(201).send({ items: await nwork.listRoles() });
  });

  app.patch('/admin/nwork/roles', async (request) => {
    const { from, to } = parse(z.object({ from: role, to: role }), request.body);
    assertNotReserved(to);
    const current = await findRole(from);
    if (!current) throw notFound('용도');
    const taken = await findRole(to);
    if (taken && taken.name !== current.name) throw badRequest(`'${to}' 용도가 이미 있습니다.`);
    await nwork.renameRole(current.name, to);
    return { items: await nwork.listRoles() };
  });

  app.delete('/admin/nwork/roles', async (request) => {
    const { name } = parse(z.object({ name: role }), request.query);
    const current = await findRole(name);
    if (!current) throw notFound('용도');
    await nwork.removeRole(current.name);
    return { items: await nwork.listRoles() };
  });

  app.get('/admin/nwork/:id/password', async (request) => {
    const { id } = parse(idParam, request.params);
    const password = await nwork.getPassword(id);
    if (password === null) throw notFound('계정');
    request.log.info({ nworkId: id, adminId: request.user!.id }, 'nwork 비밀번호 조회');
    return { password };
  });

  app.post('/admin/nwork', async (request, reply) => {
    const input = parse(createSchema, request.body);
    if (await nwork.loginIdTaken(input.loginId)) throw badRequest('이미 등록된 아이디입니다.');
    await checkProfile(input.profile);
    const id = await nwork.createAccount(input);
    return reply.code(201).send(await nwork.getAccount(id));
  });

  app.patch('/admin/nwork/:id', async (request) => {
    const { id } = parse(idParam, request.params);
    const input = parse(updateSchema, request.body);
    if (!(await nwork.getAccount(id))) throw notFound('계정');
    if (await nwork.loginIdTaken(input.loginId, id)) throw badRequest('이미 등록된 아이디입니다.');
    await checkProfile(input.profile, id);
    await nwork.updateAccount(id, input);
    return nwork.getAccount(id);
  });

  /** 표에서 메모2 한 칸만 고친다 */
  app.patch('/admin/nwork/:id/memo2', async (request) => {
    const { id } = parse(idParam, request.params);
    const { value } = parse(z.object({ value: z.string().max(255) }), request.body);
    if (!(await nwork.updateMemo2(id, value))) throw notFound('계정');
    return { ok: true };
  });

  app.post('/admin/nwork/bulk', async (request) => {
    const { ids, ...patch } = parse(bulkSchema, request.body);
    return { updated: await nwork.bulkUpdate(ids, patch) };
  });

  app.post('/admin/nwork/import', async (request) => {
    const { text, role: importRole } = parse(importSchema, request.body);
    const rows: { loginId: string; password: string; memo1: string }[] = [];
    const errors: string[] = [];
    text.split(/\r?\n/).forEach((raw, index) => {
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const [loginId = '', password = '', ...rest] = line.split('|').map((part) => part.trim());
      if (!loginId || !password) return errors.push(`${index + 1}번째 줄: 아이디|비밀번호 형식이 아닙니다.`);
      if (loginId.length > 100 || password.length > 100) return errors.push(`${index + 1}번째 줄: 너무 깁니다.`);
      rows.push({ loginId, password, memo1: rest.join(' | ').slice(0, 255) });
    });
    if (errors.length) throw badRequest(errors.slice(0, 5).join(' / ') + (errors.length > 5 ? ` 외 ${errors.length - 5}건` : ''));
    if (!rows.length) throw badRequest('추가할 줄이 없습니다.');
    return nwork.importAccounts(rows, importRole);
  });

  app.delete('/admin/nwork/:id', async (request) => {
    const { id } = parse(idParam, request.params);
    await nwork.deleteAccount(id);
    return { ok: true };
  });
}
