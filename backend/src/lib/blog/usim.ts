/**
 * **알뜰폰 유심 요금제** 원고 — 주제 하나를 골라 요금제 목록을 글로 만든다.
 *
 * 시세·기종 원고와 다른 점이 둘 있다.
 *
 * 1. **고르는 자료가 DB 행이 아니라 '주제'다.** 요금제는 한 줄짜리 글감이 아니라
 *    "SKT 망" · "월 1만원 아래" 처럼 묶어야 글이 된다. 그래서 `TOPICS` 가 고정 목록이고,
 *    `source_id` 에는 그 번호가 들어간다.
 * 2. **금액을 양식 표기로 적지 않는다.** 요금제는 원 단위가 정본이다 — 8,900원을
 *    양식에 맞춰 "0.9만원" 이라고 쓰면 읽는 사람이 쓰는 말이 아니게 된다(`plainWon`).
 *
 * ⚠️ **자료가 남의 목록에서 온 것이다**(`mvno_plans`, 동네방네). 시세표는 올릴 때 사람이
 *    숫자를 확인하지만 여기는 그 단계가 없다. **받아 온 지 오래됐으면 글을 쓰지 말 것** —
 *    고르는 목록에 기준일을 같이 띄우는 이유가 그것이다.
 *
 * 공통 뼈대는 `draft.ts`, 종류 목록은 `kinds.ts` 참고.
 */
import * as z from 'zod';
import { lastSyncedAt, listPlans } from '../../repositories/plans.js';
import { badRequest, notFound } from '../http.js';
import type { MvnoPlan } from '../../types.js';
import type { BlogSkin } from './skins.js';
import {
  callWriter, commonRules, fixedTable, josa, linedPayload, pickText, plainWon, tablePlacement,
  type DraftCard, type DraftPayload, type DraftSection,
} from './draft.js';

/**
 * 글에서 뺄 판매처. **비워 두는 것이 정한 바다** (2026-12-21).
 *
 * ⚠️ 유료 광고에 올리지 않기로 한 판매처가 따로 있다(더원모바일 — 할인이 끝나면 값이 튀어
 *    모요와 붙으면 진다). **그 금지는 광고 전용이고 블로그 글에는 적용하지 않는다** —
 *    블로그는 롱테일 검색을 받는 자리라 오히려 목록이 많은 쪽이 쓸모 있다.
 *    광고 쪽 규칙이 바뀌어도 여기를 따라 고치지 말 것. 물어보고 고친다.
 */
const EXCLUDED_CARRIERS: string[] = [];

/** 표 한 장에 넣는 요금제 수. 표가 넘치면 글자가 읽히지 않는다 */
const PAGE = 10;
/** 표는 최대 4장 (`morePriceTexts` 가 3개까지다) */
const MAX_TABLES = 4;

interface Topic {
  id: number;
  name: string;
  /** 제목·문단에 쓸 한 줄 설명 */
  about: string;
  pick: (plan: MvnoPlan) => boolean;
}

/**
 * 고를 수 있는 주제.
 *
 * ⚠️ **번호를 바꾸거나 중간에 끼워 넣지 말 것.** 이미 만든 원고의 `source_id` 에 적혀 있다.
 *    새 주제는 뒤에 번호를 붙인다.
 */
const TOPICS: Topic[] = [
  { id: 1, name: 'SKT 망 알뜰폰 요금제', about: 'SKT 망을 쓰는 알뜰폰 요금제', pick: (p) => p.network === 'SKT' },
  { id: 2, name: 'KT 망 알뜰폰 요금제', about: 'KT 망을 쓰는 알뜰폰 요금제', pick: (p) => p.network === 'KT' },
  { id: 3, name: 'LG U+ 망 알뜰폰 요금제', about: 'LG U+ 망을 쓰는 알뜰폰 요금제', pick: (p) => p.network === 'LG U+' },
  { id: 4, name: '월 1만원 아래 알뜰폰 요금제', about: '월 납부액이 1만원을 넘지 않는 요금제', pick: (p) => p.monthlyFee < 10000 },
  { id: 5, name: '데이터 무제한 알뜰폰 요금제', about: '데이터를 무제한으로 주는 요금제', pick: (p) => p.unlimited },
  { id: 6, name: '5G 알뜰폰 요금제', about: '5G 를 쓰는 알뜰폰 요금제', pick: (p) => p.tech === '5G' },
];

const usable = (plans: MvnoPlan[]) => plans.filter((plan) => !EXCLUDED_CARRIERS.includes(plan.carrier));

/** 데이터 한 줄 — 화면용 문장이 있으면 그걸 쓴다 (`11GB+일2` 처럼 우리가 못 만드는 표기다) */
const dataLabel = (plan: MvnoPlan) => plan.dataText || (plan.unlimited ? '무제한' : '-');

/**
 * 할인이 끝난 뒤 요금. **이 글의 핵심이다.**
 *
 * 알뜰폰은 첫 몇 달만 싸고 그 뒤에 올라가는 요금제가 많다. 지금 요금만 적은 글은
 * 사람을 잘못 이끈다 — 우리 DB 에는 `promo_months` · `fee_after_promo` 가 들어 있으니 쓴다.
 */
const hasPromo = (plan: MvnoPlan) =>
  plan.promoMonths !== null && plan.feeAfterPromo !== null && plan.feeAfterPromo > plan.monthlyFee;

const afterLabel = (plan: MvnoPlan) =>
  hasPromo(plan) ? `${plan.promoMonths}개월 뒤 ${plainWon(plan.feeAfterPromo!)}` : '그대로';

/** 데이터 구간별 최저 요금 — 얼마나 쓰느냐로 고르게 해 주는 표 */
const BANDS: { name: string; pick: (plan: MvnoPlan) => boolean }[] = [
  { name: '무제한', pick: (p) => p.unlimited },
  { name: '월 50GB 이상', pick: (p) => !p.unlimited && (p.dataGb ?? 0) >= 50 },
  { name: '월 10~50GB', pick: (p) => !p.unlimited && (p.dataGb ?? 0) >= 10 && (p.dataGb ?? 0) < 50 },
  { name: '월 3~10GB', pick: (p) => !p.unlimited && (p.dataGb ?? 0) >= 3 && (p.dataGb ?? 0) < 10 },
  { name: '월 3GB 미만', pick: (p) => !p.unlimited && (p.dataGb ?? 0) > 0 && (p.dataGb ?? 0) < 3 },
];

export interface UsimDraft extends DraftPayload {
  /** 표마다 든 요금제 이름 — 모델에게 어느 표에 무엇이 있는지 알려 주는 데 쓴다 */
  priceTables: string[][];
}

/** 고를 수 있는 주제 목록. **몇 개가 걸리는지와 기준일을 같이 보여 준다** */
export async function listSources() {
  const [plans, syncedAt] = await Promise.all([listPlans(), lastSyncedAt('dnbn')]);
  const pool = usable(plans);
  const asOf = syncedAt ? String(syncedAt).slice(0, 10) : '받아온 적 없음';
  return TOPICS.map((topic) => ({
    id: topic.id,
    label: `${topic.name} (${pool.filter(topic.pick).length}개 · ${asOf} 기준)`,
  }));
}

async function load(topicId: number) {
  const topic = TOPICS.find((item) => item.id === topicId);
  if (!topic) throw notFound('요금제 주제');
  const [plans, syncedAt] = await Promise.all([listPlans(), lastSyncedAt('dnbn')]);
  const picked = usable(plans).filter(topic.pick).sort((a, b) => a.monthlyFee - b.monthlyFee);
  if (!picked.length) {
    throw badRequest('이 주제에 해당하는 요금제가 없습니다. 어드민에서 요금제를 먼저 받아오세요.');
  }
  return { topic, plans: picked, asOf: syncedAt ? String(syncedAt).slice(0, 10) : '' };
}

export function buildDraft(topic: Topic, plans: MvnoPlan[], asOf: string): UsimDraft {
  const source = asOf ? `찍고 알뜰폰 요금제 · ${asOf} 기준` : '찍고 알뜰폰 요금제';
  const columns = ['요금제', '망', '데이터', '음성', '월 요금'];
  const line = (plan: MvnoPlan) => [
    `${plan.carrier} ${plan.name}`.slice(0, 40),
    plan.network || '-',
    dataLabel(plan),
    plan.voice || '-',
    plainWon(plan.monthlyFee),
  ];

  const cards: DraftCard[] = [];
  for (let start = 0; start < plans.length && cards.length < MAX_TABLES; start += PAGE) {
    const page = plans.slice(start, start + PAGE);
    cards.push({
      title: `${topic.name}${plans.length > PAGE ? ` (${cards.length + 1})` : ''}`,
      source, columns, rows: page.map(line),
    });
  }
  /** 표에 실제로 들어간 것만 — 모델에게 넘기는 자료도 여기에 맞춘다 */
  const shown = plans.slice(0, cards.length * PAGE);

  const morePrices: DraftSection[] = cards.slice(1).map((card) => ({
    text: `다음 표에는 ${card.rows[0]?.[0] ?? '다음 요금제'}부터 이어지는 요금제를 모았어요. 월 요금이 낮은 순서라, 데이터가 더 필요하면 아래쪽까지 같이 보세요.`,
    card,
  }));

  const bandRows = BANDS.map((band) => {
    const best = shown.find(band.pick);
    return best
      ? [band.name, `${best.carrier} ${best.name}`.slice(0, 40), plainWon(best.monthlyFee), afterLabel(best)]
      : null;
  }).filter((row): row is string[] => row !== null);

  const cheapest = shown[0]!;
  const promos = shown.filter(hasPromo).slice(0, 8);

  const promoSection: DraftSection = {
    text: promos.length
      ? `표에 적힌 월 요금 중에는 할인 기간이 끝나면 올라가는 것이 있어요. 예를 들어 ${promos[0]!.carrier} ${promos[0]!.name}은 지금 ${plainWon(promos[0]!.monthlyFee)}이지만 ${promos[0]!.promoMonths}개월이 지나면 ${plainWon(promos[0]!.feeAfterPromo!)}이 돼요. 쓰려는 기간이 할인 기간보다 길다면 할인이 끝난 뒤 요금으로 비교하는 게 맞아요. 아래 표에 지금 요금과 이후 요금을 같이 적어뒀어요.`
      : '표에 적힌 월 요금은 지금 내는 금액이에요. 할인 기간이 따로 적혀 있지 않은 요금제라도 가입 전에 약정이나 유지 조건이 있는지는 한 번 확인하는 게 좋아요. 아래 표에 가입 전에 짚어볼 항목을 정리했어요.',
    card: promos.length
      ? {
          title: '할인이 끝난 뒤 요금',
          source,
          columns: ['요금제', '지금 요금', '할인 기간', '이후 요금'],
          rows: promos.map((plan) => [
            `${plan.carrier} ${plan.name}`.slice(0, 40),
            plainWon(plan.monthlyFee),
            `${plan.promoMonths}개월`,
            plainWon(plan.feeAfterPromo!),
          ]),
        }
      : {
          title: '가입 전에 확인할 항목',
          source: '알뜰폰 가입 체크리스트',
          columns: ['항목', '확인 내용'],
          rows: [
            ['할인 기간', '지금 요금이 몇 개월까지인지'],
            ['약정과 위약금', '중간에 해지할 때 내는 금액'],
            ['데이터 소진 후', '다 쓴 뒤 속도 제한 여부'],
          ],
        },
  };

  const checklist: DraftSection = {
    text: '번호를 그대로 옮길 계획이라면 지금 통신사에서 남은 약정과 단말기 할부금을 먼저 확인하세요. 유심은 배송받아 직접 끼우는 방식이 많아서, 개통하는 날 쓰던 휴대폰이 잠깐 멈출 수 있어요. 자급제 휴대폰이 아니라면 통신사 잠금이 풀려 있는지도 같이 확인해두면 좋아요.',
    card: {
      title: '유심 개통 전 확인할 항목',
      source: '알뜰폰 개통 체크리스트',
      columns: ['항목', '확인 내용'],
      rows: [
        ['기존 약정', '남은 기간과 위약금'],
        ['단말기 할부금', '번호이동해도 그대로 남는다'],
        ['유심 종류', '일반 유심 / eSIM 지원 여부'],
        ['명의와 결제', '본인 명의 확인과 자동이체 등록'],
      ],
    },
  };

  return linedPayload({
    title: `${topic.name} 정리${asOf ? ` (${asOf} 기준)` : ''}`,
    intro: `${josa(topic.about, '을/를')} 월 요금이 낮은 순서로 정리했어요. 아래 표에 요금제 이름과 망, 데이터, 음성, 월 요금을 함께 적었어요. 월 요금만 보고 고르기보다 평소 쓰는 데이터량을 먼저 정해두면 비교가 쉬워져요.`,
    card: cards[0]!,
    morePrices,
    middle: bandRows.length
      ? `데이터를 얼마나 쓰는지에 따라 고를 요금제가 달라져요. 아래 표는 구간별로 가장 낮은 요금을 하나씩 모은 거예요. 지금 쓰는 요금제의 한 달 데이터 사용량을 확인하고 그 구간부터 보세요.`
      : '',
    comparison: bandRows.length
      ? {
          title: '데이터 구간별 최저 요금',
          source,
          columns: ['데이터', '요금제', '월 요금', '할인 뒤'],
          rows: bandRows,
        }
      : null,
    details: [promoSection, checklist],
    outro: `표에 적힌 금액은 ${asOf || '목록을 받아온 날'} 기준이라 가입 시점에 달라질 수 있어요. 마음에 드는 요금제를 찾았다면 가입 안내 페이지에서 지금 조건을 다시 확인하고, 데이터와 음성이 평소 쓰는 양에 맞는지 한 번 더 보세요.`,
    links: [],
    priceTables: cards.map((card) => card.rows.map(([name]) => name ?? '')),
  });
}

/** 틀 문장만 (모델 없이) */
export async function build(topicId: number) {
  const { topic, plans, asOf } = await load(topicId);
  return buildDraft(topic, plans, asOf);
}

const paragraph = z.string();

const DraftSchema = z.object({
  title: z.string().describe('검색에 걸릴 블로그 글 제목. 주제와 기준일을 넣는다. 40자 안쪽.'),
  intro: paragraph.describe('첫 문단. 어떤 요금제를 어떤 순서로 모았는지. 3~5문장.'),
  priceNotes: z
    .array(paragraph)
    .describe('이어지는 표마다 하나씩, 그 표 **바로 앞**에 붙는 문단. 각 2~4문장.'),
  bands: paragraph.describe('데이터 구간별로 고르는 법. 바로 뒤에 구간별 표가 온다. 3~5문장.'),
  promo: paragraph.describe('할인 기간이 끝난 뒤 요금 이야기. 구체적인 요금제를 예로 든다. 3~5문장.'),
  checklist: paragraph.describe('유심 개통 전에 확인할 것. 번호이동·약정·유심 종류 중심. 3~5문장.'),
  outro: paragraph.describe('마무리 문단. 기준일이 있으니 가입 전에 다시 확인하라는 쪽으로. 2~4문장.'),
});

export async function write(topicId: number, skin: BlogSkin) {
  const { topic, plans, asOf } = await load(topicId);
  const base = buildDraft(topic, plans, asOf);
  const { parsed, usage, model } = await callWriter(
    DraftSchema,
    buildPrompt(topic, plans, asOf, skin, base),
  );
  const priceNotes = Array.from(
    { length: Math.max(0, base.priceTables.length - 1) },
    (_, i) => (parsed.priceNotes[i] ?? '').trim(),
  );
  return {
    ...base,
    title: parsed.title.trim().slice(0, 200) || base.title,
    intro: pickText(parsed.intro.trim(), base.intro),
    // 표가 없으면 문단도 없어야 한다
    middle: base.comparison ? pickText(parsed.bands.trim(), base.middle) : '',
    outro: pickText(parsed.outro.trim(), base.outro),
    morePrices: base.morePrices.map((item, index) => ({
      ...item,
      text: pickText(priceNotes[index] ?? '', item.text),
    })),
    details: base.details.map((item, index) => ({
      ...item,
      text: pickText([parsed.promo.trim(), parsed.checklist.trim()][index] ?? '', item.text),
    })),
    usage,
    model,
  };
}

function buildPrompt(
  topic: Topic,
  plans: MvnoPlan[],
  asOf: string,
  skin: BlogSkin,
  base: UsimDraft,
): string {
  const { priceTables } = base;
  const shown = plans.slice(0, priceTables.length * PAGE);
  const lines: string[] = [];

  lines.push(
    '너는 알뜰폰 요금제를 정리해 올리는 네이버 블로그를 운영한다.',
    `아래 자료로 **${topic.name}** 글의 문단들을 쓴다.`,
    '',
    // 요금제는 원 단위가 정본이라 **양식의 금액 표기를 따르지 않는다**(`plainWon` 주석 참고)
    ...commonRules(skin, '8,900원 · 23,100원 처럼 원 단위에 쉼표를 넣어 적는다.'),
    '',
    '# 이 글에서 특히 지킬 것',
    'A. **월 요금은 포인트를 빼지 않은 납부액이다.** "0원 요금제" 같은 표현을 쓰지 마라.',
    'B. **할인 기간이 끝난 뒤 요금을 빼놓고 지금 요금만 말하지 마라.** 아래 자료에 적혀 있다.',
    'C. **어느 요금제가 제일 좋다고 단정하지 마라.** 쓰는 데이터량에 따라 다르다는 식으로 쓴다.',
    'D. 판매처 이름은 자료에 적힌 대로만 쓴다. 평판이나 후기를 지어내지 마라.',
    '',
    ...tablePlacement(priceTables),
  );

  lines.push('', `# ${topic.name} — 월 요금 낮은 순${asOf ? ` (${asOf} 기준)` : ''}`);
  for (const plan of shown) {
    const bits = [
      `데이터 ${dataLabel(plan)}`,
      plan.voice ? `음성 ${plan.voice}` : '',
      plan.sms ? `문자 ${plan.sms}` : '',
      plan.tech,
    ].filter(Boolean);
    lines.push(
      `- ${plan.carrier} ${plan.name} (${plan.network || '망 미기재'}): ${plainWon(plan.monthlyFee)}` +
        ` — ${bits.join(' / ')}${hasPromo(plan) ? ` · ${afterLabel(plan)}` : ''}`,
    );
  }

  const promos = shown.filter(hasPromo);
  if (promos.length) {
    lines.push(
      '',
      `# 할인이 끝나면 올라가는 요금제 ${promos.length}개`,
      'promo 문단은 이 중 하나를 **이름과 숫자를 들어** 예로 든다.',
    );
    for (const plan of promos.slice(0, 8)) {
      lines.push(
        `- ${plan.carrier} ${plan.name}: 지금 ${plainWon(plan.monthlyFee)} → ${plan.promoMonths}개월 뒤 ${plainWon(plan.feeAfterPromo!)}`,
      );
    }
  } else {
    lines.push('', '# 할인 기간', '할인 기간이 적힌 요금제가 자료에 없다. promo 문단은 **구체적인 요금제를 들지 말고**, 가입 전에 할인 기간과 약정을 어떻게 확인하면 되는지만 써라.');
  }

  const bands = BANDS.map((band) => ({ band, best: shown.find(band.pick) })).filter((item) => item.best);
  if (bands.length) {
    lines.push('', '# 데이터 구간별 최저 요금 (bands 문단이 가리키는 표)');
    for (const { band, best } of bands) {
      lines.push(`- ${band.name}: ${best!.carrier} ${best!.name} ${plainWon(best!.monthlyFee)} (${afterLabel(best!)})`);
    }
  }

  // 체크리스트 표는 코드가 적어 둔 것이다 — 안 알려 주면 문단이 엉뚱한 이야기를 한다
  if (base.details[1]) lines.push('', ...fixedTable('checklist', base.details[1].card));
  if (!promos.length && base.details[0]) lines.push('', ...fixedTable('promo', base.details[0].card));

  lines.push(
    '',
    '# 쓸 문단',
    '- title: 글 제목',
    '- intro: 첫 문단',
    priceTables.length > 1
      ? `- priceNotes: 표 2~${priceTables.length} 앞에 하나씩 붙는 문단 ${priceTables.length - 1}개`
      : '- priceNotes: 빈 배열 (표가 한 장뿐이다)',
    bands.length ? '- bands: 데이터 구간별로 고르는 법' : '- bands: 빈 문자열',
    '- promo: 할인이 끝난 뒤 요금',
    '- checklist: 유심 개통 전 확인할 것',
    '- outro: 마무리',
  );

  return lines.join('\n');
}
