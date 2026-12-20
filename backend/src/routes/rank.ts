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
  device:z.enum(['PC','모바일']), mode:z.enum(['통합검색','더보기']),
  rank:z.string().min(1).max(60), count:z.number().int().min(0).max(1000), link:z.string().max(8192)
});
const result=z.object({
  token:z.uuid(),
  report:z.object({rows:z.array(row).max(4),error:z.string().max(200)})
    .refine(r=>(r.error || r.rows.length===4) && new Set(r.rows.map(x=>x.device+x.mode)).size===r.rows.length)
});

export default async function rankRoutes(app:FastifyInstance) {
  app.addHook('preHandler',requireAdmin);
  app.get('/admin/rank',async (_,reply)=>{
    reply.header('Cache-Control','no-store');
    return {items:await jobs.list()};
  });
  app.post('/admin/rank',async request=>{
    const {url,keyword}=parse(target,request.body);
    return jobs.enqueue(url,keyword);
  });
  app.post('/admin/rank/runner/claim',async ()=>({item:await jobs.claim()}));
  app.post('/admin/rank/runner/:id/result',async request=>{
    const {id}=parse(z.object({id:z.coerce.number().int().positive()}),request.params);
    const {token,report}=parse(result,request.body);
    if (!await jobs.finish(id,token,report)) throw badRequest('작업이 만료됐거나 이미 처리됐습니다.');
    return {ok:true};
  });
}
