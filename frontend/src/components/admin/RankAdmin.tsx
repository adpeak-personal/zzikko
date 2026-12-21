'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { apiFetch } from '@/lib/api';
import type { RankJob, RankPosition, RankTarget } from '@/lib/types';

const base='/admin/rank';
const columns=['PC','모바일'] as const;

function formatPosition(rank:RankPosition) {
  return rank.position===null?'미발견':`${rank.page}페이지 / ${rank.position}번째`;
}

export default function RankAdmin(){
  const [jobs,setJobs]=useState<RankJob[]>([]);
  const [targets,setTargets]=useState<RankTarget[]>([]);
  const [changesOnly,setChangesOnly]=useState(false);
  const [error,setError]=useState('');
  const [warning,setWarning]=useState('');
  const [busy,setBusy]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const serial=useRef(0);
  const refresh=useCallback(async()=>{
    const n=++serial.current;
    try{
      const data=await apiFetch<{items:RankJob[];targets:RankTarget[]}>(changesOnly?`${base}?changes=1`:base);
      if(n===serial.current){setJobs(data.items);setTargets(data.targets);setWarning('');setLoaded(true);}
    }catch(e){if(n===serial.current)setWarning(e instanceof Error?e.message:'조회 실패');}
  },[changesOnly]);
  useEffect(()=>{
    const first=setTimeout(refresh,0);
    const timer=setInterval(()=>{if(!document.hidden)void refresh();},10000);
    return ()=>{clearTimeout(first);clearInterval(timer);};
  },[refresh]);
  async function add(url:string,keyword:string){
    setBusy(true);setError('');
    try{
      await apiFetch(base,{method:'POST',body:JSON.stringify({url,keyword})});
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'등록 실패');}
    finally{setBusy(false);}
  }
  async function setActive(target:RankTarget){
    setBusy(true);setError('');
    try{
      await apiFetch(`${base}/targets/${target.id}`,{method:'PATCH',body:JSON.stringify({active:!target.active})});
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'추적 상태 변경 실패');}
    finally{setBusy(false);}
  }
  return <div className="space-y-5 text-sm">
    <div><h1 className="text-xl font-bold">네이버 순위</h1>
      <p className="mt-2 text-gray-600">추적 중인 대상을 프로그램이 순서대로 검사합니다. 각 대상은 직전 검사 완료 10분 뒤부터 다시 검사할 수 있습니다.</p></div>
    <form className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-5"
      onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void add(String(data.get('url')),String(data.get('keyword')));}}>
      <label className="min-w-48 flex-1 font-medium">사이트 주소
        <input className="mt-2 block w-full rounded-lg border border-gray-300 p-2.5" required name="url" maxLength={2048} placeholder="zzikko.co.kr 또는 상세 URL"/></label>
      <label className="min-w-48 flex-1 font-medium">검색 키워드
        <input className="mt-2 block w-full rounded-lg border border-gray-300 p-2.5" required name="keyword" maxLength={160} placeholder="인천 휴대폰 성지"/></label>
      <button disabled={busy} className="rounded-lg bg-zz-600 px-5 py-2.5 font-bold text-white disabled:opacity-50">추적 등록</button>
    </form>
    {(error||warning)&&<p role="alert" className="text-red-700">{error||warning}</p>}
    <section className="rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="font-bold">추적 대상</h2>
      {targets.length===0&&loaded&&<p className="mt-3 text-gray-500">등록된 추적 대상이 없습니다.</p>}
      {targets.map(t=><div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 py-3 last:border-b-0">
        <div className="min-w-0"><strong>{t.keyword}</strong><div className="break-all text-xs text-gray-600">{t.url}</div></div>
        <div className="flex flex-wrap items-center gap-3">
          <span>{t.status==='running'?(t.active?'검사 중':'현재 검사 후 일시중지'):!t.active?'일시중지':t.status==='waiting'?'대기':'다음 검사 대기'}</span>
          {!!t.active&&t.nextCheckAt&&<span className="text-xs text-gray-500">{t.nextCheckAt}</span>}
          <button type="button" disabled={busy} className="text-zz-700" onClick={()=>setActive(t)}>{t.active?'일시중지':'추적 재개'}</button>
        </div>
      </div>)}
    </section>
    <div className="flex flex-wrap justify-between gap-3">
      <h2 className="font-bold">{changesOnly?'순위 변동 기록':'검사 기록'} · 최근 200건</h2>
      <div className="flex gap-3">
        <label><input type="checkbox" className="mr-1" checked={changesOnly} onChange={e=>setChangesOnly(e.target.checked)}/>변동만 보기</label>
        <button onClick={refresh}>새로고침 ↻</button>
      </div>
    </div>
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
      <table className="w-full min-w-[890px] text-left text-xs">
        <thead className="bg-gray-50 text-gray-600"><tr>{['키워드 / URL','상태',...columns,''].map(c=><th className="p-3" key={c}>{c}</th>)}</tr></thead>
        <tbody>{jobs.map(j=><tr key={j.id} className="border-t border-gray-100 align-top">
          <td className="max-w-60 break-all p-3"><strong className="text-sm">{j.keyword}</strong><div className="my-1 text-gray-600">{j.url}</div>{j.finishedAt||j.createdAt}</td>
          <td className="p-3"><span className="font-semibold">{j.status==='waiting'?'대기':j.status==='running'?'검사 중':j.report?.error||j.report?.rows.some(r=>'error' in r && r.error)?'오류':'완료'}</span>
            {j.report?.error&&<p className="max-w-36 text-red-700">{j.report.error}</p>}</td>
          {columns.map(c=>{
            const r=j.report?.rows.find(x=>x.device===c && 'page' in x);
            if (!r || !('page' in r)) {
              const legacy=j.report?.rows.some(x=>x.device===c && 'mode' in x);
              return <td className="p-3" key={c}>{legacy?'재검사 필요':'—'}</td>;
            }
            const label=r.error?'확인 실패':r.position===null?`${r.page}페이지까지 미발견`:`${r.page}페이지 / ${r.position}번째`;
            const change=j.report?.changes?.find(x=>x.device===c);
            return <td className="p-3" key={c}><strong>{label}</strong>
              {change&&<div className="mt-1 text-zz-700">{formatPosition(change.before)} → {formatPosition(change.after)}</div>}
              {r.mobileProfile&&<div className="mt-1 text-gray-500">{r.mobileProfile}</div>}
              {r.error&&<p className="max-w-48 text-red-700">{r.error}</p>}
              {r.position!==null&&/^https?:\/\//i.test(r.link)&&<a className="mt-1 block text-zz-700 underline" href={r.link} target="_blank" rel="noreferrer">노출 페이지</a>}</td>;
          })}
          <td className="p-3">{j.status==='done'&&!targets.some(t=>t.url===j.url&&t.keyword===j.keyword)&&<button className="whitespace-nowrap text-zz-700" disabled={busy} onClick={()=>add(j.url,j.keyword)}>추적 등록</button>}</td>
        </tr>)}</tbody>
      </table>
      {!jobs.length&&<p className="p-8 text-center text-gray-500">{loaded?(changesOnly?'기록된 순위 변동이 없습니다.':'아직 검사 기록이 없습니다.'):warning?'기록을 불러오지 못했습니다.':'조회 중…'}</p>}
    </div>
    <p className="text-xs leading-6 text-gray-500">통합검색 첫 화면부터 최대 10페이지까지 확인합니다. 순위는 해당 페이지의 검색 문서 제목 순서입니다.</p>
  </div>;
}
