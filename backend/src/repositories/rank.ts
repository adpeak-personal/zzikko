import { badRequest, notFound, HttpError } from '../lib/http.js';
import { createHash, randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { execute, query, withTransaction } from '../db/pool.js';
import type { RankJob, RankReport, RankTarget, RankPosition } from '../types.js';

export async function list(changesOnly:boolean) {
  return query<RankJob>(`SELECT id,url,keyword,created_at AS createdAt,finished_at AS finishedAt,report,
    CASE WHEN finished_at IS NOT NULL THEN 'done' WHEN lease_until>NOW() THEN 'running' ELSE 'waiting' END AS status
    FROM rank_jobs
    ${changesOnly ? "WHERE JSON_LENGTH(JSON_EXTRACT(report, '$.changes')) > 0" : ''}
    ORDER BY id DESC LIMIT 200`);
}

async function listTargets(conn:Conn) {
  const [targets]=await conn.query<RowDataPacket[]>(`SELECT t.id,t.url,t.keyword,t.active,t.next_check_at AS nextCheckAt,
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
  return targets as RankTarget[];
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

type Conn = import('mysql2/promise').PoolConnection;
type Device = 'PC'|'모바일';

// The singleton lock is held only while changing assignments, never during a search.
async function lockRound(conn:Conn) {
  const [rows]=await conn.query<RowDataPacket[]>(`SELECT round_no AS n, paused_reason AS reason,
    next_start>NOW() AS cooling FROM rank_rounds WHERE id=1 FOR UPDATE`);
  if (!rows[0]) throw new Error('순위 라운드 설정 누락');
  return rows[0];
}

async function fill(conn:Conn, n:number) {
  await conn.execute(`INSERT INTO rank_tasks(round_no,target_id,device)
    SELECT ?,t.id,d.device FROM rank_targets t
    CROSS JOIN (SELECT 'PC' AS device UNION ALL SELECT '모바일') d
    WHERE t.active=1 AND NOT EXISTS (SELECT 1 FROM rank_tasks a
      WHERE a.round_no=? AND a.target_id=t.id AND a.device=d.device)`,[n,n]);
}

export function overview() {
  return withTransaction(async conn=>{
    const current=await lockRound(conn);
    const targets=await listTargets(conn);
    const [tasks]=await conn.query<RowDataPacket[]>(`SELECT a.id,a.target_id AS targetId,a.device,
      IF(a.state='RUNNING' AND a.lease_until<=NOW(),'READY',a.state) AS state,
      a.worker,a.last_error AS error,a.finished_at AS finishedAt,
      (SELECT COUNT(*) FROM rank_tasks h WHERE h.target_id=a.target_id
        AND h.device=a.device AND h.state='DONE') AS completed
      FROM rank_tasks a WHERE a.round_no=?`,[current.n]);
    return {targets,round:current.n,paused:current.reason,tasks};
  });
}

export async function resume() {
  await execute('UPDATE rank_rounds SET paused_reason=NULL WHERE id=1');
}

export function claim(worker:string, deviceName?:string, continuation?:{round:number; device:Device}, requestId?:string) {
  return withTransaction(async conn=>{
    const current=await lockRound(conn);
    if (requestId) {
      const [receipts]=await conn.query<RowDataPacket[]>(
        "SELECT response FROM rank_runner_receipts WHERE kind='claim' AND request_key=?",[requestId]);
      const receipt=receipts[0]?.response;
      if (receipt) {
        const [tasks]=await conn.query<RowDataPacket[]>(`SELECT id FROM rank_tasks
          WHERE id=? AND token=? AND worker=? AND state='RUNNING' AND lease_until>NOW()`,
          [receipt.item.id,receipt.item.token,worker]);
        if (!tasks[0]) throw badRequest('이 배정 요청의 작업이 만료됐거나 이미 끝났습니다.');
        return receipt;
      }
    }
    if (current.reason) return {item:null,paused:current.reason};
    let n:number=current.n;
    // 같은 브라우저에서 다음 라운드나 다른 기기 작업을 가져가지 않는다.
    if (continuation && continuation.round!==n) return {item:null};
    await fill(conn,n);
    // Inactive targets stop after their current lease. Expired leases cannot submit results.
    await conn.execute(`UPDATE rank_tasks SET state='READY',token=NULL,lease_until=NULL,worker=NULL
      WHERE round_no=? AND state='RUNNING' AND lease_until<=NOW()`,[n]);
    const [counts]=await conn.query<RowDataPacket[]>(`SELECT COUNT(*) AS total,
      SUM(a.state IN ('READY','RUNNING')) AS pending
      FROM rank_tasks a JOIN rank_targets t ON t.id=a.target_id
      WHERE a.round_no=? AND (t.active OR a.state='RUNNING')`,[n]);
    if (!Number(counts[0]?.total)) return {item:null};
    if (!Number(counts[0]?.pending)) {
      if (continuation || current.cooling) return {item:null};
      await conn.execute('UPDATE rank_rounds SET round_no=round_no+1,next_start=NULL WHERE id=1');
      await fill(conn,++n);
    }
    const [rows]=await conn.query<RowDataPacket[]>(`SELECT a.id,a.device,t.url,t.keyword
      FROM rank_tasks a JOIN rank_targets t ON t.id=a.target_id
      WHERE a.round_no=? AND a.state='READY' AND t.active
      AND (? IS NULL OR a.device=?)
      AND NOT EXISTS (SELECT 1 FROM rank_jobs j WHERE j.target_id=t.id
        AND j.finished_at IS NULL AND j.lease_until>NOW())
      ORDER BY RAND() LIMIT 1 FOR UPDATE`,[n,continuation?.device??null,continuation?.device??null]);
    const task=rows[0];
    if (!task) return {item:null};
    let mobileProfile;
    if (task.device==='모바일') {
      const [profiles]=await conn.query<RowDataPacket[]>(`SELECT device_name AS name,user_agent AS userAgent,
        viewport_width AS width,viewport_height AS height,device_scale_factor AS scale
        FROM rank_user_agents WHERE (? IS NULL OR device_name=?) ORDER BY RAND() LIMIT 1`,[deviceName??null,deviceName??null]);
      mobileProfile=profiles[0];
      if (!mobileProfile) throw badRequest('등록된 모바일 기기를 확인하세요.');
    }
    const token=randomUUID();
    await conn.execute(`UPDATE rank_tasks SET token=?,worker=?,state='RUNNING',
      lease_until=DATE_ADD(NOW(),INTERVAL 2 MINUTE) WHERE id=?`,[token,worker,task.id]);
    const response={item:{...task,token,round:n,mobileProfile}};
    if (requestId) {
      await conn.execute("INSERT INTO rank_runner_receipts (kind,request_key,response) VALUES ('claim',?,?)",
        [requestId,JSON.stringify(response)]);
    }
    return response;
  },'READ COMMITTED');
}

export async function heartbeat(id:number,token:string) {
  const r=await execute(`UPDATE rank_tasks SET lease_until=DATE_ADD(NOW(),INTERVAL 2 MINUTE)
    WHERE id=? AND token=? AND state='RUNNING' AND lease_until>NOW()`,[id,token]);
  return r.affectedRows===1;
}

export function finishTask(id:number,token:string,report:RankReport,limited:boolean,cancelled:boolean) {
  return withTransaction(async conn=>{
    await lockRound(conn);
    const [receipts]=await conn.query<RowDataPacket[]>(
      "SELECT response FROM rank_runner_receipts WHERE kind='result' AND request_key=?",[token]);
    if (receipts[0]) return receipts[0].response.id===id;
    const [rows]=await conn.query<RowDataPacket[]>(`SELECT target_id AS targetId,device,round_no AS n,attempts
      FROM rank_tasks WHERE id=? AND token=? AND state='RUNNING' AND lease_until>NOW() FOR UPDATE`,[id,token]);
    const task=rows[0];
    if (!task) return false;
    const row=report.rows[0];
    if (report.rows.length>1 || (row && row.device!==task.device)) return false;
    const error=report.error || (row && 'page' in row ? row.error : '결과 누락');
    let state='DONE';
    if (limited || cancelled || error) {
      if (limited) await conn.execute('UPDATE rank_rounds SET paused_reason=? WHERE id=1',
        [error || '검색 서비스 접근 제한']);
      state=limited || cancelled || task.attempts<1 ? 'READY':'FAILED';
    }
    await conn.execute(`UPDATE rank_tasks SET state=?,lease_until=NULL,token=NULL,last_error=?,
      attempts=attempts+?,finished_at=IF(?='READY',NULL,NOW()) WHERE id=?`,
      [state,error||null,Number(!limited&&!cancelled),state,id]);
    await conn.execute("INSERT INTO rank_runner_receipts (kind,request_key,response) VALUES ('result',?,?)",
      [token,JSON.stringify({id})]);
    if (state==='READY') return true;
    await conn.execute('UPDATE rank_rounds SET next_start=DATE_ADD(NOW(),INTERVAL 5 SECOND) WHERE id=1');
    if (state==='FAILED') return true;
    const [targets]=await conn.query<RowDataPacket[]>(`SELECT url,keyword,baseline,last_report AS lastReport
      FROM rank_targets WHERE id=? FOR UPDATE`,[task.targetId]);
    const target=targets[0]!;
    if (row && 'page' in row && row.position===null) delete row.linkCheck;
    if (row?.linkCheck) {
      await conn.execute('UPDATE rank_tasks SET link_check=? WHERE id=?',[JSON.stringify(row.linkCheck),id]);
    }
    const baseline=compare(target,report);
    const previous:RankReport|null=target.lastReport;
    const other=(r:{device:Device})=>r.device!==task.device;
    const merged={error:'',rows:[...previous?.rows.filter(other)??[],...report.rows],
      changes:[...previous?.changes?.filter(other)??[],...report.changes??[]]};
    const [pair]=await conn.query<RowDataPacket[]>(`SELECT COUNT(*) AS cnt FROM rank_tasks
      WHERE round_no=? AND target_id=? AND state='DONE'`,[task.n,task.targetId]);
    await conn.execute(`UPDATE rank_targets SET baseline=?,last_report=?,last_checked_at=NOW(),
      check_count=check_count+?,next_check_at=DATE_ADD(NOW(),INTERVAL 5 SECOND) WHERE id=?`,
      [JSON.stringify(baseline),JSON.stringify(merged),Number(Number(pair[0]?.cnt)===2),task.targetId]);
    if (report.changes?.length) await conn.execute(`INSERT INTO rank_jobs
      (url,keyword,target_id,finished_at,report) VALUES (?,?,?,NOW(),?)`,
      [target.url,target.keyword,task.targetId,JSON.stringify(report)]);
    return true;
  },'READ COMMITTED');
}

function compare(target:RowDataPacket,report:RankReport) {
  const baseline:Record<string,RankPosition>=target.baseline ?? {};
  const previous:RankReport|null=target.lastReport;
  report.changes=[];
  for (const row of report.rows) {
    if (report.error || !('page' in row) || row.error) continue;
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
  return baseline;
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
      const baseline=compare(target,report);
      const completedDevices=report.rows.filter(r=>!report.error && 'page' in r && !r.error).length;
      await conn.execute(`UPDATE rank_targets SET next_check_at=DATE_ADD(NOW(),INTERVAL 5 SECOND),
        baseline=?, last_checked_at=NOW(), last_report=?, check_count=COALESCE(check_count,0)+? WHERE id=?`,
        [JSON.stringify(baseline),JSON.stringify(report),Number(completedDevices===2),job.targetId]);
      if (!report.changes?.length) {
        await conn.execute('DELETE FROM rank_jobs WHERE id=?',[id]);
        return true;
      }
    }
    await conn.execute('UPDATE rank_jobs SET report=?,finished_at=NOW(),lease_until=NULL WHERE id=?',[JSON.stringify(report),id]);
    return true;
  });
}

// 다운로드는 한 시점의 스냅샷을 사용한다. 토큰과 세션 정보는 조회하지 않는다.
export function archive(id?:number) {
  return withTransaction(async conn=>{
    const args=id===undefined?[]:[id];
    const [targets]=await conn.query<RowDataPacket[]>(`SELECT t.id,t.keyword,t.url,t.active,t.check_count AS checkCount,
      COALESCE(t.last_checked_at,h.finished_at) AS lastCheckedAt,COALESCE(t.last_report,h.report) AS report
      FROM rank_targets t LEFT JOIN rank_jobs h ON h.id=(SELECT id FROM rank_jobs WHERE target_id=t.id
        AND finished_at IS NOT NULL AND t.last_checked_at IS NULL ORDER BY id DESC LIMIT 1)
      ${id===undefined?'':'WHERE t.id=?'} ORDER BY t.id`,args);
    if (id!==undefined && !targets.length) throw notFound('추적 대상');
    const [jobs]=await conn.query<RowDataPacket[]>(`SELECT target_id AS targetId,finished_at AS finishedAt,report
      FROM rank_jobs WHERE finished_at IS NOT NULL AND target_id IS NOT NULL
      ${id===undefined?'':'AND target_id=?'} ORDER BY target_id,finished_at DESC,id DESC`,args);
    const [tasks]=await conn.query<RowDataPacket[]>(`SELECT target_id AS targetId,round_no AS roundNo,device,
      IF(state='RUNNING' AND lease_until<=NOW(),'READY',state) AS state,
      finished_at AS finishedAt,last_error AS error,link_check AS linkCheck FROM rank_tasks
      ${id===undefined?'':'WHERE target_id=?'} ORDER BY target_id,round_no DESC,device`,args);
    return {targets:targets as RankTarget[],jobs,tasks};
  });
}

export function removeTarget(id:number) {
  return withTransaction(async conn=>{
    await lockRound(conn);
    const [existing]=await conn.query<RowDataPacket[]>('SELECT id FROM rank_targets WHERE id=? FOR UPDATE',[id]);
    if (!existing.length) throw notFound('추적 대상');
    for (const table of ['rank_jobs','rank_tasks']) {
      const [live]=await conn.query<RowDataPacket[]>(`SELECT id FROM ${table}
        WHERE target_id=? AND finished_at IS NULL AND lease_until>NOW() LIMIT 1 FOR UPDATE`,[id]);
      if (live.length) throw new HttpError(409,'진행 중인 검사가 끝난 뒤 삭제하세요.');
    }
    await conn.execute(`DELETE receipt FROM rank_runner_receipts receipt
      JOIN rank_tasks task ON task.id=CASE WHEN receipt.kind='claim'
        THEN JSON_UNQUOTE(JSON_EXTRACT(receipt.response,'$.item.id'))
        ELSE JSON_UNQUOTE(JSON_EXTRACT(receipt.response,'$.id')) END
      WHERE task.target_id=?`,[id]);
    await conn.execute('DELETE FROM rank_tasks WHERE target_id=?',[id]);
    await conn.execute('DELETE FROM rank_jobs WHERE target_id=?',[id]);
    await conn.execute('DELETE FROM rank_targets WHERE id=?',[id]);
  },'READ COMMITTED');
}
