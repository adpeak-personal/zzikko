import type { RankJob, RankPosition } from '@/lib/types';

type Point=RankPosition & {time:string};
const label=(p:RankPosition)=>p.position===null?'미발견':`${p.page}p · ${p.position}번째`;

export default function RankTrend({items,device}:{items:RankJob[];device:'PC'|'모바일'}){
  const points:Point[]=[];
  for(const job of items.slice().reverse()){
    const change=job.report?.changes?.find(c=>c.device===device);
    if(!change)continue;
    if(!points.length)points.push({...change.before,time:'변동 전'});
    points.push({...change.after,time:job.finishedAt??''});
  }
  if(points.length<2)return null;
  // 페이지별 결과 수가 다르므로 순위를 절대 등수로 환산하지 않는다.
  const levels=Array.from(new Map(points.map(p=>[label(p),p])).values())
    .sort((a,b)=>(a.page??Infinity)-(b.page??Infinity)||(a.position??0)-(b.position??0));
  const x=(i:number)=>108+i*460/(points.length-1);
  const y=(p:Point)=>26+levels.findIndex(l=>label(l)===label(p))*132/Math.max(1,levels.length-1);
  const tickStep=Math.max(1,Math.ceil((levels.length-1)/5));
  const ticks=levels.filter((p,i)=>i===levels.length-1 || (i%tickStep===0 && 158-y(p)>=21));
  const path=points.map((p,i)=>`${x(i)},${y(p)}`).join(' ');
  const last=points[points.length-1]!;
  return <section className="mt-4 rounded-xl border border-gray-200 bg-slate-50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="text-gray-600">최근 변동 {points.length-1}건</span>
      <span className="font-semibold text-teal-800">최근 변동 순위 {label(last)}</span>
    </div>
    <div className="overflow-x-auto">
      <svg viewBox="0 0 600 194" className="w-full min-w-[450px]" role="img"
        aria-label={`${device} 변동 전 ${label(points[0]!)}에서 ${label(last)}까지의 순위 변화`}>
        {ticks.map((p,i)=>(
          <g key={i}><text x="96" y={y(p)+4} textAnchor="end" fill="#475569" fontSize="12">{label(p)}</text>
            <line x1="108" x2="568" y1={y(p)} y2={y(p)} stroke="#cbd5e1" strokeDasharray="3 4"/></g>))}
        <polyline points={path} fill="none" stroke="#0f766e" strokeWidth="2.5" strokeLinejoin="round"/>
        {points.map((p,i)=><circle key={i} cx={x(i)} cy={y(p)} r={i===points.length-1?5:points.length>50?2:4}
          fill={p.position===null?'#94a3b8':'#0f766e'} stroke="white">
          <title>{p.time} · {label(p)}</title></circle>)}
        <text x="108" y="186" fontSize="12" fill="#475569">변동 전</text>
        <text x="568" y="186" textAnchor="end" fontSize="12" fill="#475569">{last.time.slice(0,16)}</text>
      </svg>
    </div>
    <p className="text-xs text-gray-500">위쪽이 높은 순위입니다. 시간 간격과 관계없이 변동 순서대로 표시합니다.</p>
  </section>;
}
