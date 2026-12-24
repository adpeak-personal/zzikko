import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound, parse, tooManyRequests } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import * as seller from '../lib/seller.js';
import * as applications from '../repositories/sellerApplications.js';

/**
 * 판매자 입점 신청.
 *
 * POST 는 로그인 없이 누구나 부를 수 있다 (아직 회원이 아닌 판매자가 쓰는 창구라서).
 * 그래서 아래 두 가지로 도배를 막는다.
 *  - 같은 IP 에서 짧은 시간에 여러 번 → 429
 *  - 같은 번호로 24시간 안에 다시 → 새로 만들지 않고 "이미 접수됨"으로 응답
 */

const REGIONS = ['서울', '경기·인천', '부산', '대구', '대전', '광주', '강원', '제주'] as const;
const STATUSES = ['신청', '연락중', '승인', '보류'] as const;

/**
 * 받는 것은 다섯 가지뿐이다 (2026-12-24). 취급 통신사·지금 올리는 곳·하고 싶은 말은 뺐다 —
 * 물어볼 게 많을수록 신청을 중간에 그만두고, 나머지는 전화로 묻는 편이 빠르다.
 *
 * ⚠️ **연락처는 승인할 때 회원을 찾는 열쇠다**(`lib/seller.ts`). 숫자만 남겨 저장하므로,
 *    `normalizePhone` 과 같은 모양이 되게 해야 가입한 번호와 맞춰볼 수 있다.
 */
const applySchema = z.object({
  shopName: z.string().trim().min(1, '매장 이름을 입력해주세요.').max(60),
  manager: z.string().trim().min(1, '담당자 이름을 입력해주세요.').max(30),
  phone: z
    .string()
    .trim()
    .transform((value) => value.replace(/[^0-9]/g, ''))
    .refine((value) => value.length >= 9 && value.length <= 11, '연락처를 다시 확인해주세요.'),
  region: z.enum(REGIONS),
  area: z.string().trim().max(60).optional(),
});

const idParam = z.object({ id: z.coerce.number().int().positive() });

const patchSchema = z.object({
  status: z.enum(STATUSES).optional(),
  memo: z.string().max(2000).nullable().optional(),
});

/* ── IP 당 제한 — 프로세스 메모리에만 둔다 ──
   재시작하면 비워지고 여러 대로 늘리면 제각각이 되지만, 지금은 한 대라 이걸로 충분하다.
   더 엄해져야 하면 Redis 나 @fastify/rate-limit 으로 옮긴다. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();

function overLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((at) => now - at < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);

  // 오래된 IP 는 버린다 — 안 그러면 Map 이 계속 커진다
  if (hits.size > 5000) {
    for (const [key, times] of hits) {
      if (times.every((at) => now - at >= WINDOW_MS)) hits.delete(key);
    }
  }

  return recent.length > MAX_PER_WINDOW;
}

export default async function sellerRoutes(app: FastifyInstance) {
  app.post('/seller-applications', async (request, reply) => {
    if (overLimit(request.ip)) throw tooManyRequests('잠시 후 다시 시도해주세요.');

    const input = parse(applySchema, request.body);

    // 두 번 눌렀거나 다시 보낸 경우 — 중복을 쌓지 않고 접수된 것으로 응답한다
    const existing = await applications.findRecentByPhone(input.phone);
    if (existing) return reply.code(200).send({ id: existing.id, duplicated: true });

    const id = await applications.createApplication(input);
    request.log.info({ id, shopName: input.shopName }, '판매자 입점 신청');

    // 알림이 실패해도 접수는 성공이다 — 신청자에게 다시 넣으라고 할 일이 아니다
    void seller.notifyNewApplication(input);

    return reply.code(201).send({ id, duplicated: false });
  });

  /* ── 어드민 ── */

  app.get('/admin/seller-applications', { preHandler: requireAdmin }, async (request) => {
    const { status } = parse(z.object({ status: z.enum(STATUSES).optional() }), request.query);
    const [items, counts] = await Promise.all([applications.listApplications(status), applications.countByStatus()]);
    return { items, counts };
  });

  /**
   * 상태·메모 고치기. **'승인' 으로 바꾸면 그 자리에서 판매자로 만든다** — 매장을 만들고
   * 역할을 올려서 바로 시세를 올릴 수 있게 한다(`lib/seller.ts`).
   *
   * 응답의 `activated` 로 결과를 알려 준다. 말해 주지 않으면 운영진은 승인이 끝난 줄 알지만
   * 정작 그 사장님은 글을 못 쓰는 상태가 된다 — 가장 흔한 경우가 **아직 가입을 안 한 것**이다.
   */
  app.patch('/admin/seller-applications/:id', { preHandler: requireAdmin }, async (request) => {
    const { id } = parse(idParam, request.params);
    if (!(await applications.getApplication(id))) throw notFound('신청');

    const patch = parse(patchSchema, request.body);
    await applications.updateApplication(id, patch);

    let activated: seller.ActivateResult | null = null;
    if (patch.status === '승인') {
      const fresh = await applications.getApplication(id);
      if (fresh) activated = await seller.activate(fresh);
    }

    return { ...(await applications.getApplication(id))!, activated };
  });

  app.delete('/admin/seller-applications/:id', { preHandler: requireAdmin }, async (request) => {
    const { id } = parse(idParam, request.params);
    await applications.deleteApplication(id);
    return { ok: true };
  });
}
