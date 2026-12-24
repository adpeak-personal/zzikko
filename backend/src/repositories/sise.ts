import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne } from '../db/pool.js';
import { publicUrl, toStored } from '../lib/storage.js';
import type { SiseChange, SiseReport, SiseRow, SiseSections, SiseSheet } from '../types.js';

/**
 * 시세 리포트 저장소.
 *
 * posts 와 분리된 테이블을 쓴다 — 사이트 목록·검색 어디에도 섞이면 안 되는 글이라,
 * 같은 테이블에 두면 모든 조회에 필터를 걸어야 하고 하나만 빠뜨려도 새어 나간다.
 */

interface SheetRow extends RowDataPacket {
  id: number;
  region: string;
  dated_on: string;
  image_url: string;
  rows_json: SiseRow[] | string;
  note: string;
  ref_region: string | null;
  created_at: string;
}

/** JSON 칼럼은 드라이버가 파싱해 주기도 하고 문자열로 주기도 한다 */
function parseJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

const toSheet = (row: SheetRow): SiseSheet => ({
  id: row.id,
  region: row.region,
  // DATE 칼럼은 dateStrings 로 'YYYY-MM-DD' 문자열로 온다
  datedOn: String(row.dated_on).slice(0, 10),
  imageUrl: publicUrl(row.image_url),
  rows: parseJson<SiseRow[]>(row.rows_json, []),
  note: row.note,
  refRegion: row.ref_region ?? null,
  createdAt: row.created_at,
});

/* ── 시세표 ── */

export interface NewSheet {
  region: string;
  datedOn: string;
  /** 업로드 응답의 전체 주소. 저장할 때 경로로 바꾼다 */
  imageUrl: string;
  rows: SiseRow[];
  note: string;
  /** 가까운 지역 시세표를 빌려 왔으면 그 지역 */
  refRegion: string | null;
  createdBy: number;
}

export async function createSheet(input: NewSheet): Promise<number> {
  const { insertId } = await execute(
    `INSERT INTO sise_sheets (region, dated_on, image_url, rows_json, note, ref_region, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.region,
      input.datedOn,
      toStored(input.imageUrl),
      JSON.stringify(input.rows),
      input.note,
      input.refRegion,
      input.createdBy,
    ],
  );
  return insertId;
}

export async function getSheet(id: number): Promise<SiseSheet | null> {
  const row = await queryOne<SheetRow>('SELECT * FROM sise_sheets WHERE id = ?', [id]);
  return row ? toSheet(row) : null;
}

/**
 * 블로그 원고에서 고를 시세표 목록 — 최신 순. 행(rows_json)은 무거우니 끌고 오지 않는다.
 * 빌려 온 표는 뺀다 — 원고는 그 지역 시세라고 적으므로 남의 지역 값이 섞이면 안 된다.
 */
export function listSheetSources() {
  return query<{ id: number; region: string; datedOn: string }>(
    'SELECT id, region, dated_on AS datedOn FROM sise_sheets WHERE ref_region IS NULL ORDER BY dated_on DESC, id DESC',
  );
}

/**
 * **지역마다 가장 최근 시세표 한 장씩.** 기종 원고(`lib/blog/spec.ts`)가 한 기종의
 * 지역별 성지 시세를 모으는 데 쓴다.
 *
 * ⚠️ `withinDays` 로 오래된 것을 잘라낸다. 두 달 전 시세를 "지금 성지 가격" 이라고
 *    글에 적으면 그건 틀린 숫자다 — 그 지역을 빼는 편이 낫다.
 * ⚠️ 빌려 온 표(`ref_region`)도 뺀다. 같은 값을 두 지역의 시세로 세게 된다.
 */
export async function listLatestSheets(withinDays: number): Promise<SiseSheet[]> {
  const rows = await query<SheetRow>(
    `SELECT * FROM sise_sheets s
      WHERE s.id = (SELECT s2.id FROM sise_sheets s2 WHERE s2.region = s.region AND s2.ref_region IS NULL
                     ORDER BY s2.dated_on DESC, s2.id DESC LIMIT 1)
        AND s.dated_on >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
      ORDER BY s.dated_on DESC, s.region`,
    [withinDays],
  );
  return rows.map(toSheet);
}

/**
 * 같은 지역의 직전 시세표. 비교 대상이 된다.
 *
 * **새 시세표를 넣기 전에** 부른다. 넣은 뒤에 부르면 자기 자신을 집는다.
 * 기준일이 같은 날 두 장이 올라올 수 있어 같은 날짜면 나중에 넣은 것을 고른다.
 * 빌려 온 표는 건너뛴다 — 다른 지역 값과 견주면 있지도 않은 변동이 나온다.
 */
export async function findPreviousSheet(region: string, datedOn: string): Promise<SiseSheet | null> {
  const row = await queryOne<SheetRow>(
    `SELECT * FROM sise_sheets
      WHERE region = ? AND dated_on <= ? AND ref_region IS NULL
      ORDER BY dated_on DESC, id DESC
      LIMIT 1`,
    [region, datedOn],
  );
  return row ? toSheet(row) : null;
}

/* ── 리포트 ── */

interface ReportRow extends SheetRow {
  report_id: number;
  slug: string;
  title: string;
  summary: string;
  sections: SiseSections | string;
  changes: SiseChange[] | string | null;
  published: number;
  published_at: string | null;
  views: number;
  report_created_at: string;
  updated_at: string;
  prev_dated_on: string | null;
}

const SELECT_REPORT = `
  SELECT r.id AS report_id, r.slug, r.title, r.summary, r.sections, r.changes,
         r.published, r.published_at, r.views,
         r.created_at AS report_created_at, r.updated_at,
         s.*, prev.dated_on AS prev_dated_on
    FROM sise_reports r
    JOIN sise_sheets s ON s.id = r.sheet_id
    LEFT JOIN sise_sheets prev ON prev.id = r.compared_to
`;

/** 문단 사이 — 화면이 `whitespace-pre-line` 으로 그린다 */
const PARAGRAPH_GAP = '\n\n';

/** 예전 글의 `highlights: string[]` 모양 */
interface LegacySections {
  lead?: unknown;
  highlights?: unknown;
  closing?: unknown;
  blocks?: unknown;
}

/**
 * 저장된 본문을 화면용 모양으로.
 *
 * 글 구조를 `highlights`(한 줄 목록)에서 `blocks`(소제목+문단)로 바꿨다. 이미 발행된
 * 글이 있으므로, 옛 모양으로 저장된 건 읽을 때 한 덩어리로 옮겨 준다 — 마이그레이션으로
 * 본문을 건드리지 않는 이유는, 되돌릴 일이 생겼을 때 원본이 남아 있는 편이 안전해서다.
 */
function toSections(raw: unknown): SiseSections {
  const value = parseJson<LegacySections>(raw, {});
  const lead = typeof value.lead === 'string' ? value.lead : '';
  const closing = typeof value.closing === 'string' ? value.closing : '';

  if (Array.isArray(value.blocks)) {
    const blocks = value.blocks
      .filter((item): item is { heading: string; body: string } =>
        Boolean(item) && typeof item === 'object' &&
        typeof (item as { heading?: unknown }).heading === 'string' &&
        typeof (item as { body?: unknown }).body === 'string')
      .map((item) => ({ heading: item.heading, body: item.body }));
    return { lead, blocks, closing };
  }

  const highlights = Array.isArray(value.highlights)
    ? value.highlights.filter((line): line is string => typeof line === 'string' && line.trim() !== '')
    : [];
  return {
    lead,
    blocks: highlights.length ? [{ heading: '눈에 띄는 것', body: highlights.join(PARAGRAPH_GAP) }] : [],
    closing,
  };
}

const toReport = (row: ReportRow): SiseReport => ({
  id: row.report_id,
  slug: row.slug,
  title: row.title,
  summary: row.summary,
  sections: toSections(row.sections),
  changes: parseJson<SiseChange[]>(row.changes, []),
  published: Boolean(row.published),
  publishedAt: row.published_at,
  views: row.views,
  createdAt: row.report_created_at,
  updatedAt: row.updated_at,
  sheet: toSheet(row),
  comparedTo: row.prev_dated_on ? String(row.prev_dated_on).slice(0, 10) : null,
});

export interface NewReport {
  sheetId: number;
  slug: string;
  title: string;
  summary: string;
  sections: SiseSections;
  changes: SiseChange[];
  comparedTo: number | null;
}

/**
 * 그 지역 글을 찾는다 (발행 여부 무관).
 *
 * 지역당 글은 하나다 — 날짜별로 새 주소를 만들면 "수원 휴대폰 성지" 하나를 두고
 * 우리 페이지끼리 경쟁하고, 거의 같은 페이지가 쌓여 대량 생성으로 보인다.
 */
export async function findReportBySlug(slug: string): Promise<SiseReport | null> {
  const row = await queryOne<ReportRow>(`${SELECT_REPORT} WHERE r.slug = ?`, [slug]);
  return row ? toReport(row) : null;
}

/**
 * 이미 있는 지역 글을 새 시세표로 갈아끼운다.
 *
 * **발행 상태는 건드리지 않는다** — 매일 갱신하는 페이지라 내렸다 올리면 그 사이
 * 검색에서 사라진다. 숫자는 저장 전에 사람이 확인하므로 사실 검증은 그대로다.
 */
export async function replaceReport(
  id: number,
  input: Omit<NewReport, 'slug'>,
): Promise<void> {
  await execute(
    `UPDATE sise_reports
        SET sheet_id = ?, title = ?, summary = ?, sections = ?, changes = ?, compared_to = ?
      WHERE id = ?`,
    [
      input.sheetId,
      input.title,
      input.summary,
      JSON.stringify(input.sections),
      JSON.stringify(input.changes),
      input.comparedTo,
      id,
    ],
  );
}

export async function createReport(input: NewReport): Promise<number> {
  const { insertId } = await execute(
    `INSERT INTO sise_reports (sheet_id, slug, title, summary, sections, changes, compared_to)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.sheetId,
      input.slug,
      input.title,
      input.summary,
      JSON.stringify(input.sections),
      JSON.stringify(input.changes),
      input.comparedTo,
    ],
  );
  return insertId;
}

export async function getReport(id: number): Promise<SiseReport | null> {
  const row = await queryOne<ReportRow>(`${SELECT_REPORT} WHERE r.id = ?`, [id]);
  return row ? toReport(row) : null;
}

/** 공개 화면용 — 발행된 것만 */
export async function getPublishedReport(slug: string): Promise<SiseReport | null> {
  const row = await queryOne<ReportRow>(`${SELECT_REPORT} WHERE r.slug = ? AND r.published = 1`, [slug]);
  return row ? toReport(row) : null;
}

export async function listReports(options: { publishedOnly: boolean; limit?: number }): Promise<SiseReport[]> {
  const where = options.publishedOnly ? 'WHERE r.published = 1' : '';
  const order = options.publishedOnly ? 'r.published_at DESC' : 'r.created_at DESC';
  const rows = await query<ReportRow>(`${SELECT_REPORT} ${where} ORDER BY ${order} LIMIT ?`, [options.limit ?? 200]);
  return rows.map(toReport);
}

/** 사이트맵용 — 주소와 수정 시각만 */
export async function listPublishedSlugs(): Promise<{ slug: string; updatedAt: string }[]> {
  const rows = await query<RowDataPacket & { slug: string; updated_at: string }>(
    'SELECT slug, updated_at FROM sise_reports WHERE published = 1 ORDER BY published_at DESC',
  );
  return rows.map((row) => ({ slug: row.slug, updatedAt: row.updated_at }));
}

export interface ReportPatch {
  title?: string;
  summary?: string;
  sections?: SiseSections;
  published?: boolean;
}

export async function updateReport(id: number, patch: ReportPatch): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  const put = (col: string, value: unknown) => {
    sets.push(`${col} = ?`);
    params.push(value);
  };

  if (patch.title !== undefined) put('title', patch.title);
  if (patch.summary !== undefined) put('summary', patch.summary);
  if (patch.sections !== undefined) put('sections', JSON.stringify(patch.sections));
  if (patch.published !== undefined) {
    put('published', patch.published ? 1 : 0);
    // 처음 발행한 시각은 한 번만 찍는다 — 내렸다 올렸다 해도 날짜가 바뀌지 않게
    if (patch.published) sets.push('published_at = COALESCE(published_at, NOW())');
  }

  if (sets.length === 0) return;
  params.push(id);
  await execute(`UPDATE sise_reports SET ${sets.join(', ')} WHERE id = ?`, params);
}

/** 리포트를 지우면 시세표도 같이 지운다 — 1:1 이고 따로 쓸 데가 없다 */
export async function deleteReport(id: number): Promise<boolean> {
  const report = await queryOne<RowDataPacket & { sheet_id: number }>(
    'SELECT sheet_id FROM sise_reports WHERE id = ?',
    [id],
  );
  if (!report) return false;
  // sise_reports 는 sheet 를 CASCADE 로 참조하므로 시트만 지우면 같이 지워진다
  const { affectedRows } = await execute('DELETE FROM sise_sheets WHERE id = ?', [report.sheet_id]);
  return affectedRows > 0;
}

export async function increaseViews(id: number) {
  // updated_at 을 그대로 둔다 — ON UPDATE 라 안 적으면 '방금 수정됨' 이 되고, 그 값이 사이트맵 lastmod 로 나간다
  await execute('UPDATE sise_reports SET views = views + 1, updated_at = updated_at WHERE id = ?', [id]);
}


/* ── 지역 키워드 ─────────────────────────────────────
 *
 * 어느 지역 글을 쓸지 고르는 목록. 네이버 검색광고 API 에서 받아 쌓고,
 * 글을 쓴 지역은 done 으로 덮어 둔다.
 */

interface KeywordRow extends RowDataPacket {
  id: number;
  keyword: string;
  place: string;
  monthly: number;
  competition: string;
  done: number;
  done_at: string | null;
  fetched_at: string;
}

export interface SiseKeyword {
  id: number;
  keyword: string;
  place: string;
  monthly: number;
  competition: string;
  done: boolean;
  doneAt: string | null;
  fetchedAt: string;
}

const toKeyword = (row: KeywordRow): SiseKeyword => ({
  id: row.id,
  keyword: row.keyword,
  place: row.place,
  monthly: Number(row.monthly),
  competition: row.competition,
  done: Boolean(row.done),
  doneAt: row.done_at,
  fetchedAt: row.fetched_at,
});

export async function listKeywords(): Promise<SiseKeyword[]> {
  const rows = await query<KeywordRow>(
    'SELECT * FROM sise_keywords WHERE hidden = 0 ORDER BY done ASC, monthly DESC, keyword',
  );
  return rows.map(toKeyword);
}

/**
 * 안 쓸 키워드를 목록에서 치운다.
 *
 * ⚠️ **행을 지우지 않는다.** `keyword` 가 UNIQUE 이고 조회할 지역(`PLACES`)이 고정이라,
 * 진짜로 지우면 '검색량 가져오기' 를 누를 때 같은 키워드가 그대로 다시 들어온다.
 * 수집함의 '삭제'와 같은 이유다.
 */
export async function hideKeyword(id: number): Promise<boolean> {
  const { affectedRows } = await execute('UPDATE sise_keywords SET hidden = 1 WHERE id = ?', [id]);
  return affectedRows > 0;
}

/**
 * 받아온 검색량을 덮어쓴다.
 *
 * **done 은 건드리지 않는다** — 검색량을 다시 받았다고 해서 "이미 쓴 글" 표시가
 * 풀리면 안 된다. 그래서 INSERT ... ON DUPLICATE KEY UPDATE 에서 done 을 뺐다.
 */
export async function upsertKeywords(
  items: { keyword: string; place: string; monthly: number; competition: string }[],
): Promise<number> {
  if (items.length === 0) return 0;

  let saved = 0;
  for (const item of items) {
    await execute(
      `INSERT INTO sise_keywords (keyword, place, monthly, competition, fetched_at)
       VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         place = VALUES(place), monthly = VALUES(monthly),
         competition = VALUES(competition), fetched_at = NOW()`,
      [item.keyword.slice(0, 60), item.place.slice(0, 20), Math.max(0, item.monthly), item.competition.slice(0, 10)],
    );
    saved += 1;
  }
  return saved;
}

/**
 * 이 키워드로 글을 썼다고 적는다 — 글이 **실제로 만들어진 뒤에만** 부른다.
 *
 * 손으로 체크하지 않는 이유는, 체크해 놓고 글을 안 쓰거나 글만 쓰고 체크를 잊는 일이
 * 둘 다 생기기 때문이다. 글이 저장되는 자리에서 같이 적으면 어긋날 수가 없다.
 */
export async function markKeywordWritten(id: number): Promise<boolean> {
  const { affectedRows } = await execute(
    'UPDATE sise_keywords SET done = 1, done_at = NOW() WHERE id = ?',
    [id],
  );
  return affectedRows > 0;
}

/**
 * 기준에 못 미치는 키워드를 치운다 — 검색량을 다시 받은 **뒤에** 부른다.
 *
 * 기준을 올려도 예전에 받아둔 낮은 키워드가 목록에 그대로 남기 때문이다.
 * **글을 쓴 건 남긴다**(`done = 0` 만 지운다) — 작성 기록까지 날리면 안 된다.
 */
export async function pruneLowKeywords(min: number): Promise<number> {
  const { affectedRows } = await execute(
    'DELETE FROM sise_keywords WHERE done = 0 AND hidden = 0 AND monthly < ?',
    [min],
  );
  return affectedRows;
}

/** 목록을 통째로 비운다 — 다시 받으면 새로 쌓인다 */
export async function deleteAllKeywords(): Promise<number> {
  const { affectedRows } = await execute('DELETE FROM sise_keywords');
  return affectedRows;
}
