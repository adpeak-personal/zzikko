import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne } from '../db/pool.js';
import type { VisitGroup, VisitReport } from '../types.js';

/**
 * 방문 기록.
 *
 * ⚠️ **누구인지 알 수 있는 값은 넣지 않는다** — IP, 회원 번호, 날짜를 넘겨 이어지는 번호 전부.
 *    개인정보처리방침이 "개인을 알아볼 수 없는 형태의 통계" 라고 약속한다. 항목을 늘리면
 *    `frontend/src/app/(cafe)/privacy/page.tsx` 를 같이 고칠 것.
 */

/** 한 번 방문에 쌓을 수 있는 최대 쪽수 — 누가 두드려도 표가 끝없이 커지지 않게 */
const MAX_PAGES = 500;
const KEEP_DAYS = 400;

export type VisitEventType = 'signup' | 'seller_apply' | 'post' | 'comment' | 'search' | 'shop_kakao' | 'shop_precon' | 'plan';

export interface NewView {
  visit: string;
  visitor: string;
  returning: boolean;
  source: string;
  isAd: boolean;
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  device: 'mobile' | 'tablet' | 'desktop';
  member: boolean;
  path: string;
}

/** 같은 방문의 요청이 겹치면 DB 가 한쪽을 물린다 — 다시 넣으면 된다 */
async function write(sql: string, params: unknown[]) {
  for (let left = 3; ; left -= 1) {
    try {
      return await execute(sql, params);
    } catch (error) {
      if (left === 0 || (error as { code?: string }).code !== 'ER_LOCK_DEADLOCK') throw error;
    }
  }
}

/** 한 쪽을 봤다 — 처음이면 방문도 함께 만든다. 돌려주는 번호로 머문 시간을 채운다 */
export async function addView(input: NewView): Promise<number | null> {
  // 유입 경로·첫 화면은 처음 것만 남긴다. 같은 방문이 다시 오면 마지막 시각만 바꾼다
  await write(
    `INSERT INTO visits (visit_key, visitor_key, is_returning, source, is_ad, referrer, utm_source, utm_medium, utm_campaign,
                         device, is_member, landing_path)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_at = NOW(), is_member = GREATEST(visits.is_member, ?)`,
    [
      input.visit, input.visitor, input.returning ? 1 : 0, input.source, input.isAd ? 1 : 0, input.referrer,
      input.utmSource, input.utmMedium, input.utmCampaign, input.device, input.member ? 1 : 0, input.path,
      input.member ? 1 : 0,
    ],
  );
  const row = await queryOne<RowDataPacket & { id: number; pages: number }>(
    `SELECT v.id, (SELECT COUNT(*) FROM visit_pages p WHERE p.visit_id = v.id) AS pages FROM visits v WHERE v.visit_key = ?`,
    [input.visit],
  );
  if (!row || Number(row.pages) >= MAX_PAGES) return null;
  const result = await write('INSERT INTO visit_pages (visit_id, path) VALUES (?, ?)', [row.id, input.path]);
  return result.insertId;
}

/** 머문 시간 — 여러 번 와도 큰 값만 남긴다. 남의 방문은 못 고친다 */
export async function setStay(visit: string, view: number, seconds: number, title: string | null): Promise<void> {
  await write(
    `UPDATE visit_pages p JOIN visits v ON v.id = p.visit_id
        SET p.seconds = GREATEST(p.seconds, ?), p.title = COALESCE(?, p.title), v.last_at = NOW()
      WHERE p.id = ? AND v.visit_key = ?`,
    [seconds, title, view, visit],
  );
}

export async function addEvent(visit: string, type: VisitEventType, value: string | null = null): Promise<void> {
  // INSERT … SELECT 로 묶으면 읽는 줄까지 잠가서 동시에 온 요청과 엉킨다
  const row = await queryOne<RowDataPacket & { id: number; events: number }>(
    `SELECT v.id, (SELECT COUNT(*) FROM visit_events e WHERE e.visit_id = v.id) AS events FROM visits v WHERE v.visit_key = ?`,
    [visit],
  );
  if (!row || Number(row.events) >= MAX_PAGES) return;
  await write('INSERT INTO visit_events (visit_id, type, value) VALUES (?, ?, ?)', [row.id, type, value]);
}

/** 운영진의 방문은 통째로 뺀다 — 로그인하기 전에 본 쪽까지 */
export async function dropVisit(visit: string): Promise<void> {
  await execute('DELETE FROM visits WHERE visit_key = ?', [visit]);
}

export async function pruneVisits(): Promise<void> {
  await execute('DELETE FROM visits WHERE started_at < NOW() - INTERVAL ? DAY', [KEEP_DAYS]);
}

/* ── 리포트 ─────────────────────────────────────────── */

/** 기간 안에 시작한 방문 한 줄씩 + 본 쪽수·머문 시간·가입 여부 */
const BASE = `
  SELECT v.*, COALESCE(p.n, 0) AS n, COALESCE(p.s, 0) AS s, COALESCE(p.auth, 0) AS auth,
         EXISTS (SELECT 1 FROM visit_events e WHERE e.visit_id = v.id AND e.type = 'signup') AS signup
    FROM visits v
    LEFT JOIN (SELECT visit_id, COUNT(*) AS n, SUM(seconds) AS s,
                      MAX(path LIKE '/signup%' OR path LIKE '/login%') AS auth
                 FROM visit_pages WHERE created_at >= ? GROUP BY visit_id) p ON p.visit_id = v.id
   WHERE v.started_at >= ? AND v.started_at < ?`;

const SUMS = `COUNT(DISTINCT b.visitor_key) AS visitors, COUNT(*) AS visits, COALESCE(SUM(b.n), 0) AS views,
  COALESCE(AVG(b.s), 0) AS stay, COALESCE(AVG(b.n <= 1), 0) AS bounce, COALESCE(SUM(b.signup), 0) AS signups`;

type Sums = RowDataPacket & Record<'visitors' | 'visits' | 'views' | 'stay' | 'bounce' | 'signups', string | number>;

const toSums = (row: Sums) => ({
  visitors: Number(row.visitors),
  visits: Number(row.visits),
  views: Number(row.views),
  /** 초 */
  stay: Math.round(Number(row.stay)),
  /** 0~1 */
  bounce: Number(row.bounce),
  signups: Number(row.signups),
});

type Range = [from: string, to: string];
const baseParams = ([from, to]: Range) => [from, from, to];

async function summary(range: Range) {
  const row = await queryOne<Sums>(`SELECT ${SUMS} FROM (${BASE}) b`, baseParams(range));
  const joined = await queryOne<RowDataPacket & { n: number }>(
    'SELECT COUNT(*) AS n FROM users WHERE joined_at >= DATE(?) AND joined_at < ?',
    range,
  );
  return { ...toSums(row!), joined: Number(joined?.n ?? 0) };
}

/** 이름별로 묶기. `by` 는 이 파일 안의 상수만 넣는다 */
async function groupBy(by: string, range: Range, where = '1 = 1', limit = 15): Promise<VisitGroup[]> {
  const rows = await query<Sums & { name: string }>(
    `SELECT ${by} AS name, ${SUMS} FROM (${BASE}) b WHERE ${where} GROUP BY name ORDER BY visits DESC, name LIMIT ${limit}`,
    baseParams(range),
  );
  return rows.map((row) => ({ name: String(row.name), ...toSums(row) }));
}

export async function getReport(days: number): Promise<VisitReport> {
  // 비교 기간은 "같은 길이, 같은 시각까지" — 오늘 오전을 어제 하루 전체와 견주면 늘 줄어든 것처럼 보인다
  const span = (await queryOne<RowDataPacket & Record<'f' | 't' | 'pf' | 'pt', string> & { first: string | null }>(
    `SELECT DATE_FORMAT(CURDATE() - INTERVAL ? DAY, '%Y-%m-%d 00:00:00') AS f,
            DATE_FORMAT(NOW() + INTERVAL 1 SECOND, '%Y-%m-%d %H:%i:%s') AS t,
            DATE_FORMAT(CURDATE() - INTERVAL ? DAY, '%Y-%m-%d 00:00:00') AS pf,
            DATE_FORMAT(NOW() - INTERVAL ? DAY, '%Y-%m-%d %H:%i:%s') AS pt,
            (SELECT MIN(started_at) FROM visits) AS first`,
    [days - 1, days * 2 - 1, days],
  ))!;
  const range: Range = [span.f, span.t];

  const [now, before, trend, hours, sources, referrers, campaigns, landings, devices, returning, funnel, pages, events, searches, live] =
    await Promise.all([
      summary(range),
      summary([span.pf, span.pt]),
      groupBy("DATE_FORMAT(b.started_at, '%Y-%m-%d')", range, '1 = 1', 100),
      groupBy("DATE_FORMAT(b.started_at, '%H')", range, '1 = 1', 24),
      groupBy('b.source', range),
      groupBy('b.referrer', range, 'b.referrer IS NOT NULL'),
      groupBy("CONCAT(b.utm_source, ' / ', COALESCE(b.utm_medium, '-'), ' / ', COALESCE(b.utm_campaign, '-'))", range, 'b.utm_source IS NOT NULL'),
      groupBy('b.landing_path', range),
      groupBy('b.device', range),
      groupBy('b.is_returning', range),
      queryOne<RowDataPacket & Record<'visits' | 'browsed' | 'auth' | 'signup', string>>(
        // 회원이 로그인하러 온 것은 가입 과정이 아니다 — 가입한 방문은 회원 표시가 붙어도 센다
        `SELECT COUNT(*) AS visits, COALESCE(SUM(b.n >= 2 OR b.signup), 0) AS browsed,
                COALESCE(SUM(b.auth OR b.signup), 0) AS auth, COALESCE(SUM(b.signup), 0) AS signup
           FROM (${BASE}) b WHERE b.is_member = 0 OR b.signup`,
        baseParams(range),
      ),
      query<RowDataPacket & { path: string; title: string | null; views: string; visits: string; stay: string }>(
        `SELECT p.path, SUBSTRING_INDEX(GROUP_CONCAT(p.title ORDER BY p.id DESC SEPARATOR '\\n'), '\\n', 1) AS title,
                COUNT(*) AS views, COUNT(DISTINCT p.visit_id) AS visits, AVG(p.seconds) AS stay
           FROM visit_pages p WHERE p.created_at >= ? AND p.created_at < ?
          GROUP BY p.path ORDER BY views DESC, p.path LIMIT 20`,
        range,
      ),
      query<RowDataPacket & { type: string; n: string }>(
        `SELECT type, COUNT(*) AS n FROM visit_events WHERE created_at >= ? AND created_at < ? GROUP BY type`,
        range,
      ),
      query<RowDataPacket & { value: string; n: string }>(
        `SELECT value, COUNT(*) AS n FROM visit_events
          WHERE type = 'search' AND value IS NOT NULL AND created_at >= ? AND created_at < ?
          GROUP BY value ORDER BY n DESC, value LIMIT 15`,
        range,
      ),
      queryOne<RowDataPacket & { n: string }>('SELECT COUNT(DISTINCT visitor_key) AS n FROM visits WHERE last_at >= NOW() - INTERVAL 5 MINUTE'),
    ]);

  return {
    days,
    from: span.f.slice(0, 10),
    to: span.t.slice(0, 10),
    since: span.first ? span.first.slice(0, 10) : null,
    live: Number(live?.n ?? 0),
    now,
    // 비교할 기간을 온전히 기록하지 못했으면 견주지 않는다
    before: span.first && span.first <= span.pf ? before : null,
    trend,
    hours,
    sources,
    referrers,
    campaigns,
    landings,
    devices,
    returning: returning.map((row) => ({ ...row, name: row.name === '1' ? '다시 온 사람' : '처음 온 사람' })),
    funnel: {
      visits: Number(funnel?.visits ?? 0),
      browsed: Number(funnel?.browsed ?? 0),
      auth: Number(funnel?.auth ?? 0),
      signup: Number(funnel?.signup ?? 0),
    },
    pages: pages.map((row) => ({
      path: row.path,
      title: row.title || null,
      views: Number(row.views),
      visits: Number(row.visits),
      stay: Math.round(Number(row.stay)),
    })),
    events: Object.fromEntries(events.map((row) => [row.type, Number(row.n)])),
    searches: searches.map((row) => ({ value: row.value, count: Number(row.n) })),
  };
}
