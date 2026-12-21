import { createHash, randomUUID } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { execute, query, withTransaction } from '../db/pool.js';
import type { RankJob, RankReport, RankTarget, RankPosition } from '../types.js';

export async function list(changesOnly:boolean) {
  return query<RankJob>(`SELECT id,url,keyword,created_at AS createdAt,finished_at AS finishedAt,report,
    CASE WHEN finished_at IS NOT NULL THEN 'done' WHEN lease_until>NOW() THEN 'running' ELSE 'waiting' END AS status
    FROM rank_jobs
    ${changesOnly ? "WHERE JSON_LENGTH(JSON_EXTRACT(report, '$.changes')) > 0" : ''}
    ORDER BY id DESC LIMIT 200`);
}

export async function listTargets() {
  return query<RankTarget>(`SELECT t.id,t.url,t.keyword,t.active,t.next_check_at AS nextCheckAt,
    COALESCE(t.last_checked_at,h.finished_at) AS lastCheckedAt,
    COALESCE(t.last_report,h.report) AS report,
    CASE WHEN j.lease_until>NOW() THEN 'running'
      WHEN j.id IS NOT NULL OR COALESCE(t.last_checked_at,h.finished_at) IS NULL OR t.next_check_at<=NOW() THEN 'waiting'
      ELSE 'done' END AS status
    FROM rank_targets t
    LEFT JOIN rank_jobs j ON j.id=(SELECT id FROM rank_jobs WHERE target_id=t.id AND finished_at IS NULL ORDER BY id DESC LIMIT 1)
    LEFT JOIN rank_jobs h ON h.id=(SELECT id FROM rank_jobs WHERE target_id=t.id AND finished_at IS NOT NULL
      AND t.last_checked_at IS NULL ORDER BY id DESC LIMIT 1)
    ORDER BY t.id`);
}

export async function enqueue(url:string, keyword:string) {
  const fingerprint=createHash('sha256').update(JSON.stringify([url,keyword])).digest('hex');
  const result=await execute(`INSERT INTO rank_targets (fingerprint,url,keyword) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id), active=TRUE,
      next_check_at=IF(next_check_at IS NULL,NULL,NOW())`,[fingerprint,url,keyword]);
  return { id:result.insertId };
}

export async function setTracking(id:number, active:boolean) {
  const result=await execute(`UPDATE rank_targets
    SET next_check_at=IF(? AND NOT active AND next_check_at IS NOT NULL,NOW(),next_check_at), active=?
    WHERE id=?`,[active,active,id]);
  return result.affectedRows===1;
}

export function claim(deviceName:string) {
  return withTransaction(async conn => {
    const [profiles] = await conn.query<RowDataPacket[]>(`SELECT device_name AS name, user_agent AS userAgent,
      viewport_width AS width, viewport_height AS height, device_scale_factor AS scale
      FROM rank_user_agents WHERE device_name=?`,[deviceName]);
    const mobileProfile = profiles[0];
    if (!mobileProfile) return { unavailableProfile:true } as const;
    const [jobs] = await conn.query<RowDataPacket[]>(`SELECT id,url,keyword FROM rank_jobs
      WHERE finished_at IS NULL AND (lease_until IS NULL OR lease_until<=NOW())
      ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
    let job=jobs[0];
    if (!job) {
      const [targets] = await conn.query<RowDataPacket[]>(`SELECT id,url,keyword FROM rank_targets
        WHERE active=TRUE AND next_check_at<=NOW()
        ORDER BY next_check_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`);
      const target=targets[0];
      if (!target) return null;
      const [insert]=await conn.execute<ResultSetHeader>(
        'INSERT INTO rank_jobs (url,keyword,target_id) VALUES (?,?,?)',[target.url,target.keyword,target.id]);
      await conn.execute('UPDATE rank_targets SET next_check_at=NULL WHERE id=?',[target.id]);
      job={id:insert.insertId,url:target.url,keyword:target.keyword} as RowDataPacket;
    }
    const token=randomUUID();
    await conn.execute('UPDATE rank_jobs SET claim_token=?, lease_until=DATE_ADD(NOW(),INTERVAL 15 MINUTE) WHERE id=?',[token,job.id]);
    return {...job,token,mobileProfile};
  }, 'READ COMMITTED');
}

export async function finish(id:number, token:string, report:RankReport) {
  return withTransaction(async conn => {
    const [jobs]=await conn.query<RowDataPacket[]>(`SELECT target_id AS targetId FROM rank_jobs
      WHERE id=? AND claim_token=? AND finished_at IS NULL AND lease_until>NOW() FOR UPDATE`,[id,token]);
    const job=jobs[0];
    if (!job) return false;
    if (job.targetId) {
      const [targets]=await conn.query<RowDataPacket[]>('SELECT baseline FROM rank_targets WHERE id=? FOR UPDATE',[job.targetId]);
      const target=targets[0];
      if (!target) throw new Error('순위 검사 추적 대상을 찾을 수 없습니다.');
      const baseline:Record<string,RankPosition>=target.baseline ?? {};
      report.changes=[];
      for (const row of report.rows) {
        if (report.error || !('page' in row) || row.error) continue;
        const key=`${row.device}:${row.mobileProfile ?? ''}`;
        const before=baseline[key];
        const after={page:row.position===null ? null : row.page,position:row.position};
        if (before && (before.page!==after.page || before.position!==after.position)) {
          report.changes.push({device:row.device,mobileProfile:row.mobileProfile,before,after});
        }
        baseline[key]=after;
      }
      await conn.execute(`UPDATE rank_targets SET next_check_at=DATE_ADD(NOW(),INTERVAL 10 MINUTE),
        baseline=?, last_checked_at=NOW(), last_report=? WHERE id=?`,
        [JSON.stringify(baseline),JSON.stringify(report),job.targetId]);
      if (!report.changes.length) {
        await conn.execute('DELETE FROM rank_jobs WHERE id=?',[id]);
        return true;
      }
    }
    await conn.execute('UPDATE rank_jobs SET report=?,finished_at=NOW(),lease_until=NULL WHERE id=?',[JSON.stringify(report),id]);
    return true;
  });
}
