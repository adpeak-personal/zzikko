/**
 * 블로그 원고의 **공통 뼈대.**
 *
 * 원고 종류가 셋이다(성지 시세 · 기종 · 유심). 종류가 무엇이든 **작업기가 받는 모양은 하나**다 —
 * 작업기(`py/blog_writer/run_login.py` 의 `_write_queued_draft`)는 원고가 무슨 글인지 모르고
 * payload 에서 문단과 표를 꺼내 순서대로 찍을 뿐이다. 그래서 새 종류를 더할 때
 * **작업기는 한 줄도 고치지 않는다.** 여기 `DraftPayload` 모양만 맞추면 된다.
 *
 * 종류별로 다른 것(무슨 자료를 쓰고 어떤 표를 그리는지)은 `sise.ts` · `spec.ts` · `usim.ts` 에 있고,
 * `kinds.ts` 가 그 셋을 한 목록으로 묶는다.
 *
 * ⚠️ **숫자는 코드가 계산해 넣어 준다.** 가격을 모델에게 맡기면 환각으로 틀어지고,
 *    시세·요금 글에서 그건 오타가 아니라 사고다. 모델은 해설 문단만 쓴다.
 */
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type * as z from 'zod';
import { WRITE_MODEL, anthropic, type Usage } from '../anthropic.js';
import { badRequest } from '../http.js';
import { money, type BlogSkin } from './skins.js';

/** 작업기가 그림으로 그리는 표 한 장. 칸은 **이미 글자**다 — 작업기는 계산하지 않는다 */
export interface DraftCard {
  title: string;
  /** 표 아래 작게 적히는 출처 */
  source: string;
  columns: string[];
  rows: string[][];
}

/** 문단 하나 + 그 **바로 뒤에** 오는 표 한 장 */
export interface DraftSection {
  text: string;
  card: DraftCard;
}

/** `title` 이 비면 주소를 그대로 적고, 있으면 주소 위에 설명 줄로 적는다 */
export interface DraftLink {
  title: string;
  url: string;
}

/**
 * 작업기와 어드민 미리보기가 **같이 읽는** 원고 모양.
 *
 * 올라가는 차례는 이렇다 (작업기 `_write_queued_draft`, 화면 `BlogDraftAdmin.layout`):
 *
 *   제목 이미지 → intro + card → morePrices[] → middle + comparison → details[] → outro → links
 *
 * 제목 이미지는 여기 없다 — 제목·양식·번호로 `/admin/blog/drafts/:id/cover.png` 가 그때 그린다
 * (프론트 `lib/blog-cover.tsx`).
 *
 * ⚠️ **셋 중 한 곳만 고치지 말 것.** 차례를 바꾸면 세 군데(여기 · 작업기 · 화면)가 같이 움직여야 한다.
 */
export interface DraftPayload {
  title: string;
  intro: string;
  /** intro 바로 뒤에 오는 대표 표 */
  card: DraftCard;
  /** 이어지는 표들. 표마다 앞에 붙는 문단이 하나씩 */
  morePrices: DraftSection[];
  middle: string;
  /**
   * `middle` 뒤에 오는 표. **없으면 `null`** — 빈 표를 넘기면 작업기가 칸 없는 그림을 그린다
   * (파이썬에서는 행이 0개인 dict 도 참이다).
   */
  comparison: DraftCard | null;
  details: DraftSection[];
  outro: string;
  links: DraftLink[];
}

/**
 * 문장마다 줄을 바꾼다. 미리보기(`split('\n')`)와 작업기(`splitlines()`) 둘 다
 * **줄 하나를 문단 하나로** 읽으므로, 여기서 끊어 두면 네이버에도 같은 모양으로 들어간다.
 * 줄마다 따로 끊으므로 이미 바뀐 글에 또 걸어도 결과가 같다.
 *
 * ⚠️ **마침표 앞이 숫자면 끊지 않는다** — `2026. 12. 20.` 같은 날짜가 세 줄로 갈라진다.
 * ⚠️ **사람이 '고치기' 에서 적은 글에는 걸지 않는다**(`updateDraft`). 거기서 두 문장을
 *    한 줄에 붙여 두었다면 그렇게 두려는 것이다 — 저장할 때마다 다시 끊으면 손댈 수가 없다.
 */
export function sentenceLines(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim().replace(/(?<![0-9])([.!?])\s+(?=\S)/g, '$1\n'))
    .filter(Boolean)
    .join('\n');
}

/** 모델이 쓴 문단은 줄을 바꿔서, 못 쓴 칸은 틀 문장(이미 바뀐 것)으로 */
export const pickText = (written: string, fallback: string) =>
  written ? sentenceLines(written) : fallback;

/**
 * 틀 문장도 모델이 쓴 글과 **같은 모양**으로 나가야 한다 — 문단을 문장마다 끊는다.
 * 한쪽만 걸면 모델을 못 부른 원고만 통짜로 나간다.
 */
export function linedPayload<T extends DraftPayload>(draft: T): T {
  return {
    ...draft,
    intro: sentenceLines(draft.intro),
    middle: sentenceLines(draft.middle),
    outro: sentenceLines(draft.outro),
    morePrices: draft.morePrices.map((item) => ({ ...item, text: sentenceLines(item.text) })),
    details: draft.details.map((item) => ({ ...item, text: sentenceLines(item.text) })),
  };
}

/**
 * **만원 단위** 금액을 그 양식대로. 시세는 만원 단위로 들어온다 (25 → "25만원").
 * 출고가처럼 원 단위로 가진 값은 `/ 10000` 해서 넘긴다 (1,598,000 → "159.8만원").
 */
export const skinMoney = (skin: BlogSkin | undefined, manwon: number) =>
  skin ? money(skin, manwon) : `${manwon}만 원`;

/**
 * **원 단위** 금액. 양식을 따르지 않는다.
 *
 * ⚠️ 유심 요금제는 원 단위가 정본이다. 8,900원을 양식에 맞춰 "0.9만원" 으로 적으면
 *    읽는 사람이 쓰는 말이 아니게 된다. 그래서 요금제 글만 이쪽을 쓴다.
 */
export const plainWon = (won: number) => `${Math.round(won).toLocaleString('ko-KR')}원`;

/**
 * 앞 낱말에 맞는 **조사**를 붙인다. `josa('아이폰 17e', '을/를')` → `아이폰 17e를`
 *
 * 틀 문장은 기종 이름·주제 이름을 그대로 끼워 넣는다. 조사를 하나로 박아 두면
 * "SKT 망 알뜰폰 요금제을" · "아이폰 17e을" 처럼 **블로그에 그대로 올라간다.**
 * 모델이 쓴 문단은 모델이 알아서 맞추므로, 이 함수는 틀 문장 전용이다.
 */
export function josa(word: string, pair: string): string {
  const [withBatchim = '', without = ''] = pair.split('/');
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0);
  let batchim: boolean;
  if (code >= 0xac00 && code <= 0xd7a3) batchim = (code - 0xac00) % 28 !== 0;
  // 숫자는 읽는 소리로 — 영·일·삼·육·칠·팔은 받침이 있고 이·사·오·구는 없다
  else if (last >= '0' && last <= '9') batchim = '013678'.includes(last);
  // 알파벳도 읽는 소리로 — 엘·엠·엔만 받침이 있다 (에스·엑스·이 …)
  else if (/[a-z]/i.test(last)) batchim = 'lmn'.includes(last.toLowerCase());
  // 기호로 끝나면 알 수 없다. 받침 없는 쪽이 덜 어색하다
  else batchim = false;
  return `${word}${batchim ? withBatchim : without}`;
}

/** 양식별 말투를 모델이 알아듣게 풀어 적는다 */
const TONE: Record<BlogSkin['tone'], string> = {
  합니다체: '"~입니다 / ~합니다" 로 끝맺는다. 공손하고 차분하게.',
  해요체: '"~이에요 / ~해요" 로 끝맺는다. 말을 걸듯 부드럽게.',
  간결체:
    '"~다" 로 끝맺는 평서체로 짧게 쓴다. 독자에게 반말을 하는 게 아니라, 신문 기사처럼 담백하게 적는 것이다.',
};

/**
 * **어느 종류의 글이든 똑같이 지켜야 하는 것.** 종류별 프롬프트 맨 앞에 붙인다.
 *
 * 여기 모아 둔 이유: 종류가 셋으로 늘면서 같은 금지 사항을 세 군데에 적게 됐다.
 * 하나를 고치고 둘을 잊으면, 어느 종류의 글에서만 매장 이름이 나오는 식이 된다.
 *
 * `moneyRule` 은 종류마다 다르다 — 시세·기종은 양식 표기(만원 단위), 유심은 원 단위다.
 */
export function commonRules(skin: BlogSkin, moneyRule: string): string[] {
  return [
    '# 이 블로그의 글버릇',
    `- 말투: ${TONE[skin.tone]}`,
    `- 금액: ${moneyRule} 이 표기에서 벗어나지 마라.`,
    '',
    '# 반드시 지킬 것',
    '1. **숫자는 아래 자료에 있는 것만 쓴다.** 없는 가격·사양·날짜를 지어내지 마라.',
    '2. 표는 코드가 그려 붙인다. 문단 안에 표나 목록을 만들지 마라 — 줄글로만 쓴다.',
    '3. 링크를 쓰지 마라. 주소는 코드가 넣는다.',
    '4. 매장 이름·주소·연락처를 쓰지 마라. 우리가 가진 자료가 아니다.',
    '5. 일반 매장이 얼마라는 숫자를 쓰지 마라. 비교할 자료가 없다.',
    '6. "제가 조사한 바로는", "원문에 따르면" 같은 말을 쓰지 마라.',
    '7. 할인 조건(요금제·부가서비스·유지 기간)을 빼놓고 가격만 말하지 마라.',
    '8. **우리 쪽 사정을 글에 쓰지 마라.** 무엇이 등록돼 있고 없는지, 표가 몇 장인지, 자료를',
    '   어디서 받았는지는 읽는 사람이 알 수도 없고 알 필요도 없다. 모르는 건 그냥 빼고 쓴다.',
    '9. **표를 읽어 주는 문단을 쓰지 마라.** 표는 문단 바로 아래에 붙는다. 칸을 차례로 옮겨',
    '   적으면 같은 내용을 두 번 보게 된다. 눈에 띄는 것 한두 개만 집어서, 그게 무슨 뜻인지와',
    '   무엇을 더 보면 되는지를 써라.',
  ];
}

/**
 * **코드가 미리 만들어 둔 표**(체크리스트처럼 자료에서 나오지 않는 것)의 내용을 알려 준다.
 *
 * ⚠️ 안 알려 주면 모델이 그 자리에 **다른 이야기를 쓴다** — 실제로 "유심 개통 전 확인할 항목"
 *    표 위에 데이터량·포인트 이야기를 적어 표와 문단이 따로 놀았다.
 */
export function fixedTable(paragraph: string, card: DraftCard): string[] {
  return [
    `# ${paragraph} 문단 바로 뒤에 붙는 표 — "${card.title}"`,
    '이 표에 이미 적힌 항목이다. **문단은 이 항목들과 이어지는 이야기로 쓴다.**',
    ...card.rows.map((row) => `- ${row.join(' : ')}`),
  ];
}

/**
 * 표가 글 사이사이에 놓이는 자리를 알려 준다. **표마다 든 항목까지 다 적는다.**
 *
 * ⚠️ 장수만 넘기면 모델이 어느 항목이 어느 표에 있는지 몰라서 **엉뚱한 표를 가리킨다** —
 *    실제로 첫 표에 있는 기종을 "두 번째 표" 라고 쓴 글이 나왔다. 번호로 가리키는 것 자체를 막는다.
 */
export function tablePlacement(tables: string[][], noteKey = 'priceNotes'): string[] {
  const lines = ['# 표가 놓이는 자리', `표는 모두 ${tables.length}장이고, 글과 번갈아 놓인다.`];
  tables.forEach((items, index) => {
    const where = index === 0 ? 'intro 문단' : `${noteKey} 중 ${index}번째 문단`;
    lines.push(`- ${where} → 표 ${index + 1} (${items.length}개: ${items.join(', ')})`);
  });
  lines.push(
    '',
    '⚠️ **표를 번호로 가리키지 마라.** "첫 번째 표" · "두 번째 표" 같은 말을 쓰지 마라.',
    '   문단은 자기 바로 뒤에 올 표만 "아래 표" 로 가리킨다.',
    '⚠️ **한 문단에서는 그 문단 바로 뒤 표에 든 것만 들어라.** 다른 표의 항목을 끌어오면',
    '   읽는 사람이 옆에 붙은 표에서 그것을 못 찾는다.',
    '⚠️ 표가 몇 장인지도 글에 쓰지 마라. 장수는 자료가 늘면 바뀐다.',
  );
  return lines;
}

/**
 * 모델을 부른다. **종류가 무엇이든 부르는 자리는 여기 하나다.**
 *
 * 형식 강제는 structured outputs(`messages.parse` + `zodOutputFormat`)로 한다 —
 * 강제 `tool_choice` 는 최신 모델에서 400 이다.
 *
 * ⚠️ **돈이 드는 길이다**(건당 4원쯤, Haiku). 어드민에서 초안을 볼 때 한 번만 부른다.
 */
export async function callWriter<T extends z.ZodType>(
  schema: T,
  prompt: string,
): Promise<{ parsed: z.infer<T>; usage: Usage; model: string }> {
  const client = anthropic();
  if (!client) throw badRequest('ANTHROPIC_API_KEY 가 없어 원고를 쓸 수 없습니다.');

  const response = await client.messages.parse({
    model: WRITE_MODEL,
    max_tokens: 8000,
    output_config: { format: zodOutputFormat(schema) },
    messages: [{ role: 'user', content: prompt }],
  });

  if (response.stop_reason === 'refusal') throw badRequest('이 내용으로는 원고를 쓸 수 없습니다.');
  const parsed = response.parsed_output;
  if (!parsed) throw badRequest('원고를 쓰지 못했습니다. 다시 시도해주세요.');

  return { parsed: parsed as z.infer<T>, usage: response.usage, model: WRITE_MODEL };
}
