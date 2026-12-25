/**
 * **휴대폰 기종** 원고 — 한 기종의 사양·출고가와, 지금 지역별 성지 시세를 묶어 글로 만든다.
 *
 * 왜 사양만 쓰지 않는가 —
 * 사양만 늘어놓은 글은 제조사 페이지와 리뷰 블로그에 이미 널려 있어 검색에서 밀린다.
 * **"출고가는 얼만데 지금 성지에서는 얼마"** 가 우리만 가진 자료이고, 찾는 사람이
 * 실제로 궁금해하는 것이다. 그래서 두 자료를 한 글에 묶는다.
 *
 * 자료:
 *   - `phone_specs` — 사람이 넣고 검수한 우리 자료 (제조사 자료에 있는 것만 들어 있다)
 *   - `sise_sheets` — 지역마다 **가장 최근** 시세표 (오래된 것은 `FRESH_DAYS` 로 잘라낸다)
 *
 * 공통 뼈대는 `draft.ts`, 종류 목록은 `kinds.ts` 참고.
 */
import * as z from 'zod';
import { lowestByModel } from '../sise/compare.js';
import { listLatestSheets } from '../../repositories/sise.js';
import { listSpecs } from '../../repositories/content.js';
import { notFound } from '../http.js';
import type { PhoneSpec, SiseRow, SiseSheet } from '../../types.js';
import type { BlogSkin } from './skins.js';
import {
  callWriter, commonRules, fixedTable, josa, linedPayload, pickText, skinMoney,
  type DraftCard, type DraftPayload,
} from './draft.js';
import { normalizedModel } from './sise.js';

/**
 * 며칠 지난 시세표까지 "지금 성지 가격" 으로 쓸 것인가.
 *
 * ⚠️ 두 달 전 시세를 지금 가격이라고 글에 적으면 그건 틀린 숫자다. 오래된 지역은
 *    빼는 편이 낫다 — 지역이 몇 개 줄어도 글은 나온다.
 */
const FRESH_DAYS = 21;

/** 비슷한 기종으로 묶는 범위 — 같은 제조사, 출시가 이만큼 안 떨어진 것 */
const RIVAL_MONTHS = 8;
const RIVAL_MAX = 3;

const priceLabel = (price: number, skin?: BlogSkin) => {
  const text = skinMoney(skin, Math.abs(price));
  return price < 0 ? `페이백 ${text}` : text;
};

/** `YYYY-MM` 을 달 수로 — 출시 시기가 얼마나 떨어졌는지만 보면 되므로 이걸로 충분하다 */
function months(yearMonth: string): number | null {
  const [year, month] = yearMonth.split('-').map(Number);
  return year && month ? year * 12 + month : null;
}

/** 지역 한 곳에서 이 기종의 **가장 싼 조건** 한 줄 */
interface RegionPrice {
  region: string;
  datedOn: string;
  row: SiseRow;
}

/**
 * 지역마다 그 기종의 최저가를 모은다. 싼 순으로 준다.
 *
 * ⚠️ 시세표 기종명은 매장 약칭(`S26`·`아이폰17프맥`)이라 사양 이름과 글자로는 안 맞는다 —
 *    `normalizedModel`(`sise.ts`) 로 맞춘다. 같은 함수를 두 종류가 같이 쓴다.
 */
function pricesByRegion(spec: PhoneSpec, sheets: SiseSheet[]): RegionPrice[] {
  const key = normalizedModel(spec.name);
  const found: RegionPrice[] = [];
  for (const sheet of sheets) {
    const mine = sheet.rows.filter((row) => normalizedModel(row.model) === key);
    if (!mine.length) continue;
    // 용량이 여럿이면 가장 싼 조건 하나만 — 지역당 한 줄이어야 표가 읽힌다
    const best = [...mine].sort((a, b) => a.price - b.price)[0]!;
    found.push({ region: sheet.region, datedOn: sheet.datedOn, row: best });
  }
  return found.sort((a, b) => a.row.price - b.row.price);
}

/** 같은 제조사, 비슷한 시기에 나온 다른 기종 */
function pickRivals(spec: PhoneSpec, specs: PhoneSpec[]): PhoneSpec[] {
  const mine = months(spec.releaseDate);
  if (mine === null) return [];
  return specs
    .filter((item) => item.id !== spec.id && item.brand === spec.brand && item.retailPrice > 0)
    .map((item) => ({ item, gap: Math.abs((months(item.releaseDate) ?? 0) - mine) }))
    .filter(({ gap }) => gap <= RIVAL_MONTHS)
    .sort((a, b) => a.gap - b.gap)
    .slice(0, RIVAL_MAX)
    .map(({ item }) => item);
}

/** 사양표에 올릴 줄 — **값이 든 것만.** 비어 있으면 그 줄을 아예 뺀다 */
export function specRows(spec: PhoneSpec): [string, string][] {
  return (
    [
      ['화면', spec.display],
      ['저장 용량', spec.storage],
      ['배터리', spec.battery],
      ['충전', spec.charging],
      ['후면 카메라', spec.cameraMain],
      ['전면 카메라', spec.cameraFront],
      ['무게', spec.weight],
    ] satisfies [string, string][]
  ).filter(([, value]) => value.trim());
}

export interface SpecDraft extends DraftPayload {
  /** 모델에게 넘기는 자료 묶음 — 화면·작업기는 안 본다 */
  specName: string;
}

/** 고를 수 있는 기종 목록 — 발행한 것만 */
export async function listSources() {
  const specs = await listSpecs();
  return specs.map((spec) => ({ id: spec.id, label: `${spec.name} (${spec.releaseDate})` }));
}

async function load(specId: number) {
  // 발행 안 한 기종까지 포함한다 — 초안 기종으로 글을 먼저 쓸 수 있다
  const specs = await listSpecs({ all: true });
  const spec = specs.find((item) => item.id === specId);
  if (!spec) throw notFound('기종');
  return { spec, specs, sheets: await listLatestSheets(FRESH_DAYS) };
}

export function buildDraft(
  spec: PhoneSpec,
  specs: PhoneSpec[],
  sheets: SiseSheet[],
  skin?: BlogSkin,
): SpecDraft {
  const rows = specRows(spec);
  const prices = pricesByRegion(spec, sheets);
  const rivals = pickRivals(spec, specs);
  const label = (price: number) => priceLabel(price, skin);
  // 출고가는 원 단위로 들고 있고 시세는 만원 단위다. 한 글 안에서 표기가 갈리지 않게 맞춘다
  const retail = spec.retailPrice > 0 ? skinMoney(skin, spec.retailPrice / 10000) : '';
  const cheapest = prices[0];
  const dates = prices.map((item) => item.datedOn).sort();
  const dateRange = dates.length
    ? dates[0] === dates[dates.length - 1]
      ? `${dates[0]} 기준`
      : `${dates[0]}~${dates[dates.length - 1]} 기준`
    : '';

  const card: DraftCard = {
    title: `${spec.name} 주요 사양`,
    source: '찍고 휴대폰 기기 정보',
    columns: ['항목', '내용'],
    rows: rows.length ? rows : [['등록된 사양', '준비 중']],
  };

  /** 지역별 성지 시세. 한 지역도 없으면 표를 만들지 않는다 — 빈 표는 그리면 안 된다 */
  const comparison: DraftCard | null = prices.length
    ? {
        title: `${spec.name} 지역별 성지 시세`,
        source: `찍고 시세표 · ${dateRange}`,
        columns: ['지역', '용량', '통신사', '가입 유형', '할부원금'],
        rows: prices.map(({ region, row }) => [
          region, row.storage || '기본', row.carrier, row.joinType, label(row.price),
        ]),
      }
    : null;

  /** 출고가와 성지 시세를 한 표에 놓는다 — 이 글의 핵심이다 */
  const valueRows: string[][] = [];
  if (retail) valueRows.push(['출고가', retail]);
  if (cheapest) {
    valueRows.push([`성지 최저 (${cheapest.region})`, label(cheapest.row.price)]);
    if (spec.retailPrice > 0 && cheapest.row.price >= 0) {
      valueRows.push(['차이', skinMoney(skin, spec.retailPrice / 10000 - cheapest.row.price)]);
    }
    valueRows.push(['적용 조건', `${cheapest.row.carrier} ${cheapest.row.joinType} / 요금제 ${cheapest.row.plan || '미기재'}`]);
  }
  if (!valueRows.length) valueRows.push(['가격 정보', '등록된 조건 준비 중']);

  const value = {
    text: cheapest && retail
      ? `${spec.name}의 출고가는 ${retail}이고, 지금 올라온 시세표 중에서는 ${cheapest.region}의 ${label(cheapest.row.price)}이 가장 낮아요. 다만 이 금액은 ${cheapest.row.carrier} ${cheapest.row.joinType} 조건이고 요금제는 ${cheapest.row.plan || '미기재'}예요. 같은 기종이라도 가입 유형과 요금제 유지 기간에 따라 실제로 내는 돈이 달라지니, 금액만 보고 정하지 마세요.`
      : cheapest
        ? `${josa(spec.name, '은/는')} 지금 올라온 시세표 중 ${cheapest.region}의 ${label(cheapest.row.price)}이 가장 낮아요. ${cheapest.row.carrier} ${cheapest.row.joinType} 조건이고 요금제는 ${cheapest.row.plan || '미기재'}예요. 가입 유형과 요금제 유지 기간을 함께 놓고 계산해보세요.`
        : `${josa(spec.name, '을/를')} 후보로 보고 있다면 할부원금부터 확인해보세요. 광고에 적힌 월 납부액은 요금제 할인과 제휴 조건이 섞인 숫자라, 계약서에 적히는 단말기 금액과는 다를 수 있어요. 매장에서 조건을 받을 때 할부원금과 요금제 유지 기간을 따로 적어두면 비교하기 쉬워요.`,
    card: {
      title: `${spec.name} 가격 정리`,
      source: dateRange ? `출고가 · 찍고 시세표 ${dateRange}` : '휴대폰 가격 확인',
      columns: ['항목', '금액'],
      rows: valueRows,
    },
  };

  const rivalRows = rivals.map((item) => [
    item.name, item.releaseDate, skinMoney(skin, item.retailPrice / 10000), item.display || '-', item.weight || '-',
  ]);
  const rivalCard: DraftCard = {
    title: rivals.length ? `${spec.name}과 비슷한 시기 기종` : `${spec.name} 구매 전 확인`,
    source: rivals.length ? '찍고 휴대폰 기기 정보' : '기기 선택 체크리스트',
    columns: rivals.length
      ? ['기종', '출시', '출고가', '화면', '무게']
      : ['항목', '확인 내용'],
    rows: rivals.length
      ? rivalRows
      : [['저장 용량', '현재 기기의 저장 공간 사용량과 비교'], ['화면과 무게', '한 손 사용과 휴대성 확인'], ['배터리와 카메라', '평소 쓰는 기능 중심으로 비교']],
  };
  const rivalsSection = {
    text: rivals.length
      ? `같은 시기에 나온 기종도 함께 보면 선택이 쉬워져요. ${rivals.map((item) => `${item.name}은 ${skinMoney(skin, item.retailPrice / 10000)}`).join(', ')}예요. 출고가 차이가 크지 않다면 화면 크기와 무게처럼 매일 체감하는 항목을 먼저 보고, 사진이나 영상을 많이 남긴다면 저장 용량도 같이 따져보세요.`
      : `${josa(spec.name, '을/를')} 고를 때는 저장 용량부터 정하는 게 편해요. 같은 모델도 용량에 따라 시세가 달라지고, 사진과 영상이 많다면 지금 쓰는 휴대폰의 저장 공간 사용량이 기준이 돼요. 한 손으로 자주 쓴다면 화면 크기와 무게는 매장에서 직접 들어보는 편이 확실해요.`,
    card: rivalCard,
  };

  return linedPayload({
    specName: spec.name,
    // 시세가 없는데 제목에 "성지 시세" 를 적으면 들어온 사람이 찾던 걸 못 찾는다
    title: prices.length ? `${spec.name} 출고가와 성지 시세 정리` : `${spec.name} 사양과 가격 정리`,
    intro: prices.length
      ? `${spec.name}의 사양과 지금 성지 시세를 한 번에 정리했어요. 아래 표는 찍고에 등록된 기기 정보예요. 제조사가 밝힌 항목만 옮겼고, 가격은 이어지는 표에서 지역별로 확인할 수 있어요.`
      : `${spec.name}의 사양을 정리했어요. 아래 표는 찍고에 등록된 기기 정보로, 제조사가 밝힌 항목만 옮겼어요. 기종을 고를 때는 숫자보다 매일 쓰는 방식에 맞는지를 먼저 보는 게 좋아요.`,
    card,
    morePrices: [],
    middle: prices.length
      ? `${josa(spec.name, '은/는')} 지금 ${prices.length}개 지역 시세표에 올라와 있어요. 아래 표는 지역마다 가장 낮은 조건 하나씩만 모은 거예요. 같은 기종이라도 지역과 가입 유형에 따라 금액이 달라지니, 가까운 지역부터 조건을 확인해보세요.`
      : '',
    comparison,
    details: [value, rivalsSection],
    outro: '사양표는 후보를 좁히는 데, 시세표는 방문 전에 예산을 잡는 데 쓰면 편해요. 매장에서 조건을 받을 때는 할부원금과 요금제 유지 기간을 따로 적어두고, 안내받은 금액이 계약서의 할부원금과 같은지 확인하세요.',
    links: [],
  });
}

/** 틀 문장만 (모델 없이). 대기열에 넣을 때 표를 다시 그리는 데 쓴다 */
export async function build(specId: number, skin?: BlogSkin) {
  const { spec, specs, sheets } = await load(specId);
  return buildDraft(spec, specs, sheets, skin);
}

const paragraph = z.string();

const DraftSchema = z.object({
  title: z.string().describe('검색에 걸릴 블로그 글 제목. 기종 이름을 넣는다. 40자 안쪽.'),
  intro: paragraph.describe('첫 문단. 어떤 기종을 무엇까지 정리했는지. 바로 뒤에 사양표가 온다. 3~5문장.'),
  prices: paragraph.describe(
    '지역별 성지 시세 문단. 바로 뒤에 지역별 표가 온다. 지역에 따라 얼마나 다른지. 3~5문장. 시세 자료가 없으면 빈 문자열.',
  ),
  value: paragraph.describe('출고가와 성지 시세를 견주는 문단. 조건을 빼놓고 금액만 말하지 않는다. 3~5문장.'),
  rivals: paragraph.describe('비슷한 시기 기종과 함께 보는 문단. 자료가 없으면 기종 고르는 기준만. 3~5문장.'),
  outro: paragraph.describe('마무리 문단. 이 글을 어떻게 쓰면 되는지. 2~4문장.'),
});

export async function write(specId: number, skin: BlogSkin) {
  const { spec, specs, sheets } = await load(specId);
  const base = buildDraft(spec, specs, sheets, skin);
  const { parsed, usage, model } = await callWriter(DraftSchema, buildPrompt(spec, specs, sheets, skin, base));
  return {
    ...base,
    title: parsed.title.trim().slice(0, 200) || base.title,
    intro: pickText(parsed.intro.trim(), base.intro),
    // 표가 없으면 문단도 없어야 한다 — 모델이 뭔가 써 보내도 버린다
    middle: base.comparison ? pickText(parsed.prices.trim(), base.middle) : '',
    outro: pickText(parsed.outro.trim(), base.outro),
    details: base.details.map((item, index) => ({
      ...item,
      text: pickText([parsed.value.trim(), parsed.rivals.trim()][index] ?? '', item.text),
    })),
    usage,
    model,
  };
}

function buildPrompt(spec: PhoneSpec, specs: PhoneSpec[], sheets: SiseSheet[], skin: BlogSkin, base: SpecDraft): string {
  const prices = pricesByRegion(spec, sheets);
  const rivals = pickRivals(spec, specs);
  const rows = specRows(spec);
  const won = (value: number) => (value < 0 ? `페이백 ${skinMoney(skin, -value)}` : skinMoney(skin, value));
  const lines: string[] = [];

  lines.push(
    '너는 휴대폰 기종과 시세를 정리해 올리는 네이버 블로그를 운영한다.',
    `아래 자료로 **${spec.name}** 글의 문단들을 쓴다.`,
    '',
    ...commonRules(skin, `${won(25)} · ${won(159.8)} 처럼 적는다.`),
    '',
    '# 표가 놓이는 자리',
    '- intro 문단 → 사양표',
    prices.length ? '- prices 문단 → 지역별 성지 시세표' : '- prices 문단은 쓰지 않는다 (시세 자료가 없다). 빈 문자열로 둬라.',
    '- value 문단 → 출고가·성지 시세 정리표',
    rivals.length ? '- rivals 문단 → 비슷한 시기 기종 비교표' : '- rivals 문단 → 기종 선택 체크리스트 표',
    '',
    '⚠️ 문단은 자기 바로 뒤에 올 표만 "아래 표" 로 가리킨다. 표를 번호로 부르지 마라.',
  );

  lines.push('', `# ${spec.name}`, `- 제조사: ${spec.brand}`, `- 출시: ${spec.releaseDate}`);
  if (spec.retailPrice > 0) lines.push(`- 출고가: ${won(spec.retailPrice / 10000)}`);
  if (rows.length) {
    lines.push('', '# 등록된 사양 (이것만 쓴다)');
    for (const [label, value] of rows) lines.push(`- ${label}: ${value}`);
  } else {
    lines.push(
      '',
      '# 사양',
      '등록된 사양이 없다. **사양 숫자를 쓰지 말고** 기종을 고를 때 무엇을 따져 보면 되는지만 써라.',
      '⚠️ **사양이 없다는 말을 글에 쓰지 마라.** 읽는 사람에게 아무 뜻이 없다.',
    );
  }

  if (prices.length) {
    lines.push('', '# 지역별 성지 시세 (지역마다 가장 낮은 조건 하나)');
    for (const { region, datedOn, row } of prices) {
      lines.push(
        `- ${region} (${datedOn}): ${won(row.price)} — ${row.carrier} ${row.joinType}` +
          `${row.storage ? ` / ${row.storage}` : ''} / 요금제 ${row.plan || '미기재'}`,
      );
    }
    const cheapest = prices[0]!;
    const dearest = prices[prices.length - 1]!;
    if (prices.length > 1 && cheapest.row.price !== dearest.row.price) {
      lines.push(
        '',
        `가장 낮은 곳은 ${cheapest.region}(${won(cheapest.row.price)}), 가장 높은 곳은 ${dearest.region}(${won(dearest.row.price)})이다.`,
      );
    }
    if (spec.retailPrice > 0) {
      lines.push(`출고가 ${won(spec.retailPrice / 10000)}와 ${cheapest.region} 최저가의 차이는 ${won(spec.retailPrice / 10000 - cheapest.row.price)}다.`);
    }
    lines.push(
      '',
      '⚠️ 지역마다 **기준일이 다르다.** "모든 지역이 같은 날 기준" 인 것처럼 쓰지 마라.',
      '⚠️ 이 금액은 각 지역 시세표에 올라온 조건이다. **"어디가 제일 싸다" 고 단정하지 마라** —',
      '   올라오지 않은 지역이 있고, 조건(요금제·가입 유형)이 서로 다르다.',
    );
  } else {
    lines.push(
      '',
      '# 시세',
      '지금 이 기종이 올라온 시세표가 없다. **가격 숫자를 지어내지 마라.** prices 문단은 빈 문자열로 두고,',
      'value 문단은 금액 대신 할부원금을 어떻게 확인하면 되는지만 써라.',
      '⚠️ **시세 자료가 없다는 말을 글에 쓰지 마라.**',
      '⚠️ **제목에도 문단에도 "시세" 를 약속하지 마라.** 이 글에는 시세표가 안 붙는다 —',
      '   "아래 표에서 성지 시세를 보라" 고 쓰면 읽는 사람이 없는 표를 찾는다.',
    );
  }
  // value 문단 뒤에 붙는 표가 실제로 무엇을 담고 있는지 보여 준다
  if (base.details[0]) lines.push('', ...fixedTable('value', base.details[0].card));

  if (rivals.length) {
    lines.push('', '# 비슷한 시기에 나온 같은 제조사 기종');
    for (const item of rivals) {
      const bits = [item.display, item.weight].filter(Boolean).join(' · ');
      lines.push(`- ${item.name} (${item.releaseDate}): 출고가 ${won(item.retailPrice / 10000)}${bits ? ` — ${bits}` : ''}`);
    }
    lines.push('', '⚠️ **어느 쪽이 더 좋다고 판정하지 마라.** 무엇을 중요하게 보느냐에 따라 다르다는 식으로 쓴다.');
  } else if (base.details[1]) {
    // 비슷한 기종이 없으면 그 자리에 코드가 만든 체크리스트 표가 들어간다
    lines.push('', ...fixedTable('rivals', base.details[1].card));
  }

  lines.push(
    '',
    '# 쓸 문단',
    '- title: 글 제목',
    '- intro: 첫 문단 (뒤에 사양표)',
    prices.length ? '- prices: 지역별 시세 (뒤에 지역별 표)' : '- prices: 빈 문자열',
    '- value: 출고가와 성지 시세',
    '- rivals: 비슷한 기종 / 고르는 기준',
    '- outro: 마무리',
  );

  return lines.join('\n');
}
