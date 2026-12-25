/**
 * 업로드 기록 저장소.
 *
 * 파일은 업로드 즉시 저장되고, 글이 등록될 때 `post_id` 가 채워진다.
 * 글을 안 쓰고 나간 파일(이미지를 올렸다가 지우고 등록한 경우 포함)은 `post_id` 가
 * NULL 로 남으므로 그것만 주기적으로 지운다 — 저장소를 통째로 훑을 필요가 없다.
 */
import type { RowDataPacket } from 'mysql2';
import { execute, query } from '../db/pool.js';

export interface UploadRecord {
  url: string;
  filename: string;
  mimetype: string;
  size: number;
  uploaderId: number;
  width?: number;
  height?: number;
}

export async function recordUpload(data: UploadRecord): Promise<number> {
  const { insertId } = await execute(
    `INSERT INTO uploads (url, filename, mimetype, size, uploader_id, width, height)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.url,
      data.filename.slice(0, 255),
      data.mimetype,
      data.size,
      data.uploaderId,
      data.width ?? null,
      data.height ?? null,
    ],
  );
  return insertId;
}

/** 나중에 만든 썸네일 경로를 기록한다 — 청소할 때 같이 지워지게 */
export async function setThumbUrl(url: string, thumbUrl: string) {
  const { affectedRows } = await execute('UPDATE uploads SET thumb_url = ? WHERE url = ?', [thumbUrl, url]);
  return affectedRows;
}

/**
 * 글에 실제로 쓰인 이미지를 그 글에 연결한다.
 *
 * 본문에서 빠진 이미지는 연결되지 않으므로 나중에 청소 대상이 된다.
 */
export async function linkUploadsToPost(postId: number, urls: string[]) {
  if (urls.length === 0) return 0;
  const marks = urls.map(() => '?').join(',');
  const { affectedRows } = await execute(`UPDATE uploads SET post_id = ? WHERE url IN (${marks})`, [postId, ...urls]);
  return affectedRows;
}

/**
 * 글 수정 시 이미지 연결을 다시 맞춘다.
 *
 * 본문에서 빠진 이미지는 연결을 끊어 청소 대상으로 돌리고, 새로 들어온 이미지는 묶는다.
 * 이게 없으면 수정으로 뺀 이미지가 post_id 를 그대로 달고 있어서 영영 지워지지 않는다.
 */
export async function relinkUploadsToPost(postId: number, urls: string[]) {
  if (urls.length === 0) {
    const { affectedRows } = await execute('UPDATE uploads SET post_id = NULL WHERE post_id = ?', [postId]);
    return { linked: 0, unlinked: affectedRows };
  }

  const marks = urls.map(() => '?').join(',');
  const { affectedRows: unlinked } = await execute(
    `UPDATE uploads SET post_id = NULL WHERE post_id = ? AND url NOT IN (${marks})`,
    [postId, ...urls],
  );
  const { affectedRows: linked } = await execute(`UPDATE uploads SET post_id = ? WHERE url IN (${marks})`, [
    postId,
    ...urls,
  ]);
  return { linked, unlinked };
}

/** 글이 지워지면 그 글의 이미지도 청소 대상으로 돌린다 */
export async function unlinkUploadsOfPost(postId: number) {
  const { affectedRows } = await execute('UPDATE uploads SET post_id = NULL WHERE post_id = ?', [postId]);
  return affectedRows;
}

/**
 * 운영진이 지운 지 한 달 넘은 글의 사진을 놓아준다 — 그 뒤 뒷정리가 파일을 지운다.
 * 바로 놓으면 글을 되살려도 사진이 깨져 있다.
 */
export async function releaseDeletedPosts(days = 30) {
  const { affectedRows } = await execute(
    `UPDATE uploads u JOIN posts p ON p.id = u.post_id SET u.post_id = NULL
      WHERE p.deleted_at < NOW() - INTERVAL ? DAY`,
    [days],
  );
  return affectedRows;
}

/* ── 글이 아닌 콘텐츠(기사·기종) ───────────────────── */

/**
 * 기사·기종이 쓰는 이미지를 그 콘텐츠에 묶는다. `owner` 는 'news:9' / 'spec:3'.
 *
 * **이게 없으면 사진이 24시간 뒤에 지워진다** — 뒷정리는 "아무 데도 안 쓰인 업로드"를
 * 지우는데, 기사 사진은 글(posts)이 아니라 post_id 가 영영 NULL 이기 때문이다.
 * post_id 를 쓰지 않는 건 그 칸에 posts FK 가 걸려 있어서다.
 *
 * ⚠️ urls 는 **저장형(도메인 없는 경로)** 이어야 한다. uploads.url 과 문자열로 맞춰보는
 * 조인이라, 전체 주소를 넘기면 하나도 안 맞고 사진이 조용히 지워진다.
 */
export async function linkUploadsToOwner(owner: string, urls: string[]) {
  if (urls.length === 0) {
    const { affectedRows } = await execute('UPDATE uploads SET owner = NULL WHERE owner = ?', [owner]);
    return { linked: 0, unlinked: affectedRows };
  }

  const marks = urls.map(() => '?').join(',');
  // 빠진 사진은 연결을 끊어 청소 대상으로 돌린다 — 안 그러면 영영 안 지워진다
  const { affectedRows: unlinked } = await execute(
    `UPDATE uploads SET owner = NULL WHERE owner = ? AND url NOT IN (${marks})`,
    [owner, ...urls],
  );
  const { affectedRows: linked } = await execute(`UPDATE uploads SET owner = ? WHERE url IN (${marks})`, [
    owner,
    ...urls,
  ]);
  return { linked, unlinked };
}

/** 콘텐츠가 지워지면 그 사진도 청소 대상으로 돌린다 */
export async function unlinkUploadsOfOwner(owner: string) {
  const { affectedRows } = await execute('UPDATE uploads SET owner = NULL WHERE owner = ?', [owner]);
  return affectedRows;
}

interface OrphanRow extends RowDataPacket {
  id: number;
  url: string;
  thumb_url: string | null;
  size: number;
}

export interface Orphan {
  id: number;
  /** 지워야 할 모든 파생본 주소 */
  urls: string[];
  size: number;
}

/**
 * 아무 데도 안 쓰인 채 일정 시간이 지난 업로드.
 *
 * 유예를 두는 이유 — 지금 글을 쓰는 중인 사람의 이미지를 지우면 안 된다.
 * post_id(글)와 owner(기사·기종)를 **둘 다** 봐야 한다. 하나만 보면 다른 쪽 사진이 지워진다.
 */
export async function findOrphans(olderThanHours: number): Promise<Orphan[]> {
  const rows = await query<OrphanRow>(
    `SELECT id, url, thumb_url, size
       FROM uploads
      WHERE post_id IS NULL AND owner IS NULL AND created_at < NOW() - INTERVAL ? HOUR
      ORDER BY created_at`,
    [olderThanHours],
  );

  return rows.map((r) => ({
    id: r.id,
    urls: [r.url, r.thumb_url].filter((v): v is string => Boolean(v)),
    size: Number(r.size),
  }));
}

export async function deleteUploadRecords(ids: number[]) {
  if (ids.length === 0) return 0;
  const marks = ids.map(() => '?').join(',');
  const { affectedRows } = await execute(`DELETE FROM uploads WHERE id IN (${marks})`, ids);
  return affectedRows;
}
