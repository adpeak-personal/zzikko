import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse, tooManyRequests } from '../lib/http.js';
import { isAdmin, requireAdmin } from '../lib/auth.js';
import { isKey } from '../lib/visits.js';
import { classify, cleanReferrer, deviceOf, isBot } from '../lib/visitSource.js';
import * as visits from '../repositories/visits.js';

/**
 * 방문 기록 — 화면(`VisitTracker`)이 보낸다. 로그인 없이 열려 있다.
 *
 * 로봇과 운영진은 세지 않는다. IP 는 저장하지 않는다.
 */
const key = z.string().refine(isKey);
const short = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) || null)
    .nullish()
    .transform((value) => value ?? null);

const viewSchema = z.object({
  visit: key,
  visitor: key,
  returning: z.boolean(),
  path: z.string().startsWith('/').max(300),
  referrer: z.string().max(2000).nullish(),
  utmSource: short(60),
  utmMedium: short(60),
  utmCampaign: short(80),
  adClick: z.enum(['google', 'naver', 'meta']).nullish(),
  search: short(60),
});

const staySchema = z.object({
  visit: key,
  view: z.number().int().positive(),
  seconds: z.number().min(0).max(100_000),
  title: short(150),
});

const clickSchema = z.object({ visit: key, type: z.enum(['shop_kakao', 'shop_precon', 'plan']) });

/** 사이트 전체 1분 상한. 앞단(nginx) 뒤라 `request.ip` 가 모두 같아서 사람별로는 못 센다 */
const MAX_PER_MINUTE = 3000;
let minute = 0;
let count = 0;
function guard() {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) (minute = now), (count = 0);
  count += 1;
  if (count > MAX_PER_MINUTE) throw tooManyRequests('잠시 후 다시 시도해주세요.');
}

/** 검색창에 연락처를 치는 사람도 있다 — 그런 건 남기지 않는다 */
const personal = (value: string) => value.includes('@') || value.replace(/\D/g, '').length >= 7;

export default async function visitRoutes(app: FastifyInstance) {
  app.post('/visits', { logLevel: 'warn' }, async (request) => {
    guard();
    const input = parse(viewSchema, request.body);
    const userAgent = request.headers['user-agent'];
    if (isBot(userAgent)) return { view: null };
    if (await isAdmin(request)) {
      await visits.dropVisit(input.visit);
      return { view: null };
    }

    const path = (input.path.split(/[?#]/)[0] ?? '/').slice(0, 200);
    if (path.startsWith('/admin')) return { view: null };

    // 화면이 준 주소로 우리 사이트인지 가린다 — 프록시를 거치면 host 머리말이 안쪽 주소일 수 있다
    const ownHost = hostOf(request.headers.origin) ?? request.hostname;
    const { source, isAd } = classify({ ...input, userAgent }, ownHost);

    const view = await visits.addView({
      visit: input.visit,
      visitor: input.visitor,
      returning: input.returning,
      source,
      isAd,
      referrer: cleanReferrer(input.referrer, ownHost),
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      device: deviceOf(userAgent),
      member: Boolean(request.user),
      path,
    });
    if (view && path === '/search' && input.search && !personal(input.search)) {
      await visits.addEvent(input.visit, 'search', input.search);
    }
    return { view };
  });

  app.post('/visits/stay', { logLevel: 'warn' }, async (request) => {
    guard();
    const input = parse(staySchema, request.body);
    // 30분 넘게 한 쪽을 봤다면 켜 두고 자리를 비운 것에 가깝다
    await visits.setStay(input.visit, input.view, Math.min(1800, Math.round(input.seconds)), input.title);
    return { ok: true };
  });

  app.post('/visits/click', { logLevel: 'warn' }, async (request) => {
    guard();
    const input = parse(clickSchema, request.body);
    await visits.addEvent(input.visit, input.type);
    return { ok: true };
  });

  app.get('/admin/visits', { preHandler: requireAdmin }, async (request) => {
    const { days } = parse(z.object({ days: z.coerce.number().pipe(z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)])).default(7) }), request.query);
    return visits.getReport(days);
  });
}

function hostOf(origin?: string): string | null {
  try {
    return origin ? new URL(origin).hostname : null;
  } catch {
    return null;
  }
}
