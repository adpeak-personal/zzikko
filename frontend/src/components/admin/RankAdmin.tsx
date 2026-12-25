'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import RankTrend from './RankTrend';
import { apiFetch, toApiError } from '@/lib/api';
import type { RankLinkCheck, RankJob, RankPosition, RankTarget } from '@/lib/types';

const base='/admin/rank';
const columns=['PC','모바일'] as const;
type Device = typeof columns[number];

type Task={id:number;completed:number;targetId:number;device:Device;state:'READY'|'RUNNING'|'DONE'|'FAILED';worker:string|null;error:string|null;finishedAt:string|null};
type Overview={targets:RankTarget[];tasks:Task[];round:number;paused:string|null};
const labels={READY:'대기',RUNNING:'검사 중',DONE:'완료',FAILED:'실패'};

function TaskState({task,active}:{task?:Task;active:boolean}){
  const state=task?.state??'READY';
  if(!active && state!=='RUNNING') return <div className="mb-2 text-xs text-gray-500">일시중지</div>;
  const color={DONE:'bg-emerald-50 text-emerald-800',RUNNING:'bg-blue-50 text-blue-800',
    READY:'bg-gray-100 text-gray-600',FAILED:'bg-red-50 text-red-700'}[state];
  return <div className="mb-2 text-xs">
    <span className={`inline-block rounded-full px-2 py-1 font-semibold ${color}`}>{labels[state]}</span>
    {state==='RUNNING'&&<div className="mt-1 break-all text-blue-800">{task?.worker}</div>}
    {task&&<div className="mt-1 text-gray-600">누적 {task.completed}회</div>}
    {task?.finishedAt&&<div className="mt-1 text-gray-500">{task.finishedAt}</div>}
    {task?.error&&state!=='RUNNING'&&<div className="mt-1 break-words text-red-700">{task.error}</div>}
  </div>;
}

const linkLabels={
  ok:'정상',deleted:'삭제',private:'비공개',login:'로그인 필요',missing:'페이지 없음',
  blocked:'접근 제한',timeout:'시간 초과',failed:'접속 실패',unknown:'확인 불가',
};
function LinkStatus({check,found}:{check?:RankLinkCheck;found:boolean}) {
  const status=check?.status;
  const label=!found?'검색 결과에 없음':status?linkLabels[status]:'미검사';
  const color=!found||!status?'bg-gray-100 text-gray-600':
    status==='ok'?'bg-emerald-50 text-emerald-800':
    ['deleted','missing','failed'].includes(status)?'bg-red-50 text-red-700':'bg-amber-50 text-amber-900';
  return <div className="mt-1.5">
    <span className={`inline-block rounded-md px-2 py-1 text-xs font-medium ${color}`}>
      {found && '링크 · '}{label}{found && check?.httpStatus && check.httpStatus>=400 ? ` (${check.httpStatus})` : ''}
    </span>
  </div>;
}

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
  const [{targets,round,tasks,paused},setOverview]=useState<Overview>({targets:[],tasks:[],round:1,paused:null});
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
      const data=await apiFetch<Overview>(`${base}?targetsOnly=1`);
      if(n===serial.current){setOverview(data);setWarning('');setLoaded(true);}
    }catch(e){if(n===serial.current)setWarning(e instanceof Error?e.message:'조회 실패');}
  },[]);
  useEffect(()=>{
    const first=setTimeout(refresh,0);
    const timer=setInterval(()=>{if(!document.hidden)void refresh();},10000);
    return ()=>{clearTimeout(first);clearInterval(timer);};
  },[refresh]);
  const removeDialog=useRef<HTMLDialogElement>(null);
  const [removing,setRemoving]=useState<RankTarget|null>(null);
  const [removeError,setRemoveError]=useState('');
  const [downloading,setDownloading]=useState(false);
  const [downloadError,setDownloadError]=useState('');
  async function download(t?:RankTarget){
    setDownloading(true);setDownloadError('');
    try{
      const res=await fetch(`/api/v1${base}/export${t?'?id='+t.id:''}`,{cache:'no-store'});
      if(!res.ok)throw await toApiError(res);
      if(!res.headers.get('content-type')?.includes('spreadsheetml'))throw new Error('엑셀 파일을 받지 못했습니다.');
      const href=URL.createObjectURL(await res.blob());
      const a=document.createElement('a');
      a.href=href;
      const name=t?t.keyword.replace(/[\\/:*?"<>|]/g,'_').slice(0,60)+'_'+t.id:'전체';
      a.download=`순위기록_${name}_${new Date().toLocaleDateString('sv-SE')}.xlsx`;
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(href),60000);
    }catch(e){setDownloadError(e instanceof Error?e.message:'다운로드 실패');}
    finally{setDownloading(false);}
  }
  async function remove(){
    if(!removing)return;
    setBusy(true);setRemoveError('');
    try{
      await apiFetch(`${base}/targets/${removing.id}`,{method:'DELETE'});
      removeDialog.current?.close();
      await refresh();
    }catch(e){setRemoveError(e instanceof Error?e.message:'삭제 실패');}
    finally{setBusy(false);}
  }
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
  async function resume(){
    setBusy(true);setError('');
    try{await apiFetch(`${base}/resume`,{method:'POST',body:'{}'});await refresh();}
    catch(e){setError(e instanceof Error?e.message:'재개 실패');}
    finally{setBusy(false);}
  }
  const byDevice=new Map(tasks.map(task=>[`${task.targetId}:${task.device}`,task]));
  const running=(t:RankTarget)=>targets.some(item=>item.id===t.id&&item.status==='running')||
    tasks.some(task=>task.targetId===t.id&&task.state==='RUNNING');
  const active=targets.filter(t=>t.active);
  const counts={READY:0,RUNNING:0,DONE:0,FAILED:0};
  for(const t of targets) for(const device of columns){
    const state=byDevice.get(`${t.id}:${device}`)?.state??'READY';
    if(t.active || state==='RUNNING') counts[state]++;
  }
  const total=counts.READY+counts.RUNNING+counts.DONE+counts.FAILED;
  const progress=total?Math.floor((counts.DONE+counts.FAILED)*100/total):0;
  return <div className="space-y-5 text-sm">
    <div><h1 className="text-xl font-bold">네이버 순위</h1>
      <p className="mt-2 text-gray-600">활성 키워드의 PC·모바일 검사를 각각 무작위로 배정합니다. 한 라운드가 끝나면 다음 라운드로 넘어갑니다.</p></div>
    {paused&&<div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-4 text-red-800">
      <span>전체 배정 중지 · {paused} 원인을 확인한 뒤 재개하세요.</span>
      <button disabled={busy} className="rounded-lg border border-red-300 px-3 py-2" onClick={resume}>배정 재개</button>
    </div>}
    {loaded&&<section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 tabular-nums">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold">라운드 {round} <span className="ml-2 text-xs font-normal text-gray-600">활성 대상 {active.length}개 · 총 {total}건</span></h2>
        <span className="font-bold">처리율 {progress}%</span>
      </div>
      <div role="progressbar" aria-label="라운드 처리율" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}
        className="flex h-2 overflow-hidden rounded-full bg-gray-100">
        <div className="bg-emerald-500" style={{width:counts.DONE*100/(total||1)+'%'}}/>
        <div className="bg-red-500" style={{width:counts.FAILED*100/(total||1)+'%'}}/>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="text-emerald-800">완료 {counts.DONE}건</span>
        <span className="text-blue-800">검사 중 {counts.RUNNING}건</span>
        <span>대기 {counts.READY}건</span><span className="text-red-700">실패 {counts.FAILED}건</span>
      </div>
    </section>}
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">추적 대상</h2>
        <div className="flex items-center gap-4">
          <button onClick={refresh}>새로고침 ↻</button>
          <button className="rounded-lg bg-emerald-700 px-3 py-2 font-medium text-white disabled:opacity-50"
            disabled={busy||downloading||!targets.length} onClick={()=>download()}>{downloading?'엑셀 준비 중…':'전체 엑셀 다운로드'}</button>
        </div>
      </div>
      {downloadError&&!removing&&<p role="alert" className="mt-2 text-red-700">{downloadError}</p>}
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
                <span>{t.status==='running'?'기존 작업 처리 중':t.active?'추적 중':'일시중지'}</span>
                <button type="button" disabled={busy} className="text-zz-700" onClick={()=>setActive(t)}>{t.active?'일시중지':'추적 재개'}</button>
                <button type="button" disabled={busy||downloading} className="font-medium text-emerald-800"
                  onClick={()=>download(t)}>엑셀 다운로드</button>
                <button type="button" disabled={busy||downloading} className="text-red-700"
                  onClick={()=>{setRemoving(t);setDownloadError('');setRemoveError('');removeDialog.current?.showModal();}}>삭제</button>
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
                <TaskState task={byDevice.get(`${t.id}:${device}`)} active={!!t.active}/>
                <div className="font-medium">{label}{mark&&<span className="ml-1" aria-label={mark==='▲'?'상승':mark==='▼'?'하락':'변동 없음'}>({mark})</span>}</div>
                {hasRank && <LinkStatus check={row.linkCheck} found={row.position!==null}/>}
                <button type="button" className="mt-2 text-xs text-zz-700 underline" onClick={()=>openHistory(t,device)}>그래프 · 기록 보기</button>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    <dialog ref={removeDialog} aria-labelledby="remove-rank-title" onCancel={e=>{if(busy)e.preventDefault();}}
      onClose={()=>{setRemoving(null);setDownloadError('');}}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl p-6 shadow-xl backdrop:bg-black/40">
      <h2 id="remove-rank-title" className="text-lg font-bold">추적 대상과 기록을 삭제할까요?</h2>
      {removing&&<>
        <div className="my-4 rounded-lg bg-gray-50 p-3">
          <strong>{removing.keyword}</strong><div className="mt-1 break-all text-xs text-gray-600">{removing.url}</div>
        </div>
        <p>이 대상의 PC·모바일 순위 변동과 라운드 기록이 모두 삭제됩니다. 삭제 후에는 복구할 수 없습니다.</p>
        <button type="button" className="mt-3 font-semibold text-zz-700 underline" disabled={busy||downloading}
          onClick={()=>download(removing)}>{downloading?'엑셀 준비 중…':'삭제 전 엑셀 다운로드'}</button>
        {running(removing)&&<p className="mt-3 text-amber-800">검사 중입니다. 일시중지 후 진행 중인 검사가 끝나면 삭제할 수 있습니다.</p>}
        {(removeError||downloadError)&&<p role="alert" className="mt-3 text-red-700">{removeError||downloadError}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="rounded-lg border border-gray-200 px-4 py-2" disabled={busy} onClick={()=>removeDialog.current?.close()}>취소</button>
          <button type="button" className="rounded-lg bg-red-700 px-4 py-2 text-white disabled:opacity-40"
            disabled={busy||downloading||running(removing)} onClick={remove}>대상과 기록 삭제</button>
        </div>
      </>}
    </dialog>
    <dialog ref={dialog} onClose={()=>{historySerial.current++;setSelected(null);}} aria-labelledby="rank-history-title"
      className="m-auto max-h-[80vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-gray-200 bg-white p-5 shadow-xl backdrop:bg-black/40">
      <div className="flex items-start justify-between gap-3">
        <h2 id="rank-history-title" className="text-base font-bold">{selected?.keyword} · {selected?.device} 순위 변동</h2>
        <form method="dialog"><button className="text-zz-700">닫기</button></form>
      </div>
      {history&&selected&&<RankTrend items={history} device={selected.device}/>}
      {historyError?<p role="alert" className="mt-4 text-red-700">{historyError}</p>:history===null
        ?<p className="mt-4 text-gray-500">조회 중…</p>:history.length===0
          ?<p className="mt-4 text-gray-500">아직 순위 변동이 없습니다. 첫 변동이 기록되면 그래프가 표시됩니다.</p>
          :<ul className="mt-3 divide-y divide-gray-100">{history.map(job=>{
            const change=job.report?.changes?.find(c=>c.device===selected?.device);
            return change&&<li className="py-3" key={job.id}>
              <div className="text-xs text-gray-500">{job.finishedAt}</div>
              <div className="mt-1 font-medium">{formatPosition(change.before)} → {formatPosition(change.after)}</div>
              {change.mobileProfile&&<div className="text-xs text-gray-500">{change.mobileProfile}</div>}
            </li>;
          })}</ul>}
    </dialog>
    <p className="text-xs leading-6 text-gray-500">기기별 누적은 라운드 적용 이후부터 집계합니다. 조회수는 같은 라운드에서 PC와 모바일 검사가 모두 성공한 횟수입니다. 순위와 링크 상태는 기기별 마지막 저장 결과입니다. 링크 확인 실패는 순위에 영향을 주지 않습니다. 두 번 실패한 검사는 실패로 집계하고 다음 라운드에서 다시 검사합니다. 각 기기에서 최대 9페이지까지 확인합니다.</p>
  </div>;
}
