import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin } from '../lib/auth.js';
import { badRequest, parse } from '../lib/http.js';
import * as jobs from '../repositories/rank.js';

const target=z.object({
  url:z.string().trim().min(1).max(2048).transform(s=>s.includes('://')?s:'https://'+s)
    .refine(s=>{
      try {
        const u=new URL(s);
        return s.length<=2048 && ['https:','http:'].includes(u.protocol) && !u.username && !u.password && u.hostname.includes('.') && !/\s/.test(s);
      } catch { return false; }
    },'사이트 주소를 확인하세요.'),
  keyword:z.string().trim().min(1).max(160),
});
const row=z.object({
  device:z.enum(['PC','모바일']),
  mobileProfile:z.string().max(100).optional(),
  page:z.number().int().min(1).max(50),
  position:z.number().int().positive().nullable(),
  count:z.number().int().min(0).max(10000),
  link:z.string().max(8192),
  linkCheck:z.object({
    status:z.enum(['ok','deleted','private','login','missing','blocked','timeout','failed','unknown']),
    httpStatus:z.number().int().min(100).max(599).optional(),
  }).optional(),
  error:z.string().max(200),
}).refine(r=>r.position===null || (!r.error && r.position<=r.count));
const result=z.object({
  token:z.uuid(),
  report:z.object({rows:z.array(row).max(2),error:z.string().max(200)})
    .refine(r=>(r.error || r.rows.length===2) && new Set(r.rows.map(x=>x.device)).size===r.rows.length)
});

export default async function rankRoutes(app:FastifyInstance) {
  app.addHook('preHandler',requireAdmin);
  app.get('/admin/rank',async (request,reply)=>{
    reply.header('Cache-Control','no-store');
    const query=parse(z.object({changes:z.literal('1').optional(),targetsOnly:z.literal('1').optional()}),request.query);
    const [items,overview]=await Promise.all([query.targetsOnly ? [] : jobs.list(query.changes==='1'),jobs.overview()]);
    return {items,...overview};
  });
  app.get('/admin/rank/targets/:id/history',async (request,reply)=>{
    reply.header('Cache-Control','no-store');
    const {id}=parse(z.object({id:z.coerce.number().int().positive()}),request.params);
    const {device}=parse(z.object({device:z.enum(['PC','모바일'])}),request.query);
    return {items:await jobs.listTargetChanges(id,device)};
  });
  app.get('/admin/rank/export',async (request,reply)=>{
    const {id}=parse(z.object({id:z.coerce.number().int().positive().optional()}),request.query);
    const {rankWorkbook}=await import('../lib/rankWorkbook.js');
    const file=await rankWorkbook(await jobs.archive(id));
    return reply.header('Cache-Control','no-store')
      .header('Content-Disposition',`attachment; filename="rank-${id??'all'}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(file);
  });
  app.delete('/admin/rank/targets/:id',async request=>{
    const {id}=parse(z.object({id:z.coerce.number().int().positive()}),request.params);
    await jobs.removeTarget(id);
    return {ok:true};
  });
  app.patch('/admin/rank/targets/:id',async request=>{
    const {id}=parse(z.object({id:z.coerce.number().int().positive()}),request.params);
    const {active}=parse(z.object({active:z.boolean()}),request.body);
    if (!await jobs.setTracking(id,active)) throw badRequest('등록된 검사 대상이 아닙니다.');
    return {ok:true};
  });
  app.post('/admin/rank',async request=>{
    const {url,keyword}=parse(target,request.body);
    return jobs.enqueue(url,keyword);
  });
  app.post('/admin/rank/resume',async()=>{
    await jobs.resume();
    return {ok:true};
  });
  app.post('/admin/rank/runner/claim',async()=>{
    throw badRequest('기기별 검사 작업기로 업데이트하세요.');
  });
  app.post('/admin/rank/runner/v2/claim',async request=>{
    const {worker,deviceName,continuation,requestId}=parse(z.object({
      worker:z.string().trim().min(1).max(80),
      deviceName:z.string().trim().min(1).max(100).optional(),
      continuation:z.object({
        round:z.number().int().positive(),
        device:z.enum(['PC','모바일'])
      }).optional(),
      requestId:z.uuid().optional(),
    }),request.body);
    return {...await jobs.claim(worker,deviceName,continuation,requestId),supportsBatch:true};
  });
  const taskId=z.object({id:z.coerce.number().int().positive()});
  app.post('/admin/rank/runner/v2/:id/heartbeat',async request=>{
    const {id}=parse(taskId,request.params);
    const {token}=parse(z.object({token:z.uuid()}),request.body);
    return {ok:await jobs.heartbeat(id,token)};
  });
  app.post('/admin/rank/runner/v2/:id/result',async request=>{
    const {id}=parse(taskId,request.params);
    const {token,report,limited,cancelled}=parse(z.object({
      token:z.uuid(),limited:z.boolean().default(false),cancelled:z.boolean().default(false),
      report:z.object({rows:z.array(row).max(1),error:z.string().max(200)})
        .refine(r=>!!r.error || r.rows.length===1)
    }),request.body);
    if (!await jobs.finishTask(id,token,report,limited,cancelled)) throw badRequest('기기 불일치 또는 만료된 작업입니다.');
    return {ok:true};
  });
  app.post('/admin/rank/runner/:id/result',async request=>{
    const {id}=parse(z.object({id:z.coerce.number().int().positive()}),request.params);
    const {token,report}=parse(result,request.body);
    if (!await jobs.finish(id,token,report)) throw badRequest('작업이 만료됐거나 이미 처리됐습니다.');
    return {ok:true};
  });
}
