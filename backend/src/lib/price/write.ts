import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { WRITE_MODEL, anthropic, type Usage } from '../anthropic.js';
import { specRows } from '../blog/spec.js';
import { badRequest } from '../http.js';
import { money } from '../sise/write.js';
import { lowestOf } from './collect.js';
import type { ModelPriceCell, ModelPriceRow, PhoneSpec, SiseSections } from '../../types.js';

/**
 * 기종 가격 글의 해설을 쓴다. 표와 숫자는 코드가 만들고 여기서는 문장만 받는다.
 */

const ReportSchema = z.object({
  summary: z.string().describe('검색 결과에 뜰 두 문장 요약. 160자 안쪽. 날짜는 넣지 않는다.'),
  lead: z.string().describe('도입 3~4문장.'),
  blocks: z
    .array(
      z.object({
        heading: z.string().describe('소제목. 20자 안쪽. 내용이 드러나게.'),
        body: z.string().describe('문단 2~3개. 줄바꿈 두 번으로 문단을 나눈다.'),
      }),
    )
    .describe('본문 4덩어리. "글의 뼈대" 순서를 따른다.'),
  closing: z.string().describe('마무리 2~3문장.'),
});

const MAX_TOKENS = 16000;

/** 원 → '125만 4,000원' */
export function won(value: number): string {
  const man = Math.floor(value / 10000);
  const rest = value % 10000;
  return `${man}만${rest ? ` ${rest.toLocaleString('ko-KR')}` : ''}원`;
}

/** 검색하는 말('갤럭시 S26 스펙', '성지 가격')이 그대로 들어가게 코드가 짓는다. 날짜는 넣지 않는다 */
export const reportTitle = (name: string) => `${name} 스펙과 성지 가격 — 최신 정보 알아보기`;

const cellText = (label: string, cell: ModelPriceCell | null) =>
  cell
    ? `${label} ${money(cell.price)} (${cell.carriers.join(' / ')}${cell.plans.length ? `, 요금제 ${cell.plans.join(' 또는 ')}` : ''})`
    : `${label} 값 없음`;

const placeOf = (row: ModelPriceRow) => `${row.region}${row.storage ? ` ${row.storage}` : ''}`;

/** 글에 쓸 비교값. 모델에게 세게 하면 틀리므로 문장으로 만들어 넘긴다 */
export function priceFacts(spec: PhoneSpec, prices: ModelPriceRow[]): string[] {
  const facts: string[] = [];
  const low = lowestOf(prices[0]!);
  const high = lowestOf(prices[prices.length - 1]!);
  const at = (price: number) => prices.filter((row) => lowestOf(row) === price);

  facts.push(`모은 지역은 ${prices.length}곳이다.`);
  if (low === high) {
    facts.push(`모든 지역의 가장 싼 값이 ${money(low)}으로 같다.`);
  } else {
    facts.push(`손님에게 가장 유리한 값은 ${at(low).map(placeOf).join(', ')}의 ${money(low)}이다.`);
    facts.push(`지역별로 가장 싼 값끼리 견주면 손님에게 가장 불리한 곳은 ${at(high).map(placeOf).join(', ')}의 ${money(high)}이다.`);
    facts.push(`두 값은 ${high - low}만원 차이다.`);
  }

  const payback = prices.filter((row) => lowestOf(row) < 0);
  if (payback.length) facts.push(`페이백이 나온 지역은 ${prices.length}곳 중 ${payback.length}곳이다: ${payback.map((row) => row.region).join(', ')}.`);
  else facts.push('페이백이 나온 지역은 없다.');

  const pairs = prices.filter((row) => row.move && row.change);
  if (pairs.length) {
    const moveWins = pairs.filter((row) => row.move!.price < row.change!.price).length;
    const changeWins = pairs.filter((row) => row.change!.price < row.move!.price).length;
    facts.push(
      `번호이동과 기기변경이 둘 다 있는 ${pairs.length}곳 가운데 번호이동이 싼 곳 ${moveWins}곳, 기기변경이 싼 곳 ${changeWins}곳, 같은 곳 ${pairs.length - moveWins - changeWins}곳이다.`,
    );
  }

  // 값이 같은 통신사는 양쪽에 다 센다
  const wins = new Map<string, number>();
  for (const row of prices) for (const carrier of row.move?.carriers ?? []) wins.set(carrier, (wins.get(carrier) ?? 0) + 1);
  if (wins.size) {
    const ranked = [...wins].sort((a, b) => b[1] - a[1]).map(([carrier, count]) => `${carrier} ${count}곳`);
    facts.push(`번호이동에서 그 통신사가 가장 유리한 지역 수: ${ranked.join(', ')}.`);
  }

  if (spec.retailPrice > 0) {
    facts.push(`출고가는 ${won(spec.retailPrice)}이다.`);
    // 페이백은 출고가에서 빼면 뜻이 이상한 금액이 된다
    if (low >= 0) facts.push(`출고가와 가장 낮은 할부원금의 차이는 ${won(spec.retailPrice - low * 10000)}이다.`);
  }
  if (new Set(prices.map((row) => row.storage)).size > 1) {
    facts.push('시세표마다 적힌 용량이 다르거나 용량을 적지 않은 곳이 있다. 값을 견줄 때 용량도 확인해야 한다.');
  }
  return facts;
}

export function buildPrompt(spec: PhoneSpec, prices: ModelPriceRow[]): string {
  const specs = specRows(spec);
  return [
    `너는 휴대폰 시세를 오래 지켜본 IT 블로거다. 커뮤니티 "찍고"에 **${spec.name}**의 스펙과 지역별 성지 가격을 묶은 글을 쓴다.`,
    '',
    '## 문체',
    '- 존댓말로 말하듯이 쓴다. 문장이 이어지는 문단으로 쓰고 항목을 늘어놓지 마라.',
    '- "역대급", "지금이 기회", "무조건" 같은 과장은 쓰지 마라.',
    '- 소제목은 내용이 드러나게 짓는다.',
    '',
    '## 절대 지킬 것',
    '- **아래 주어진 숫자와 스펙만 쓴다.** 네가 아는 이 기종의 사양·평가·소문을 보태지 마라.',
    '- 스펙이 무엇에 좋은지는 상식선에서 풀어 써도 된다. 없는 기능, 사용 시간, 다른 기종·전작과의 비교는 쓰지 마라.',
    '- "할부원금"은 손님이 내는 기기 값이고, "페이백"은 기기 값을 다 빼고도 남아 손님이 돌려받는 돈이다.',
    '  **둘은 한 조건에 같이 붙지 않는다.** "페이백이 커도 할부원금이 높으면" 같은 말은 틀린 말이다.',
    '- 페이백은 "크다/작다", 할부원금은 "낮다/높다"로 쓴다. 페이백을 두고 "값이 높다"고 쓰지 마라.',
    '- 값을 말할 때는 지역과 가입유형을 같이 적는다. 통신사가 "/" 로 둘 이상이면 값이 같은 것이니 하나만 싸다고 쓰지 마라.',
    '- 지역마다 시세표의 날짜와 요금제 조건이 다르다. **"전국 최저가", "여기가 제일 싸다" 라고 단정하지 말고** "모은 지역 가운데" 라고 쓴다.',
    '- 연·월·일을 적지 마라. 기준일은 화면이 따로 보여 준다. 출시 시기(연·월)만 예외다.',
    '- 매장 이름, 링크, 일반 매장의 가격은 쓰지 마라. 우리가 가진 자료가 아니다.',
    '- "표에 따르면", "자료가 없어서", "목록" 처럼 이 지시문이나 자료 사정을 가리키는 말을 쓰지 마라.',
    '- 스펙표와 지역별 가격표는 화면이 따로 그린다. 표의 줄을 하나씩 읽어 주지 말고 눈여겨볼 것만 골라 쓴다.',
    '',
    `## ${spec.name} 스펙`,
    `- 출시: ${spec.releaseDate}`,
    ...specs.map(([label, value]) => `- ${label}: ${value}`),
    '',
    '## 계산해둔 값',
    ...priceFacts(spec, prices).map((fact) => `- ${fact}`),
    '',
    '## 지역별 가장 싼 조건',
    ...prices.map((row) => `- ${placeOf(row)}: ${cellText('번호이동', row.move)} · ${cellText('기기변경', row.change)}`),
    '',
    '## 성지가 싼 이유 (설명용 배경)',
    '휴대폰 값은 출고가에서 공시지원금을 빼고, 판매점이 쓰는 추가지원금을 더 뺀 금액이다. 성지는 추가지원금을 크게 써서 할부원금을 낮추거나 페이백을 준다.',
    '',
    '## 글의 뼈대 (blocks 를 이 순서로. 아래 말을 소제목으로 그대로 쓰지 마라)',
    '1. 스펙에서 눈여겨볼 점 — 어떤 사람에게 맞는지까지.',
    '2. 출고가와 지금 성지 가격 — 모은 지역 가운데 어느 선인지.',
    '3. 지역과 가입유형에 따른 차이 — 번호이동과 기기변경 중 무엇이 나은지.',
    '4. 가입 전에 확인할 것 — 할부원금, 요금제와 유지 기간, 용량.',
    '',
    '## 쓸 것',
    `- summary: 두 문장. "${spec.name}"과 "성지 가격"이 들어가게.`,
    '- lead 3~4문장, blocks 4덩어리(문단 2~3개씩), closing 2~3문장. 재고와 조건은 바뀔 수 있으니 확인하라는 당부까지.',
  ].join('\n');
}

export async function writeModelReport(
  spec: PhoneSpec,
  prices: ModelPriceRow[],
): Promise<{ summary: string; sections: SiseSections; usage: Usage; model: string }> {
  const client = anthropic();
  if (!client) throw badRequest('ANTHROPIC_API_KEY 가 없어 글을 쓸 수 없습니다.');

  const format = zodOutputFormat(ReportSchema);
  const response = await client.messages.create({
    model: WRITE_MODEL,
    max_tokens: MAX_TOKENS,
    output_config: { format },
    messages: [{ role: 'user', content: buildPrompt(spec, prices) }],
  });
  if (response.stop_reason === 'refusal') throw badRequest('이 내용으로는 글을 쓸 수 없습니다.');
  if (response.stop_reason === 'max_tokens') throw badRequest('글이 길어 중간에 잘렸습니다. 다시 눌러주세요.');

  let parsed: z.infer<typeof ReportSchema>;
  try {
    parsed = format.parse(response.content.map((block) => (block.type === 'text' ? block.text : '')).join(''));
  } catch {
    throw badRequest('글을 쓰지 못했습니다. 다시 눌러주세요.');
  }
  return {
    summary: parsed.summary.trim().slice(0, 300),
    sections: {
      lead: parsed.lead.trim(),
      blocks: parsed.blocks
        .map((block) => ({ heading: block.heading.trim(), body: block.body.trim() }))
        .filter((block) => block.heading && block.body)
        .slice(0, 8),
      closing: parsed.closing.trim(),
    },
    usage: response.usage,
    model: WRITE_MODEL,
  };
}
