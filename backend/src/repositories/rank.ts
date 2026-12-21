import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { execute, query, withTransaction } from '../db/pool.js';
import type { RankJob, RankReport } from '../types.js';

export async function list() {
  return query<RankJob>(`SELECT id,url,keyword,created_at AS createdAt,finished_at AS finishedAt,report,
    CASE WHEN finished_at IS NOT NULL THEN 'done' WHEN lease_until>NOW() THEN 'running' ELSE 'waiting' END AS status
    FROM rank_jobs ORDER BY id DESC LIMIT 200`);
}

export async function enqueue(url:string, keyword:string) {
  return { id:(await execute('INSERT INTO rank_jobs (url,keyword) VALUES (?,?)',[url,keyword])).insertId };
}

export function claim(deviceName:string) {
  return withTransaction(async conn => {
    const [jobs] = await conn.query<RowDataPacket[]>(`SELECT id,url,keyword FROM rank_jobs
      WHERE finished_at IS NULL AND (lease_until IS NULL OR lease_until<=NOW())
      ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
    const job=jobs[0];
    if (!job) return null;
    const [profiles] = await conn.query<RowDataPacket[]>(`SELECT device_name AS name, user_agent AS userAgent,
      viewport_width AS width, viewport_height AS height, device_scale_factor AS scale
      FROM rank_user_agents WHERE device_name=?`,[deviceName]);
    const mobileProfile = profiles[0];
    if (!mobileProfile) return { unavailableProfile:true } as const;
    const token=randomUUID();
    await conn.execute('UPDATE rank_jobs SET claim_token=?, lease_until=DATE_ADD(NOW(),INTERVAL 15 MINUTE) WHERE id=?',[token,job.id]);
    return {...job,token,mobileProfile};
  });
}

export async function finish(id:number, token:string, report:RankReport) {
  const result=await execute(`UPDATE rank_jobs SET report=?,finished_at=NOW(),lease_until=NULL
    WHERE id=? AND claim_token=? AND finished_at IS NULL AND lease_until>NOW()`,[JSON.stringify(report),id,token]);
  return result.affectedRows===1;
}
