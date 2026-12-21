'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { apiFetch } from '@/lib/api';
import type { RankJob } from '@/lib/types';

const base='/admin/rank';
const columns=['PC','모바일'] as const;

export default function RankAdmin(){
  const [jobs,setJobs]=useState<RankJob[]>([]);
  const [error,setError]=useState('');
  const [warning,setWarning]=useState('');
  const [busy,setBusy]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const serial=useRef(0);
  const refresh=useCallback(async()=>{
    const n=++serial.current;
    try{
      const data=await apiFetch<{items:RankJob[]}>(base);
      if(n===serial.current){setJobs(data.items);setWarning('');setLoaded(true);}
    }catch(e){if(n===serial.current)setWarning(e instanceof Error?e.message:'조회 실패');}
  },[]);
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
  return <div className="space-y-5 text-sm">
    <div><h1 className="text-xl font-bold">네이버 순위</h1>
      <p className="mt-2 text-gray-600">등록한 순서대로 찍고 순위 프로그램이 검사합니다. 프로그램에서 서버 연결을 켜 주세요.</p></div>
    <form className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-5"
      onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void add(String(data.get('url')),String(data.get('keyword')));}}>
      <label className="min-w-48 flex-1 font-medium">사이트 주소
        <input className="mt-2 block w-full rounded-lg border border-gray-300 p-2.5" required name="url" maxLength={2048} placeholder="zzikko.co.kr 또는 상세 URL"/></label>
      <label className="min-w-48 flex-1 font-medium">검색 키워드
        <input className="mt-2 block w-full rounded-lg border border-gray-300 p-2.5" required name="keyword" maxLength={160} placeholder="인천 휴대폰 성지"/></label>
      <button disabled={busy} className="rounded-lg bg-zz-600 px-5 py-2.5 font-bold text-white disabled:opacity-50">검사 등록</button>
    </form>
    {(error||warning)&&<p role="alert" className="text-red-700">{error||warning}</p>}
    <div className="flex justify-between"><h2 className="font-bold">검사 기록 · 최근 200건</h2><button onClick={refresh}>새로고침 ↻</button></div>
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
            return <td className="p-3" key={c}><strong>{label}</strong>
              {r.mobileProfile&&<div className="mt-1 text-gray-500">{r.mobileProfile}</div>}
              {r.error&&<p className="max-w-48 text-red-700">{r.error}</p>}
              {r.position!==null&&/^https?:\/\//i.test(r.link)&&<a className="mt-1 block text-zz-700 underline" href={r.link} target="_blank" rel="noreferrer">노출 페이지</a>}</td>;
          })}
          <td className="p-3">{j.status==='done'&&<button className="whitespace-nowrap text-zz-700" disabled={busy} onClick={()=>add(j.url,j.keyword)}>재검사</button>}</td>
        </tr>)}</tbody>
      </table>
      {!jobs.length&&<p className="p-8 text-center text-gray-500">{loaded?'첫 검사 대상을 등록하세요.':warning?'기록을 불러오지 못했습니다.':'조회 중…'}</p>}
    </div>
    <p className="text-xs leading-6 text-gray-500">통합검색 첫 화면부터 최대 10페이지까지 확인합니다. 순위는 해당 페이지의 검색 문서 제목 순서입니다.</p>
  </div>;
}
