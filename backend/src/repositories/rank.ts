import { createHash, randomUUID } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { execute, query, withTransaction } from '../db/pool.js';
import type { RankJob, RankReport, RankTarget, RankPosition } from '../types.js';

function mobileName(report:RankReport|null|undefined) {
  const row=report?.rows.find(item=>item.device==='모바일' && 'page' in item);
  return row && 'page' in row ? row.mobileProfile : undefined;
}

export async function list(changesOnly:boolean) {
  return query<RankJob>(`SELECT id,url,keyword,created_at AS createdAt,finished_at AS finishedAt,report,
    CASE WHEN finished_at IS NOT NULL THEN 'done' WHEN lease_until>NOW() THEN 'running' ELSE 'waiting' END AS status
    FROM rank_jobs
    ${changesOnly ? "WHERE JSON_LENGTH(JSON_EXTRACT(report, '$.changes')) > 0" : ''}
    ORDER BY id DESC LIMIT 200`);
}

export async function listTargets() {
  return query<RankTarget>(`SELECT t.id,t.url,t.keyword,t.active,t.next_check_at AS nextCheckAt,
    t.check_count AS checkCount,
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

export async function listTargetChanges(id:number, device:'PC'|'모바일') {
  return query<RankJob>(`SELECT id,url,keyword,created_at AS createdAt,finished_at AS finishedAt,report,'done' AS status
    FROM rank_jobs WHERE target_id=? AND JSON_CONTAINS(JSON_EXTRACT(report, '$.changes'), JSON_OBJECT('device', ?))
    ORDER BY id DESC LIMIT 200`,[id,device]);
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

export function claim(deviceName:string, rotateMobile=false, previousMobileProfile?:string) {
  return withTransaction(async conn => {
    // 배정 요청을 직렬화한다. 실제 검사 중에는 DB 잠금을 유지하지 않는다.
    await conn.query('SELECT id FROM rank_targets ORDER BY id LIMIT 1 FOR UPDATE');
    const [running] = await conn.query<RowDataPacket[]>(`SELECT id FROM rank_jobs
      WHERE finished_at IS NULL AND lease_until>NOW() LIMIT 1`);
    if (running.length) return null;

    const [latest] = await conn.query<RowDataPacket[]>(`SELECT id,
      last_checked_at > DATE_SUB(NOW(), INTERVAL 5 SECOND) AS cooling
      FROM rank_targets WHERE last_checked_at IS NOT NULL
      ORDER BY last_checked_at DESC,id DESC LIMIT 1`);
    if (latest[0]?.cooling) return null;
    const cursor = latest[0]?.id ?? 0;

    // 만료된 작업은 기존 번호로 재배정한다. 일시중지한 대상은 제외한다.
    const [jobs] = await conn.query<RowDataPacket[]>(`SELECT j.id,j.url,j.keyword,j.target_id AS targetId
      FROM rank_jobs j LEFT JOIN rank_targets t ON t.id=j.target_id
      WHERE j.finished_at IS NULL AND (j.lease_until IS NULL OR j.lease_until<=NOW())
        AND (j.target_id IS NULL OR t.active=TRUE)
      ORDER BY j.id LIMIT 1 FOR UPDATE SKIP LOCKED`);
    const existingJob=jobs[0];
    let target:RowDataPacket|undefined;
    if (!existingJob) {
      // NULL은 배정 중이다. 이전 버전이 남긴 10분 예약 시각은 사용하지 않는다.
      const [targets] = await conn.query<RowDataPacket[]>(`SELECT id,url,keyword,last_report AS lastReport FROM rank_targets
        WHERE active=TRUE AND next_check_at IS NOT NULL
        ORDER BY (id<=?),id LIMIT 1 FOR UPDATE`,[cursor]);
      target=targets[0];
      if (!target) return null;
    } else if (rotateMobile && existingJob.targetId) {
      const [targets]=await conn.query<RowDataPacket[]>('SELECT last_report AS lastReport FROM rank_targets WHERE id=?',[existingJob.targetId]);
      target=targets[0];
    }
    if (rotateMobile && !previousMobileProfile) {
      const [recent]=await conn.query<RowDataPacket[]>(`SELECT last_report AS report FROM rank_targets
        WHERE last_checked_at IS NOT NULL ORDER BY last_checked_at DESC,id DESC LIMIT 1`);
      previousMobileProfile=mobileName(recent[0]?.report);
    }
    const lastName=mobileName(target?.lastReport);
    const [profiles] = await conn.query<RowDataPacket[]>(`SELECT device_name AS name, user_agent AS userAgent,
      viewport_width AS width, viewport_height AS height, device_scale_factor AS scale
      FROM rank_user_agents
      ${rotateMobile ? `WHERE user_agent NOT IN (
        SELECT user_agent FROM rank_user_agents WHERE device_name IN (?,?)
      ) ORDER BY RAND() LIMIT 1` : 'WHERE device_name=?'}`,
      rotateMobile?[previousMobileProfile??'',lastName??'']:[deviceName]);
    const mobileProfile = profiles[0];
    if (!mobileProfile) return { unavailableProfile:true } as const;
    let job=existingJob;
    if (!job && target) {
      const [insert]=await conn.execute<ResultSetHeader>(
        'INSERT INTO rank_jobs (url,keyword,target_id) VALUES (?,?,?)',[target.url,target.keyword,target.id]);
      await conn.execute('UPDATE rank_targets SET next_check_at=NULL WHERE id=?',[target.id]);
      job={id:insert.insertId,url:target.url,keyword:target.keyword} as RowDataPacket;
    }
    if (!job) return null;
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
      const [targets]=await conn.query<RowDataPacket[]>('SELECT baseline,last_report AS lastReport FROM rank_targets WHERE id=? FOR UPDATE',[job.targetId]);
      const target=targets[0];
      if (!target) throw new Error('순위 검사 추적 대상을 찾을 수 없습니다.');
      const baseline:Record<string,RankPosition>=target.baseline ?? {};
      const previous:RankReport|null=target.lastReport;
      let completedDevices=0;
      report.changes=[];
      for (const row of report.rows) {
        if (report.error || !('page' in row) || row.error) continue;
        completedDevices++;
        const previousRow=previous?.rows.find(r=>r.device===row.device && 'page' in r);
        const before=baseline[row.device] ??
          (previousRow && 'page' in previousRow && !previous?.error && !previousRow.error
            ? {page:previousRow.position===null ? null : previousRow.page,position:previousRow.position}
            : baseline[`${row.device}:${row.mobileProfile ?? ''}`] ??
              Object.entries(baseline).find(([key])=>key.startsWith(`${row.device}:`))?.[1]);
        const after={page:row.position===null ? null : row.page,position:row.position};
        if (before && (before.page!==after.page || before.position!==after.position)) {
          report.changes.push({device:row.device,mobileProfile:row.mobileProfile,before,after});
        }
        baseline[row.device]=after;
      }
      await conn.execute(`UPDATE rank_targets SET next_check_at=DATE_ADD(NOW(),INTERVAL 5 SECOND),
        baseline=?, last_checked_at=NOW(), last_report=?, check_count=COALESCE(check_count,0)+? WHERE id=?`,
        [JSON.stringify(baseline),JSON.stringify(report),Number(completedDevices===2),job.targetId]);
      if (!report.changes.length) {
        await conn.execute('DELETE FROM rank_jobs WHERE id=?',[id]);
        return true;
      }
    }
    await conn.execute('UPDATE rank_jobs SET report=?,finished_at=NOW(),lease_until=NULL WHERE id=?',[JSON.stringify(report),id]);
    return true;
  });
}
