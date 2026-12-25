/**
 * **휴대폰 성지 시세** 원고 — 지역 시세표 한 장을 글로 만든다.
 *
 * 원고 종류 셋 중 처음 만든 것이다. 공통 뼈대는 `draft.ts`, 종류 목록은 `kinds.ts` 참고.
 *
 * **블로그마다 글을 새로 쓴다.** 한 지역 시세로 블로그 열다섯 개에 글을 올리는데 문장이 같으면
 * 네이버가 유사문서로 보고 **전부** 뒤로 민다. 그림만 양식별로 갈라 놓아도 글이 같으면 소용이 없다.
 */
import * as z from 'zod';
import { lowestByModel } from '../sise/compare.js';
import { regionSlug } from '../sise/write.js';
import { findReportBySlug, getSheet, listSheetSources } from '../../repositories/sise.js';
import { listSpecs } from '../../repositories/content.js';
import { badRequest, notFound } from '../http.js';
import type { PhoneSpec, SiseRow, SiseSheet } from '../../types.js';
import type { BlogSkin } from './skins.js';
import {
  callWriter, commonRules, fixedTable, josa, linedPayload, pickText, skinMoney, tablePlacement,
  type DraftCard, type DraftPayload,
} from './draft.js';

type ModelRef = Pick<SiseRow, 'model' | 'storage'>;
const modelName = (row: ModelRef) => [row.model, row.storage].filter(Boolean).join(' ');
const modelKey = (row: ModelRef) => JSON.stringify([row.model, row.storage]);

/**
 * 표 칸에 찍히는 금액. **양식을 따른다.**
 *
 * ⚠️ 작업기는 이 글자를 **그대로 그린다**(`run_login.py` 의 `_draft_cards`). 그래서 여기가
 *    본문과 다른 모양으로 적으면, 올라간 글에서 본문은 "250,000원" 인데 바로 아래 표는
 *    "25만 원" 이 된다. 실제로 그렇게 나갔다.
 */
const priceLabel = (price: number, skin?: BlogSkin) => {
  const text = skinMoney(skin, Math.abs(price));
  return price < 0 ? `페이백 ${text}` : text;
};

/**
 * 시세표가 적은 기종명과, 등록된 사양 이름을 맞춰보기 위한 정규화.
 *
 * 시세표는 매장이 쓰는 약칭(`S26` · `폴드8` · `아이폰17프맥`)이고 사양은 사람이 읽는
 * 정식 이름(`갤럭시 S26` · `갤럭시 Z 폴드8` · `아이폰 17 Pro Max`)이다. 글자만 털어서
 * 맞춰보면 **갤럭시가 하나도 안 맞는다** — 실측으로 18개 중 5개만 연결됐고, 그래서
 * 기종 문단이 사양을 못 쓴 채 "자료에 등록된 사양이 없어서" 라고 쓴 글이 나왔다.
 *
 * ⚠️ **사양 이름을 시세표 약칭으로 바꾸는 건 답이 아니다.** 그 이름은 비교 게시판과
 *    기종 페이지에 그대로 노출된다 — `아이폰17프맥` 이라고 적힌 페이지를 내보낼 수 없다.
 *    맞추는 일은 여기서만 한다. **기종 원고(`spec.ts`)도 같은 함수를 쓴다.**
 */
const MODEL_WORDS: [RegExp, string][] = [
  [/아이폰(\d+)pm$/g, '아이폰$1promax'],
  // 맥스를 먼저 바꾼다. `프로` 를 먼저 바꾸면 `프맥` 이 `pro맥` 으로 남는다
  [/프로맥스|프로맥|프맥/g, 'promax'],
  [/프로/g, 'pro'],
  [/듀오/g, 'duo'],
  [/에어/g, 'air'],
  [/ultra/g, '울트라'],
  [/^(s\d+)u$/, '$1울트라'],
];

export const normalizedModel = (value: string) => {
  // ⚠️ `+` 를 먼저 말로 바꾼다. 기호로 털어 내면 `S26+` 가 `S26` 이 돼서 플러스 값이 기본형 값으로 섞인다
  let text = value.toLowerCase().replace(/\+/g, '플러스').replace(/[^\p{L}\p{N}]/gu, '');
  // 브랜드 이름은 시세표엔 안 적고 사양 이름에만 붙는다 (`갤럭시 Z 폴드8` → `폴드8`)
  text = text.replace(/^(갤럭시z|갤럭시|삼성|samsung|galaxy)/, '').replace(/^z(?=폴드|플립)/, '');
  for (const [pattern, word] of MODEL_WORDS) text = text.replace(pattern, word);
  return text;
};

/**
 * 대표로 내세울 기종 하나와 그 조건들을 고른다.
 *
 * 조건이 둘 이상 있는 기종을 먼저 찾는다 — 비교표가 한 줄이면 견줄 것이 없다.
 *
 * ⚠️ 표를 그리는 쪽과 모델에게 자료를 넘기는 쪽이 **같은 기종**을 가리켜야 한다.
 *    그래서 고르는 규칙은 여기 한 곳에만 둔다.
 */
function pickFeatured(sheet: SiseSheet) {
  const prices = lowestByModel(sheet.rows);
  const conditionsByModel = new Map<string, Map<string, SiseRow>>();
  for (const row of sheet.rows) {
    const key = modelKey(row);
    const conditions = conditionsByModel.get(key) ?? new Map<string, SiseRow>();
    const condition = JSON.stringify([row.carrier, row.joinType]);
    const previous = conditions.get(condition);
    if (!previous || row.price < previous.price) conditions.set(condition, row);
    conditionsByModel.set(key, conditions);
  }
  const featured = prices.find((row) => (conditionsByModel.get(modelKey(row))?.size ?? 0) > 1) ?? prices[0];
  const conditions = featured
    ? [...(conditionsByModel.get(modelKey(featured))?.values() ?? [])].sort((a, b) => a.price - b.price)
    : [];
  return { prices, featured, conditions };
}

/**
 * 기기 정보표에 넣을 사양 세 줄을 고른다. 등록된 게 없으면 빈 배열이다.
 *
 * ⚠️ 모델에게도 똑같은 줄을 넘긴다. 사양은 제조사 자료에 있는 것만 쓰고,
 *    비어 있으면 모델이 사양 숫자를 지어내지 않게 프롬프트에서 막는다.
 */
function pickSpec(featured: ModelRef | undefined, specs: PhoneSpec[]) {
  const spec = featured && specs.find((item) => normalizedModel(item.name) === normalizedModel(featured.model));
  const rows = spec
    ? ([['화면', spec.display], ['배터리', spec.battery], ['후면 카메라', spec.cameraMain], ['무게', spec.weight]] satisfies [string, string][])
        .filter(([, value]) => value.trim()).slice(0, 3)
    : [];
  return { name: featured ? modelName(featured) : '후보 기종', rows };
}

/** 시세 원고는 표 차례를 모델에게 알려 주려고 **표마다 든 기종**을 따로 들고 다닌다 */
export interface SiseDraft extends DraftPayload {
  priceTables: string[][];
}

/** 고를 수 있는 시세표 목록 */
export async function listSources() {
  const items = await listSheetSources();
  return items.map((item) => ({ id: item.id, label: `${item.region} · ${item.datedOn} (#${item.id})` }));
}

/** 시세표를 읽어 온다. 가격이 없으면 글이 안 되므로 여기서 막는다 */
async function load(sheetId: number) {
  const sheet = await getSheet(sheetId);
  if (!sheet) throw notFound('시세표');
  if (!sheet.rows.length) throw badRequest('가격이 등록된 시세표를 선택해주세요.');
  return { sheet, specs: await listSpecs() };
}

export function buildDraft(sheet: SiseSheet, specs: PhoneSpec[] = [], skin?: BlogSkin): SiseDraft {
  const { prices, featured, conditions } = pickFeatured(sheet);
  const label = (price: number) => priceLabel(price, skin);
  const source = `찍고 시세표 · ${sheet.datedOn}`;
  const priceColumns = ['기종 / 용량', '통신사', '가입 유형', '요금제', '할부원금'];
  // 표는 **기종 수로** 나눈다. 값이 같은 조건은 줄이 하나씩 더 붙는데, 줄 수로 나누면
  // 같은 기종이 두 표에 걸치고 표가 4장(`morePriceTexts` 의 최대)을 넘길 수 있다.
  const pageSize = Math.max(8, Math.ceil(prices.length / 4));
  const priceCards: DraftCard[] = [];
  for (let start = 0; start < prices.length; start += pageSize) {
    priceCards.push({
      title: `${sheet.region} 기종별 시세${prices.length > pageSize ? ` (${priceCards.length + 1})` : ''}`,
      source, columns: priceColumns,
      rows: prices.slice(start, start + pageSize).flatMap((item) => item.conditions.map((row) => [
        modelName(row), row.carrier, row.joinType, row.plan || '미기재', label(row.price),
      ])),
    });
  }
  const first = conditions[0];
  const second = conditions[1];
  const conditionLabel = (row: SiseRow) => `${row.carrier} ${row.joinType} ${label(row.price)}`;
  const middle = first && second
    ? `${modelName(first)}의 가격을 조건별로 비교해봤어요. ${conditionLabel(first)}와 ${conditionLabel(second)} 조건은 ${first.price === second.price ? '표기 가격이 같아요' : `${label(second.price - first.price)} 차이예요`}. 월 요금이 다르면 실제 지출 순서도 달라질 수 있어요. 두 조건의 요금제와 유지 기간을 같은 기준으로 놓고 계산해보세요.`
    : first
      ? `${josa(modelName(first), '은/는')} 이 시세표에 ${conditionLabel(first)} 조건이 있어요. 아래 표에서 적용 요금제를 확인하고, 다른 통신사나 가입 유형이 필요하면 매장에 같은 기종으로 문의해보세요.`
      : '';
  const { name: deviceName, rows: specRows } = pickSpec(featured, specs);
  const device = {
    text: specRows.length
      ? `${deviceName}에 대해 찍고에 등록된 기기 정보도 함께 정리했어요. ${specRows.map(([label, value]) => `${label}은 ${value.slice(0, 55)}`).join(', ')}예요. 화면과 무게는 매일 들고 다닐 때 체감이 크고, 사진이나 영상을 많이 남긴다면 같은 기종이라도 저장 용량까지 확인해보세요.`
      : `${josa(deviceName, '을/를')} 후보로 보고 있다면 용량부터 확인해보세요. 같은 모델도 저장 용량에 따라 시세가 달라지고, 사진이나 영상을 많이 남기면 현재 쓰는 휴대폰의 저장 공간 사용량이 기준이 돼요. 한 손으로 자주 쓴다면 화면 크기와 무게도 매장에서 직접 비교해보는 게 좋아요.`,
    card: {
      title: `${deviceName} 구매 전 확인`,
      source: specRows.length ? '찍고 휴대폰 기기 정보' : '기기 선택 체크리스트',
      columns: ['항목', '확인 내용'],
      rows: specRows.length ? specRows : [['저장 용량', '현재 기기의 저장 공간 사용량과 비교'], ['화면과 무게', '한 손 사용과 휴대성 확인'], ['배터리와 카메라', '평소 사용하는 기능 중심으로 비교']],
    },
  };
  const checklist = {
    text: '상담받을 때는 원하는 기종과 용량을 정한 뒤 할부원금, 요금제 유지 기간, 필수 부가서비스를 한 번에 물어보세요. 카드 실적이나 인터넷 결합을 전제로 한 가격이라면 그 조건을 빼도 같은 금액인지 확인하세요. 번호이동을 생각 중이라면 현재 통신사에서 위약금과 남은 단말 할부금도 따로 확인해두세요.',
    card: {
      title: '매장 상담에서 확인할 항목',
      source: '휴대폰 구매 체크리스트',
      columns: ['항목', '매장에 물어볼 내용'],
      rows: [['할부원금', '계약서에 적히는 단말기 금액'], ['요금제와 부가서비스', '월 비용과 필수 유지 기간'], ['추가 조건', '카드 실적·결합 적용 여부'], ['번호이동', '기존 약정 위약금 별도 확인']],
    },
  };
  return linedPayload({
    title: `${sheet.region} 휴대폰 성지 시세 정리 (${sheet.datedOn})`,
    intro: `${sheet.region}에서 휴대폰을 바꿀 때 참고할 수 있도록 ${sheet.datedOn} 기준 찍고 시세표를 정리했어요. 아래 표에는 등록된 조건 중 기종·용량별로 가격이 가장 낮은 조건을 골랐어요. 쓰고 있는 통신사를 그대로 유지할 계획이라면 가입 유형을 먼저 확인해보세요.`,
    middle,
    outro: '시세표는 방문 전에 후보를 좁히는 데 쓰면 편해요. 매장마다 받은 조건을 기종과 용량, 가입 유형, 유지 기간 순으로 적어두고 같은 조건끼리 비교해보세요. 실제 계약 전에는 안내받은 금액이 계약서의 할부원금과 일치하는지도 확인하세요.',
    card: priceCards[0]!,
    morePrices: priceCards.slice(1).map((card) => ({
      text: `다음 표에는 ${card.rows[0]?.[0] ?? '다음 기종'}부터 이어지는 조건을 모았어요. 같은 모델이라면 용량과 가입 유형을 함께 확인해보세요.`,
      card,
    })),
    comparison: conditions.length
      ? {
          title: featured ? `${modelName(featured)} 가입 조건` : '가입 조건',
          source,
          columns: ['통신사', '가입 유형', '요금제', '할부원금'],
          rows: conditions.map((row) => [row.carrier, row.joinType, row.plan || '미기재', label(row.price)]),
        }
      : null,
    details: [device, checklist],
    links: [],
    /**
     * 가격표마다 든 기종 — 모델에게 **어느 표에 무엇이 있는지** 알려 주는 데 쓴다.
     * 화면이나 작업기는 안 본다. 표를 나누는 규칙이 여기 하나뿐이어야 하므로 여기서 낸다.
     */
    priceTables: priceCards.map((card) => [...new Set(card.rows.map(([name]) => name ?? ''))]),
  });
}

/** 틀 문장만 (모델 없이). 대기열에 넣을 때 표를 다시 그리는 데 쓴다 */
export async function build(sheetId: number, skin?: BlogSkin) {
  const { sheet, specs } = await load(sheetId);
  return buildDraft(sheet, specs, skin);
}

const paragraph = z.string();

const DraftSchema = z.object({
  title: z.string().describe('검색에 걸릴 블로그 글 제목. 지역과 날짜를 넣는다. 40자 안쪽.'),
  intro: paragraph.describe('첫 문단. 어느 지역 어느 날 시세인지, 무엇을 정리했는지. 3~5문장.'),
  priceNotes: z
    .array(paragraph)
    .describe('이어지는 시세표마다 하나씩, 그 표 **바로 앞**에 붙는 문단. 바로 뒤에 올 표에 어떤 기종이 모여 있는지. 각 2~4문장.'),
  comparison: paragraph.describe(
    '대표 기종 하나를 조건별로 견주는 문단. 통신사·가입유형에 따라 얼마나 차이 나는지. 3~5문장.',
  ),
  device: paragraph.describe('기종을 고를 때 확인할 것. 주어진 기기 정보가 있으면 그것만 쓴다. 3~5문장.'),
  checklist: paragraph.describe('매장에서 상담할 때 물어볼 것. 할부원금·요금제·부가서비스 중심. 3~5문장.'),
  outro: paragraph.describe('마무리 문단. 시세표를 어떻게 쓰면 되는지. 2~4문장.'),
});

/**
 * 같은 시세표로 **블로그마다 다른 원고**를 만든다.
 *
 * 표는 `buildDraft` 가 그린 걸 그대로 쓰고 **문단만** 그 블로그 양식으로 새로 쓴다.
 *
 * ⚠️ 모델이 한 문단을 빼먹어도 초안이 비지 않게, 빈 자리는 틀 문장으로 메운다.
 *    빈 문단이 작성 대기열까지 가면 블로그에 그대로 올라간다.
 */
export async function write(sheetId: number, skin: BlogSkin) {
  const { sheet, specs } = await load(sheetId);
  // ⚠️ 양식을 같이 넘긴다 — 표 금액도 본문과 같은 모양으로 적혀야 한다
  const base = buildDraft(sheet, specs, skin);
  // 찍고에 이미 올린 그 지역 시세 글을 **재료로** 넘긴다(문장은 새로 쓰게 한다).
  // 시세 글은 지역당 하나라, 밀린 시세표로 뒤늦게 쓸 때는 이미 갈아끼워져 있어 없을 수 있다.
  const report = await findReportBySlug(regionSlug(sheet.region));
  const { parsed, usage, model } = await callWriter(
    DraftSchema,
    buildPrompt(sheet, specs, skin, base, report?.sections ?? null),
  );
  // 표 수와 문단 수가 어긋나면 화면이 깨진다. 모자라면 비워서라도 길이를 맞춘다
  const priceNotes = Array.from(
    { length: Math.max(0, base.priceTables.length - 1) },
    (_, i) => (parsed.priceNotes[i] ?? '').trim(),
  );
  return {
    ...base,
    // 제목이 비면 기본 제목으로 — 빈 제목이 대기열에 들어가는 것보단 낫다
    title: parsed.title.trim().slice(0, 200) || base.title,
    intro: pickText(parsed.intro.trim(), base.intro),
    middle: pickText(parsed.comparison.trim(), base.middle),
    outro: pickText(parsed.outro.trim(), base.outro),
    morePrices: base.morePrices.map((item, index) => ({
      ...item,
      text: pickText(priceNotes[index] ?? '', item.text),
    })),
    details: base.details.map((item, index) => ({
      ...item,
      text: pickText([parsed.device.trim(), parsed.checklist.trim()][index] ?? '', item.text),
    })),
    usage,
    model,
  };
}

const name = (row: ModelRef) => [row.model, row.storage].filter(Boolean).join(' ');

function buildPrompt(
  sheet: SiseSheet,
  specs: PhoneSpec[],
  skin: BlogSkin,
  base: SiseDraft,
  report: { lead: string; blocks: { heading: string; body: string }[]; closing: string } | null,
): string {
  const { priceTables } = base;
  const { region, datedOn, note } = sheet;
  const { prices: lowest, featured: featuredRow, conditions } = pickFeatured(sheet);
  // 조건이 하나뿐이면 비교표가 한 줄이라 견줄 것이 없다
  const featured = featuredRow && conditions.length > 1 ? { name: modelName(featuredRow), conditions } : null;
  const device = pickSpec(featuredRow, specs);
  const won = (value: number) => (value < 0 ? `페이백 ${skinMoney(skin, -value)}` : skinMoney(skin, value));
  const lines: string[] = [];

  lines.push(
    '너는 휴대폰 시세를 정리해 올리는 네이버 블로그를 운영한다.',
    `아래 자료로 **${region} ${datedOn} 시세** 글의 문단들을 쓴다.`,
    '',
    ...commonRules(skin, `${won(25)} · ${won(-12)} 처럼 적는다.`),
    '',
    ...tablePlacement(priceTables),
  );

  lines.push('', `# ${region} ${datedOn} 기종별 최저가`);
  for (const row of lowest) {
    const list = row.conditions.map((c) => `${c.carrier} ${c.joinType} (요금제 ${c.plan || '미기재'})`);
    lines.push(`- ${name(row)}: ${won(row.price)} — ${list.join(' / ')}`);
  }
  if (lowest.some((row) => row.conditions.length > 1)) {
    lines.push('', '조건이 "/" 로 둘 이상 적힌 기종은 **값이 똑같은 것**이다. 하나만 싸다고 쓰지 말고 모두 말해라.');
  }

  const payback = lowest.filter((row) => row.price < 0);
  const paid = lowest.filter((row) => row.price >= 0).sort((a, b) => a.price - b.price);
  if (payback.length) {
    lines.push('', `페이백으로 나온 기종 ${payback.length}개: ${payback.map((row) => name(row)).join(', ')}`);
  }
  if (paid.length > 1) {
    const cheap = paid[0]!;
    const dear = paid[paid.length - 1]!;
    lines.push(`할부원금이 붙는 기종은 ${name(cheap)}(${won(cheap.price)})부터 ${name(dear)}(${won(dear.price)})까지다.`);
  }

  if (featured?.conditions.length) {
    lines.push('', `# 비교표에 들어가는 기종 — ${featured.name}`, '이 기종을 조건별로 견주는 문단(comparison)을 쓴다.');
    for (const row of featured.conditions) {
      lines.push(`- ${row.carrier} ${row.joinType} (요금제 ${row.plan || '미기재'}): ${won(row.price)}`);
    }
  }

  if (device.rows.length) {
    lines.push('', `# 찍고에 등록된 기기 정보 — ${device.name}`);
    for (const [label, value] of device.rows) lines.push(`- ${label}: ${value}`);
  } else {
    lines.push(
      '',
      '# 기기 정보',
      '등록된 사양이 없다. device 문단은 **사양 숫자를 쓰지 말고** 용량·크기·무게를 어떻게 따져 보면 되는지만 쓴다.',
      '⚠️ **사양이 없다는 말을 글에 쓰지 마라.** "자료에 등록된 사양이 없어서" 같은 문장은',
      '   읽는 사람에게 아무 뜻이 없다. 그냥 고를 때 볼 것만 적고 넘어가라.',
    );
  }

  // 체크리스트 표는 자료가 아니라 코드가 적어 둔 것이다. 안 알려 주면 문단이 표와 따로 논다
  const checklistCard = base.details[1]?.card;
  if (checklistCard) lines.push('', ...fixedTable('checklist', checklistCard));
  if (!device.rows.length && base.details[0]) {
    lines.push('', ...fixedTable('device', base.details[0].card));
  }

  if (note) lines.push('', '# 시세표에 적힌 조건', note);

  if (report) {
    lines.push(
      '',
      '# 찍고에 이미 올린 그 지역 시세 글 (재료)',
      '⚠️ 이 글은 **zzikko.co.kr 에 이미 공개돼 있다.** 문장을 그대로 가져오면 같은 글이 두 군데',
      '   있는 것이 되어 검색에서 둘 다 밀린다. **어떤 점이 눈에 띄는지만 참고하고, 문장은 새로 써라.**',
      '   표현·문단 구성·예로 든 기종 순서까지 다르게 가는 편이 좋다.',
      '',
      report.lead,
    );
    for (const block of report.blocks) lines.push('', `## ${block.heading}`, block.body);
    if (report.closing) lines.push('', report.closing);
  }

  lines.push(
    '',
    '# 쓸 문단',
    '- title: 글 제목',
    '- intro: 첫 문단',
    priceTables.length > 1
      ? `- priceNotes: 표 2~${priceTables.length} 앞에 하나씩 붙는 문단 ${priceTables.length - 1}개`
      : '- priceNotes: 빈 배열 (표가 한 장뿐이다)',
    '- comparison: 대표 기종 조건 비교',
    '- device: 기종 고를 때 확인할 것',
    '- checklist: 매장 상담에서 물어볼 것',
    '- outro: 마무리',
  );

  return lines.join('\n');
}
