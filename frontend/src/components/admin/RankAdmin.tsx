'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { apiFetch } from '@/lib/api';
import type { RankJob, RankPosition, RankTarget } from '@/lib/types';

const base='/admin/rank';
const columns=['PC','모바일'] as const;
type Device = typeof columns[number];

function formatPosition(rank:RankPosition) {
  return rank.position===null?'없음':`${rank.page}페이지 / ${rank.position}번째`;
}

function rankDirection(before:RankPosition, after:RankPosition) {
  if (after.position===null) return '▼';
  if (before.position===null) return '▲';
  return (after.page ?? 0)<(before.page ?? 0) ||
    (after.page===before.page && after.position<before.position) ? '▲' : '▼';
}

export default function RankAdmin(){
  const [history,setHistory]=useState<RankJob[]|null>(null);
  const [historyError,setHistoryError]=useState('');
  const [selected,setSelected]=useState<{keyword:string;device:Device}|null>(null);
  const [targets,setTargets]=useState<RankTarget[]>([]);
  const [error,setError]=useState('');
  const [warning,setWarning]=useState('');
  const [busy,setBusy]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const serial=useRef(0);
  const historySerial=useRef(0);
  const dialog=useRef<HTMLDialogElement>(null);
  const refresh=useCallback(async()=>{
    const n=++serial.current;
    try{
      const data=await apiFetch<{targets:RankTarget[]}>(`${base}?targetsOnly=1`);
      if(n===serial.current){setTargets(data.targets);setWarning('');setLoaded(true);}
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
  async function setActive(target:RankTarget){
    setBusy(true);setError('');
    try{
      await apiFetch(`${base}/targets/${target.id}`,{method:'PATCH',body:JSON.stringify({active:!target.active})});
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'추적 상태 변경 실패');}
    finally{setBusy(false);}
  }
  async function openHistory(target:RankTarget,device:Device){
    const request=++historySerial.current;
    setSelected({keyword:target.keyword,device});
    setHistory(null);setHistoryError('');
    dialog.current?.showModal();
    try{
      const data=await apiFetch<{items:RankJob[]}>(`${base}/targets/${target.id}/history?device=${encodeURIComponent(device)}`);
      if (historySerial.current===request) setHistory(data.items);
    }catch(e){
      if (historySerial.current===request) setHistoryError(e instanceof Error?e.message:'이력 조회 실패');
    }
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
      <div className="flex justify-between"><h2 className="font-bold">추적 대상</h2><button onClick={refresh}>새로고침 ↻</button></div>
      {targets.length===0&&loaded&&<p className="mt-3 text-gray-500">등록된 추적 대상이 없습니다.</p>}
      {targets.length>0&&<div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[670px] table-fixed border-collapse text-center">
          <thead className="bg-gray-50"><tr>
            <th scope="col" className="w-[38%] border border-gray-200 p-3">키워드 / URL</th>
            <th scope="col" className="w-[14%] border border-gray-200 p-3">조회수</th>
            <th scope="col" className="border border-gray-200 p-3">PC 순위</th>
            <th scope="col" className="border border-gray-200 p-3">모바일 순위</th>
          </tr></thead>
          <tbody>{targets.map(t=><tr key={t.id}>
            <th scope="row" className="border border-gray-200 p-3">
              <div>{t.keyword}</div><div className="break-all text-xs font-normal text-gray-600">{t.url}</div>
              <div className="mt-2 flex flex-wrap justify-center gap-2 text-xs font-normal text-gray-600">
                <span>{t.status==='running'?(t.active?'검사 중':'현재 검사 후 일시중지'):!t.active?'일시중지':t.status==='waiting'?'대기':'다음 검사 대기'}</span>
                <button type="button" disabled={busy} className="text-zz-700" onClick={()=>setActive(t)}>{t.active?'일시중지':'추적 재개'}</button>
              </div>
            </th>
            <td className="border border-gray-200 p-3 tabular-nums">{t.checkCount.toLocaleString('ko-KR')}</td>
            {columns.map(device=>{
              const row=t.report?.rows.find(r=>r.device===device && 'page' in r);
              const change=t.report?.changes?.find(c=>c.device===device);
              const hasRank=row && 'page' in row && !t.report?.error && !row.error;
              const label=hasRank?formatPosition(row):t.report?.error||(row && 'page' in row && row.error)||'—';
              const mark=hasRank?(change?rankDirection(change.before,change.after):'-'):null;
              return <td key={device} className="border border-gray-200 p-3">
                <div className="font-medium">{label}{mark&&<span className="ml-1" aria-label={mark==='▲'?'상승':mark==='▼'?'하락':'변동 없음'}>({mark})</span>}</div>
                <button type="button" className="mt-2 text-xs text-zz-700 underline" onClick={()=>openHistory(t,device)}>기록 보기</button>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    <dialog ref={dialog} onClose={()=>{historySerial.current++;setSelected(null);}} aria-labelledby="rank-history-title"
      className="m-auto max-h-[80vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-gray-200 bg-white p-5 shadow-xl backdrop:bg-black/40">
      <div className="flex items-start justify-between gap-3">
        <h2 id="rank-history-title" className="text-base font-bold">{selected?.keyword} · {selected?.device} 순위 변동</h2>
        <form method="dialog"><button className="text-zz-700">닫기</button></form>
      </div>
      {historyError?<p role="alert" className="mt-4 text-red-700">{historyError}</p>:history===null
        ?<p className="mt-4 text-gray-500">조회 중…</p>:history.length===0
          ?<p className="mt-4 text-gray-500">기록된 순위 변동이 없습니다.</p>
          :<ul className="mt-3 divide-y divide-gray-100">{history.map(job=>{
            const change=job.report?.changes?.find(c=>c.device===selected?.device);
            return change&&<li className="py-3" key={job.id}>
              <div className="text-xs text-gray-500">{job.finishedAt}</div>
              <div className="mt-1 font-medium">{formatPosition(change.before)} → {formatPosition(change.after)}</div>
              {change.mobileProfile&&<div className="text-xs text-gray-500">{change.mobileProfile}</div>}
            </li>;
          })}</ul>}
    </dialog>
    <p className="text-xs leading-6 text-gray-500">조회수는 PC와 모바일을 모두 확인한 검사 횟수입니다. 각 기기에서 최대 9페이지까지 확인합니다.</p>
  </div>;
}
