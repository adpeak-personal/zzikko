import Link from 'next/link';
import { redirect } from 'next/navigation';
import { apiGet } from '@/lib/api.server';
import { getCurrentUser } from '@/lib/data';
import type { VisitGroup, VisitReport } from '@/lib/types';
import { cn, formatNumber } from '@/lib/utils';
import { TrendChart, type TrendPoint } from './TrendChart';

export const metadata = { title: '방문자 리포트' };

const PERIODS = [
  { days: 1, label: '오늘', before: '어제 같은 시각' },
  { days: 7, label: '7일', before: '그 전 7일' },
  { days: 30, label: '30일', before: '그 전 30일' },
  { days: 90, label: '90일', before: '그 전 90일' },
];

const DEVICE: Record<string, string> = { mobile: '휴대폰', tablet: '태블릿', desktop: 'PC' };

const EVENTS = [
  { type: 'shop_kakao', label: '매장 카톡 문의 누름' },
  { type: 'shop_precon', label: '사전승낙서 확인 누름' },
  { type: 'plan', label: '유심 가입 안내 누름' },
  { type: 'seller_apply', label: '입점 신청' },
  { type: 'post', label: '글 작성' },
  { type: 'comment', label: '댓글 작성' },
];

const percent = (value: number) => `${(value * 100).toFixed(value > 0 && value < 0.1 ? 1 : 0)}%`;
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

function duration(seconds: number) {
  if (seconds < 60) return `${seconds}초`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)}분${rest ? ` ${rest}초` : ''}`;
}

const pathLabel = (path: string, title: string | null) => (path === '/' ? '메인' : title || path);

/** 기록이 없는 날·시각도 0 으로 채운다 — 빼면 들쭉날쭉한 날이 이어진 것처럼 보인다 */
function hourPoints(rows: VisitGroup[]): TrendPoint[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const key = String(hour).padStart(2, '0');
    return point(key, `${hour}시`, `${hour}시`, rows);
  });
}

function dayPoints(from: string, days: number, rows: VisitGroup[]): TrendPoint[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(start + index * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    const week = '일월화수목금토'[date.getUTCDay()];
    const tick = `${date.getUTCMonth() + 1}.${date.getUTCDate()}`;
    return point(key, tick, `${tick} (${week})`, rows);
  });
}

function point(key: string, tick: string, label: string, rows: VisitGroup[]): TrendPoint {
  const row = rows.find((item) => item.name === key);
  return {
    key,
    tick,
    label,
    visitors: row?.visitors ?? 0,
    visits: row?.visits ?? 0,
    views: row?.views ?? 0,
    signups: row?.signups ?? 0,
  };
}

function Card({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-gray-200 bg-white">
      <header className="border-b border-gray-100 px-5 py-3">
        <h2 className="text-sm font-bold text-gray-900">{title}</h2>
        {desc && <p className="mt-0.5 text-xs text-gray-400">{desc}</p>}
      </header>
      {children}
    </section>
  );
}

const Empty = () => <p className="px-5 py-8 text-center text-sm text-gray-400">아직 기록이 없습니다.</p>;

function Stat({ label, value, sub, now, before }: { label: string; value: string; sub?: string; now?: number; before?: number }) {
  // 전에 0 이었으면 몇 % 늘었다고 할 수 없다
  const change = now !== undefined && before ? Math.round(((now - before) / before) * 100) : null;
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1.5 text-2xl font-extrabold text-gray-900">{value}</p>
      <p className="mt-0.5 text-xs text-gray-400">
        {change !== null && (
          <span className={cn('mr-1 font-semibold', change > 0 ? 'text-emerald-700' : change < 0 ? 'text-red-600' : 'text-gray-500')}>
            {change > 0 ? `▲ ${change}%` : change < 0 ? `▼ ${-change}%` : '변화 없음'}
          </span>
        )}
        {sub}
      </p>
    </div>
  );
}

/** 이름 · 방문 막대 · 머문 시간 · 바로 나감 · 가입 */
function GroupTable({ rows, head, label }: { rows: VisitGroup[]; head: string; label?: (name: string) => string }) {
  if (rows.length === 0) return <Empty />;
  const max = Math.max(...rows.map((row) => row.visits));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm">
        <thead>
          <tr className="text-xs text-gray-400">
            <th className="px-5 py-2 text-left font-medium">{head}</th>
            <th className="w-32 py-2 text-left font-medium">방문</th>
            <th className="w-20 py-2 text-right font-medium">머문 시간</th>
            <th className="w-20 py-2 text-right font-medium">바로 나감</th>
            <th className="w-16 py-2 pr-5 text-right font-medium">가입</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50">
          {rows.map((row) => (
            <tr key={row.name}>
              <td className="max-w-0 break-all px-5 py-2 text-gray-800">
                {label ? label(row.name) : row.name}
              </td>
              <td className="py-2">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-16 shrink-0">
                    <span className="block h-full rounded-r bg-zz-500" style={{ width: `${(row.visits / max) * 100}%` }} />
                  </span>
                  <span className="tabular-nums text-gray-900">{formatNumber(row.visits)}</span>
                </span>
              </td>
              <td className="whitespace-nowrap py-2 text-right tabular-nums text-gray-600">{duration(row.stay)}</td>
              <td className="py-2 text-right tabular-nums text-gray-600">{percent(row.bounce)}</td>
              <td className="py-2 pr-5 text-right tabular-nums text-gray-900">{formatNumber(row.signups)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Share({ rows, label }: { rows: VisitGroup[]; label?: (name: string) => string }) {
  const total = rows.reduce((sum, row) => sum + row.visits, 0);
  if (total === 0) return <Empty />;
  return (
    <ul className="space-y-2 px-5 py-4">
      {rows.map((row) => (
        <li key={row.name} className="flex items-center gap-3 text-sm">
          <span className="w-24 shrink-0 text-gray-800">{label ? label(row.name) : row.name}</span>
          <span className="h-2 min-w-0 flex-1">
            <span className="block h-full rounded-r bg-zz-500" style={{ width: `${ratio(row.visits, total) * 100}%` }} />
          </span>
          <span className="w-20 shrink-0 text-right text-xs tabular-nums text-gray-500">
            {formatNumber(row.visits)} · {percent(ratio(row.visits, total))}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function AdminVisitsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/admin/visits');
  if (me.role !== '운영진') redirect('/');

  const { days: raw } = await searchParams;
  const period = PERIODS.find((item) => String(item.days) === raw) ?? PERIODS[1]!;
  const report = await apiGet<VisitReport>(`/admin/visits?days=${period.days}`);
  const { now, before, funnel } = report;

  const daily = period.days > 1;
  const points = daily ? dayPoints(report.from, period.days, report.trend) : hourPoints(report.hours);
  const steps = [
    { label: '로그인하지 않은 방문', count: funnel.visits },
    { label: '두 페이지 이상 봄', count: funnel.browsed },
    { label: '가입·로그인 화면을 봄', count: funnel.auth },
    { label: '가입 완료', count: funnel.signup },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">방문자 리포트</h1>
          <p className="mt-1 text-sm text-gray-500">
            지금 보고 있는 사람 <b className="text-gray-900">{formatNumber(report.live)}명</b>
            {report.since && ` · ${report.since.replaceAll('-', '.')}부터 기록`} · 운영진과 검색 로봇은 뺐습니다
          </p>
        </div>
        <nav className="flex gap-2" aria-label="기간">
          {PERIODS.map((item) => (
            <Link
              key={item.days}
              href={`/admin/visits?days=${item.days}`}
              aria-current={item === period ? 'page' : undefined}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-sm',
                item === period ? 'border-transparent bg-gray-900 font-semibold text-white' : 'border-gray-200 bg-white text-gray-600',
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label={daily ? '방문자 (하루씩 더한 수)' : '방문자'}
          value={formatNumber(now.visitors)}
          now={now.visitors}
          before={before?.visitors}
          sub={`방문 ${formatNumber(now.visits)}번`}
        />
        <Stat
          label="본 페이지"
          value={formatNumber(now.views)}
          now={now.views}
          before={before?.views}
          sub={`방문당 ${ratio(now.views, now.visits).toFixed(1)}쪽`}
        />
        <Stat label="평균 머문 시간" value={duration(now.stay)} now={now.stay} before={before?.stay} sub="방문 한 번에" />
        <Stat label="바로 나간 비율" value={percent(now.bounce)} sub="한 페이지만 보고 나감" />
        <Stat
          label="새 가입"
          value={formatNumber(now.joined)}
          now={now.joined}
          before={before?.joined}
          sub={`가입 전환 ${percent(ratio(funnel.signup, funnel.visits))}`}
        />
      </div>
      {before && <p className="text-xs text-gray-400">▲▼ 는 {period.before}과 견준 것입니다.</p>}

      <Card title={daily ? '날짜별 방문자' : '오늘 시간대별 방문자'}>
        <TrendChart points={points} name={daily ? '날짜별 방문자' : '시간대별 방문자'} />
        <details className="border-t border-gray-100 px-5 py-2.5 text-sm">
          <summary className="cursor-pointer text-xs text-gray-500">표로 보기</summary>
          <div className="mt-2 max-h-72 overflow-auto">
            <table className="w-full text-right text-xs tabular-nums text-gray-600">
              <thead className="text-gray-400">
                <tr>
                  <th className="py-1 text-left font-medium">{daily ? '날짜' : '시각'}</th>
                  <th className="font-medium">방문자</th>
                  <th className="font-medium">방문</th>
                  <th className="font-medium">본 페이지</th>
                  <th className="font-medium">가입</th>
                </tr>
              </thead>
              <tbody>
                {[...points].reverse().map((item) => (
                  <tr key={item.key} className="border-t border-gray-50">
                    <td className="py-1 text-left">{item.label}</td>
                    <td>{formatNumber(item.visitors)}</td>
                    <td>{formatNumber(item.visits)}</td>
                    <td>{formatNumber(item.views)}</td>
                    <td>{formatNumber(item.signups)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="어디서 왔나" desc="방문을 시작하게 한 곳입니다.">
          <GroupTable rows={report.sources} head="들어온 곳" />
        </Card>
        <Card title="처음 본 페이지" desc="어느 페이지로 들어왔는지, 거기서 가입까지 갔는지 봅니다.">
          <GroupTable rows={report.landings} head="페이지" label={(path) => (path === '/' ? '메인' : path)} />
        </Card>

        <Card title="가입까지 가는 길" desc="로그인하지 않고 들어온 방문이 어디서 멈추는지 봅니다.">
          <ul className="space-y-3 px-5 py-4">
            {steps.map((step) => (
              <li key={step.label}>
                <p className="flex justify-between gap-3 text-sm">
                  <span className="text-gray-800">{step.label}</span>
                  <span className="tabular-nums text-gray-500">
                    <b className="text-gray-900">{formatNumber(step.count)}</b> · {percent(ratio(step.count, funnel.visits))}
                  </span>
                </p>
                <span className="mt-1 block h-2">
                  <span className="block h-full rounded-r bg-zz-500" style={{ width: `${ratio(step.count, funnel.visits) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
          {now.joined > now.signups && (
            <p className="border-t border-gray-100 px-5 py-2.5 text-xs text-gray-400">
              실제 가입 {formatNumber(now.joined)}명 중 {formatNumber(now.signups)}명만 방문 기록과 이어졌습니다. 기록을 막는
              브라우저를 쓰거나, 카카오 앱을 거치며 다른 브라우저로 넘어간 경우입니다.
            </p>
          )}
        </Card>

        <Card title="방문해서 한 일">
          <ul className="divide-y divide-gray-50">
            {EVENTS.map((event) => (
              <li key={event.type} className="flex justify-between px-5 py-2.5 text-sm">
                <span className="text-gray-800">{event.label}</span>
                <span className="font-semibold tabular-nums text-gray-900">{formatNumber(report.events[event.type] ?? 0)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="많이 본 페이지">
        {report.pages.length === 0 ? (
          <Empty />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] text-sm">
              <thead>
                <tr className="text-xs text-gray-400">
                  <th className="px-5 py-2 text-left font-medium">페이지</th>
                  <th className="w-20 py-2 text-right font-medium">본 횟수</th>
                  <th className="w-20 py-2 text-right font-medium">방문</th>
                  <th className="w-28 py-2 pr-5 text-right font-medium">평균 머문 시간</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {report.pages.map((page) => (
                  <tr key={page.path}>
                    <td className="max-w-0 px-5 py-2">
                      <a href={page.path} target="_blank" rel="noopener" className="block truncate text-gray-800 hover:underline">
                        {pathLabel(page.path, page.title)}
                      </a>
                      <span className="block truncate text-xs text-gray-400">{page.path}</span>
                    </td>
                    <td className="py-2 text-right tabular-nums text-gray-900">{formatNumber(page.views)}</td>
                    <td className="py-2 text-right tabular-nums text-gray-600">{formatNumber(page.visits)}</td>
                    <td className="whitespace-nowrap py-2 pr-5 text-right tabular-nums text-gray-600">{duration(page.stay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="링크가 걸린 곳" desc="앞 사이트가 알려 준 만큼만 보입니다. 도메인만 나오는 경우가 많습니다.">
        <GroupTable rows={report.referrers} head="주소" />
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="우리가 뿌린 링크" desc="광고·블로그에 넣는 링크 뒤에 이름표를 붙이면 여기서 따로 셉니다.">
          {report.campaigns.length > 0 && <GroupTable rows={report.campaigns} head="출처 / 방식 / 이름" />}
          <p className="break-all border-t border-gray-100 px-5 py-3 text-xs leading-relaxed text-gray-500">
            예: zzikko.co.kr/seller<b className="text-gray-800">?utm_source=당근&amp;utm_medium=cpc&amp;utm_campaign=1월입점</b>
            <br />
            돈을 낸 광고면 utm_medium 을 cpc 로 적어 주세요. 이름에 &apos;광고&apos;가 붙습니다.
          </p>
        </Card>
        <Card title="사이트에서 검색한 말" desc="찾는 기종·지역이 무엇인지 봅니다.">
          {report.searches.length === 0 ? (
            <Empty />
          ) : (
            <ol className="divide-y divide-gray-50">
              {report.searches.map((item) => (
                <li key={item.value} className="flex justify-between gap-3 px-5 py-2 text-sm">
                  <span className="min-w-0 truncate text-gray-800">{item.value}</span>
                  <span className="shrink-0 tabular-nums text-gray-500">{formatNumber(item.count)}번</span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card title="기기">
          <Share rows={report.devices} label={(name) => DEVICE[name] ?? name} />
        </Card>
        <Card title="처음 온 사람 · 다시 온 사람" desc="같은 브라우저로 전날 이전에 온 적이 있는지만 봅니다.">
          <Share rows={report.returning} />
        </Card>

        {daily && (
          <Card title="시간대" desc="기간 안의 방문을 시각별로 모았습니다. 글이나 시세표를 올릴 때를 고르는 데 쓰세요.">
            <TrendChart points={hourPoints(report.hours)} name="시간대별 방문자" />
          </Card>
        )}
      </div>
    </div>
  );
}
