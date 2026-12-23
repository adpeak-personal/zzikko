import writeXlsxFile, {type Row} from 'write-excel-file/node';
import type {RankLinkCheck,RankPosition,RankReport} from '../types.js';
import type {archive} from '../repositories/rank.js';

const labels={ok:'정상',deleted:'삭제',private:'비공개',login:'로그인 필요',missing:'페이지 없음',
  blocked:'접근 제한',timeout:'시간 초과',failed:'접속 실패',unknown:'확인 불가'};
const states:Record<string,string>={READY:'대기',RUNNING:'검사 중',DONE:'완료',FAILED:'실패'};
const link=(check?:RankLinkCheck)=>check?labels[check.status]:'미검사';
const position=(p:RankPosition)=>p.position===null?'미발견':`${p.page}페이지 / ${p.position}번째`;

function sheet(name:string, headers:string[], widths:number[], rows:Row[]){
  const head:Row=headers.map(value=>({value,fontWeight:'bold',color:'#FFFFFF',backgroundColor:'#155E63'}));
  return {sheet:name,stickyRowsCount:1,stickyColumnsCount:1,
    autoFilter:{from:{row:1,column:1},to:{row:rows.length+1,column:headers.length}},
    columns:widths.map(width=>({width})),data:[head,...rows]};
}

export function rankWorkbook({targets,jobs,tasks}:Awaited<ReturnType<typeof archive>>) {
  const index=new Map(targets.map(t=>[t.id,t]));
  const summary:Row[]=[],changes:Row[]=[],checks:Row[]=[];
  for(const t of targets){
    for(const device of ['PC','모바일']){
      const row=t.report?.rows.find(r=>r.device===device);
      const latest=row && 'page' in row?row:null;
      const error=t.report?.error||latest?.error;
      summary.push([t.keyword,device,error?'검사 오류':latest?position(latest):row&&'rank' in row?row.rank:'기록 없음',
        latest?.position&&!error?link(latest.linkCheck):'—',t.checkCount,t.active?'추적 중':'일시중지',
        t.lastCheckedAt??'',t.url,t.id]);
    }
  }
  for(const job of jobs){
    const t=index.get(job.targetId);
    if(!t) continue;
    const report:RankReport=job.report;
    for(const c of report?.changes??[]){
      const row=report.rows.find(r=>r.device===c.device);
      changes.push([t.keyword,c.device,job.finishedAt,position(c.before),position(c.after),
        c.after.position?link(row?.linkCheck):'—',c.mobileProfile??'',t.url,t.id]);
    }
  }
  for(const task of tasks){
    const t=index.get(task.targetId);
    if(!t) continue;
    checks.push([t.keyword,task.device,task.roundNo,states[task.state]??task.state,task.finishedAt??'',
      link(task.linkCheck),task.linkCheck?.httpStatus??'',task.error??'',t.url,t.id]);
  }
  return writeXlsxFile([
    sheet('대상 요약',['키워드','기기','최근 순위','링크 상태','완료 라운드 수','추적 상태','대상 최종 검사','URL','대상 ID'],
      [28,12,24,18,18,15,24,64,12],summary),
    sheet('순위 변동',['키워드','기기','변동 시각','이전 순위','변경 순위','링크 상태','모바일 기종','URL','대상 ID'],
      [28,12,24,24,24,18,24,64,12],changes),
    sheet('라운드 기록',['키워드','기기','라운드','상태','완료 시각','링크 상태','HTTP','오류','URL','대상 ID'],
      [28,12,12,12,24,18,12,48,64,12],checks),
  ]).toBuffer();
}
