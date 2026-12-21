/**
 * 블로그 원고 **저장소.**
 *
 * ⚠️ **여기는 원고가 무슨 글인지 모른다.** 종류별로 자료를 읽고 표를 그리는 일은
 *    `lib/blog/sise.ts` · `spec.ts` · `usim.ts` 가 하고, 이 파일은 그 결과(payload)를
 *    넣고 꺼내고 차례를 매길 뿐이다. 종류가 늘어도 이 파일은 그대로다.
 */
import { randomUUID } from 'node:crypto';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import type { BlogKind } from '../lib/blog/kinds.js';
import type { DraftPayload } from '../lib/blog/draft.js';

/**
 * 작업기가 원고를 집어가는 차례 — **먼저 승인한 것부터.**
 * 승인 기능 전에 들어온 원고는 승인 시각이 없어서 만든 시각으로 본다.
 * 목록에 보이는 차례(`listDrafts`)와 실제로 집어가는 차례(`claim`)가 같은 규칙을 쓴다.
 */
const TURN = (alias: string) => `COALESCE(${alias}.approved_at, ${alias}.created_at)`;

export interface NewDraft {
  profileId: number;
  kind: BlogKind;
  /**
   * 그 종류가 고른 자료 번호 — 시세는 `sise_sheets.id`, 기종은 `phone_specs.id`,
   * 유심은 주제 번호다. **기록용이라 조회에는 쓰지 않는다**(FK 도 걸지 않는다 —
   * 유심 주제는 애초에 테이블이 아니고, 시세표를 지웠다고 원고가 사라지면 안 된다).
   */
  sourceId: number;
  draft: DraftPayload;
}

/** 원고를 넣는다. **'승인 대기' 로 들어가고**, 승인해야 작업기가 집어간다 */
export async function enqueue({ profileId, kind, sourceId, draft }: NewDraft) {
  const result = await execute(
    `INSERT INTO blog_drafts (profile_id, kind, source_id, title, payload, status)
     SELECT id, ?, ?, ?, ?, 'pending' FROM blog_profiles WHERE id = ? AND active = 1 AND pending_delete = 0`,
    [kind, sourceId, draft.title, JSON.stringify(draft), profileId],
  );
  return result.affectedRows ? result.insertId : null;
}

export async function listDrafts(requestedPage: number) {
  const size = 20;
  const count = await queryOne<{ total: number }>('SELECT COUNT(*) AS total FROM blog_drafts');
  const total = Number(count?.total ?? 0);
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / size)));
  const items = await query(
    `SELECT d.id, d.kind, p.name AS profile, d.title, d.status, d.created_at AS createdAt,
            IF(d.status = 'queued',
               (SELECT COUNT(*) FROM blog_drafts q
                 WHERE q.profile_id = d.profile_id AND q.status = 'queued'
                   AND (${TURN('q')}, q.id) <= (${TURN('d')}, d.id)),
               NULL) AS turn
       FROM blog_drafts d LEFT JOIN blog_profiles p ON p.id = d.profile_id
      ORDER BY d.id DESC LIMIT ? OFFSET ?`,
    [size, (page - 1) * size],
  );
  return { items, total, size, page };
}

/**
 * 대기열에 든 원고 하나를 **본문째** 돌려준다.
 *
 * 목록(`listDrafts`)은 제목만 준다. 넣고 나면 무엇이 들어갔는지 볼 길이 없어서,
 * 블로그에 올라간 뒤에야 문장이 이상한 걸 알게 됐다. 보기 전용이라 payload 를 그대로 준다.
 *
 * ⚠️ 작업기가 읽는 `claim` 과 **같은 자료**다. 여기서 모양을 바꾸면 화면에서 본 것과
 *    올라가는 글이 달라진다 — 꺼내 주기만 하고 손대지 말 것.
 */
export async function getDraft(id: number) {
  const row = await queryOne<{
    id: number; kind: string; profile: string | null; skin: number | null;
    title: string; status: string; createdAt: string; payload: unknown;
  }>(
    `SELECT d.id, d.kind, p.name AS profile, p.skin, d.title, d.status, d.created_at AS createdAt, d.payload
       FROM blog_drafts d LEFT JOIN blog_profiles p ON p.id = d.profile_id
      WHERE d.id = ?`,
    [id],
  );
  if (!row) return null;
  const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
  return { ...row, payload };
}

export interface DraftEdit {
  title: string;
  intro: string;
  middle?: string;
  outro: string;
  morePriceTexts?: string[];
  detailTexts?: string[];
  links?: DraftPayload['links'];
}

/**
 * 대기열에 든 원고의 **문단과 출처 링크만** 고친다.
 *
 * ⚠️ **표는 건드리지 않는다.** 숫자는 자료를 올릴 때 사람이 확인한 것이고, 표 칸은
 *    코드가 계산해서 글자로 만들어 둔 것이다. 여기서 고칠 수 있게 하면 확인을 거치지 않은
 *    숫자가 블로그로 나간다 — 시세·요금 글에서 그건 오타가 아니라 사고다.
 *
 * ⚠️ **'승인 대기'·'작성 대기' 인 것만 고친다.** '입력 중' 은 작업기가 지금 편집기에 적고 있어서,
 *    고쳐 봐야 이미 집어간 자료에는 반영되지 않는다(`claim` 이 payload 를 통째로 들고 갔다).
 *    '편집기 입력 완료' 는 이미 네이버에 들어가 있으므로 여기서 고칠 것이 아니다.
 *
 * ⚠️ **문장마다 줄을 끊는 손질(`sentenceLines`)을 여기서는 걸지 않는다.** 사람이 두 문장을
 *    한 줄에 붙여 두었다면 그렇게 두려는 것이다 — 저장할 때마다 다시 끊으면 손댈 수가 없다.
 *
 * `blog_drafts.title` 칸도 같이 맞춘다 — 목록은 payload 가 아니라 그 칸을 읽는다.
 */
export async function updateDraft(id: number, edit: DraftEdit) {
  const row = await queryOne<{ payload: unknown }>(
    "SELECT payload FROM blog_drafts WHERE id = ? AND status IN ('pending', 'queued')",
    [id],
  );
  if (!row) return false;
  const payload = (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) as DraftPayload;

  payload.title = edit.title;
  payload.intro = edit.intro;
  payload.outro = edit.outro;
  if (edit.middle !== undefined) payload.middle = edit.middle;
  if (edit.links) payload.links = edit.links;
  // 보내온 만큼만 덮는다. 칸 수가 바뀌는 일은 없지만, 모자라게 와도 남은 문단을 비우지 않는다
  edit.morePriceTexts?.forEach((text, index) => {
    if (payload.morePrices[index]) payload.morePrices[index].text = text;
  });
  edit.detailTexts?.forEach((text, index) => {
    if (payload.details[index]) payload.details[index].text = text;
  });

  const result = await execute(
    "UPDATE blog_drafts SET title = ?, payload = ? WHERE id = ? AND status IN ('pending', 'queued')",
    [edit.title, JSON.stringify(payload), id],
  );
  return result.affectedRows > 0;
}

/**
 * 승인하거나('승인 대기' → '작성 대기') 승인을 거둔다.
 *
 * ⚠️ **'입력 중'·'편집기 입력 완료' 는 바꾸지 않는다.** 되돌리면 이미 네이버에 들어간 글을
 *    작업기가 한 번 더 적는다.
 * 다시 승인하면 승인 시각이 새로 찍혀 **맨 뒤로** 간다.
 */
export async function setApproved(id: number, approved: boolean) {
  const result = await execute(
    approved
      ? "UPDATE blog_drafts SET status = 'queued', approved_at = NOW() WHERE id = ? AND status = 'pending'"
      : "UPDATE blog_drafts SET status = 'pending', approved_at = NULL WHERE id = ? AND status = 'queued'",
    [id],
  );
  return result.affectedRows > 0;
}

export async function deleteDraft(id: number) {
  const result = await execute("DELETE FROM blog_drafts WHERE id = ? AND status <> 'writing'", [id]);
  return result.affectedRows > 0 || !(await queryOne('SELECT id FROM blog_drafts WHERE id = ?', [id]));
}

/**
 * 작업기가 원고 하나를 집어간다. **종류를 가리지 않는다** — 한 블로그에 성지·기종·유심 글이
 * 섞여 있으면 승인한 차례대로 하나씩 나간다.
 */
export function claim(profileId: number) {
  return withTransaction(async (conn) => {
    const [rows] = await conn.query<import('mysql2').RowDataPacket[]>(
      `SELECT d.id, d.payload FROM blog_drafts d
         JOIN blog_profiles p ON p.id = d.profile_id
        WHERE d.profile_id = ? AND p.active = 1 AND p.pending_delete = 0
          AND (d.status = 'queued' OR (d.status = 'writing' AND d.claimed_at < NOW() - INTERVAL 30 MINUTE))
        ORDER BY ${TURN('d')}, d.id LIMIT 1 FOR UPDATE`,
      [profileId],
    );
    const row = rows[0];
    if (!row) return null;
    const token = randomUUID();
    await conn.execute(
      "UPDATE blog_drafts SET status = 'writing', claim_token = ?, claimed_at = NOW() WHERE id = ?",
      [token, row.id],
    );
    const draft = (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) as DraftPayload;
    return { ...draft, id: row.id as number, token };
  });
}

export async function finish(id: number, token: string, ok: boolean) {
  const status = ok ? 'entered' : 'queued';
  const result = await execute(
    `UPDATE blog_drafts SET status = ?, claimed_at = NULL
      WHERE id = ? AND claim_token = ? AND status IN ('writing', ?)`,
    [status, id, token, status],
  );
  return result.affectedRows > 0;
}
