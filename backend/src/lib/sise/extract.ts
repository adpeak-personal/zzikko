import { APIConnectionTimeoutError, APIUserAbortError } from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { EXTRACT_MODEL, anthropic, type Usage } from '../anthropic.js';
import { HttpError, badRequest } from '../http.js';
import { sliceSheet, type ImagePiece } from './slices.js';
import type { SiseRow, SiseSheetDraft } from '../../types.js';

/**
 * 시세표 이미지에서 행을 뽑아낸다.
 *
 * 형식을 강제하는 수단으로 structured outputs 를 쓴다 — 자유 문장으로 받으면
 * 모양이 매번 흔들리고, 숫자가 문장에 섞여 나오면 파싱하다 틀린다.
 * (강제 tool_choice 는 최신 모델에서 400 이라 쓸 수 없다.)
 */

/** 표에 적히는 줄임말 → DB 에 쓰는 값 */
const CARRIER_ALIAS: Record<string, SiseRow['carrier']> = {
  SK: 'SKT',
  SKT: 'SKT',
  'SK telecom': 'SKT',
  'SK텔레콤': 'SKT',
  KT: 'KT',
  LG: 'LG U+',
  'LG U+': 'LG U+',
  'U+': 'LG U+',
  LGU: 'LG U+',
  'LG유플러스': 'LG U+',
  알뜰폰: '알뜰폰',
};

const JOIN_ALIAS: Record<string, SiseRow['joinType']> = {
  번이: '번호이동',
  번호이동: '번호이동',
  MNP: '번호이동',
  기변: '기기변경',
  기기변경: '기기변경',
  신규: '신규가입',
  신규가입: '신규가입',
};

/**
 * 모델이 돌려줄 모양. 값은 표에 적힌 그대로 받고, 우리 형식으로는 아래에서 바꾼다.
 *
 * ⚠️ `models` 를 **맨 앞에** 둔다. 큰 표는 모델이 중간까지만 읽고 멀쩡히 끝낼 때가 있다
 *    (197칸짜리를 39칸만 주고 끝냈다). 보이는 기종을 먼저 적게 하면 덜 빠뜨리고,
 *    빠뜨려도 개수를 견줘 알아챌 수 있다.
 * ⚠️ 칸마다 기종 이름을 되풀이하지 않게 기종으로 묶는다. 한 칸을 한 줄로 받으면
 *    200칸짜리 표에서 출력이 한도에 걸려 잘린다.
 */
const SheetSchema = z.object({
  models: z
    .array(z.string())
    .describe('가격을 옮기기 전에 먼저 적는 목록. 가격표에 있는 기종 줄의 이름을 위에서부터 전부.'),
  note: z
    .string()
    .describe('표 머리에 적힌 조건문을 그대로. 예: "KT, LG → SK 유심만 이동시 25% 요금할인". 없으면 빈 문자열.'),
  items: z
    .array(
      z.object({
        series: z.string().describe('묶음 제목. 예: 아이폰18 시리즈, 갤럭시 시리즈, 폴더블 시리즈'),
        model: z.string().describe('기종. 용량은 빼고 적는다. 예: 아이폰18 Pro, S26 울트라, Z플립8'),
        storage: z.string().describe('용량. 예: 256. 안 적혀 있으면 빈 문자열.'),
        prices: z.array(
          z.object({
            carrier: z.string().describe('SK / KT / LG 중 하나 (표의 열 머리)'),
            plan: z.string().describe('요금제 이름. 괄호 안 월 요금은 뺀다. 예: 베스트 109, 초이스 스페셜, 플러스 플랜'),
            joinType: z.string().describe('번이 또는 기변. 신규 가입 칸이면 신규'),
            price: z
              .number()
              .describe('칸에 적힌 숫자를 그대로. 단위는 만원이고 음수는 페이백이다. 17 → 17, -23 → -23'),
          }),
        ),
      }),
    )
    .describe(
      'models 에 적은 기종을 빠짐없이, 같은 순서로. 요금제 열이 여러 개면 요금제마다 번이·기변을 따로 넣는다. ' +
        '모든 칸이 글자거나 빈 기종도 빼지 말고 prices 만 빈 목록으로 둔다.',
    ),
});

const PROMPT = `첨부한 이미지는 한국 휴대폰 판매점의 시세표다. 표의 모든 칸을 빠짐없이 읽어라.

표 읽는 법:
- 보통 가로로 통신사(SK / KT / LG)가 나뉘고, 통신사마다 요금제 이름이 붙는다.
- 그 아래가 다시 "번이"(번호이동)와 "기변"(기기변경)으로 갈린다.
- 세로는 기종이다. 용량이 열로 따로 있기도 하고 기종 이름에 붙어 있기도 하다(S26 512G).
- 기종 한 줄이 items 하나이고, 그 줄의 칸들이 prices 다. **몇 칸이 나와야 한다고 미리 정하지 마라.**

양식은 매장마다 다르다. 아래 경우를 모두 그대로 옮겨라:
- **통신사 하나에 요금제 열이 여러 개**인 표(예: "제휴 프로모션"과 "현금 구매가"). 이때는
  요금제마다 번이·기변이 따로 있으므로 기종 하나에 12칸이 나온다. plan 에 각 요금제 이름을
  넣어 전부 넘겨라. 한쪽만 읽고 버리지 마라.
- **한 이미지에 표가 여러 개**인 경우(좌우로 나뉘거나 위아래로 이어짐). 전부 읽어라.
  표끼리 기종이 겹쳐도 상관없다 — 요금제나 조건이 다르면 plan 에 구분되는 이름을 적어라.
  구분할 단서가 전혀 없으면 그때만 하나를 고르고 note 에 그 사실을 적어라.
- **통신사가 가로로 나뉘어 표가 3덩이**인 경우. 덩이마다 같은 기종 줄을 찾아 합쳐라.
- 출고가·비고처럼 가입 조건이 아닌 열은 넘기지 마라.

숫자 규칙 — 여기가 제일 중요하다:
- 단위는 만원이다. 17 이면 할부원금 17만원이다.
- **음수는 페이백이다.** -23 은 "23만원을 돌려준다"는 뜻이다. 빨간 글씨로 적히는 경우가 많다.
- 빼기 기호를 절대 빠뜨리지 마라. 부호 하나가 54만원 차이를 만든다.
- 칸이 비었거나 검게 칠해졌거나 "소진"·"문의" 같은 글자면 그 칸은 넣지 마라.
  그 줄의 칸이 **전부** 그러면 기종은 items 에 남기고 prices 를 빈 목록으로 둔다. 숫자가 보이는 줄을 비우지 마라.

표에 통신사 머리글이 없으면(잘린 이미지 등) 통신사를 추측하지 마라. 그럴 땐 빈 목록을 주고
note 에 "통신사 머리글이 없어 읽을 수 없다"고 적어라.

지어내지 마라. 흐려서 못 읽는 칸은 빼라. 있는 것만 정확히 넘기는 쪽이 낫다.`;

/**
 * 조각 하나를 읽힐 때 덧붙인다.
 *
 * ⚠️ 조각을 한 번에 다 읽히지 말 것. 다섯 장을 같이 맡기면 두 장만 읽고 끝내는 일이 잦았다
 *    (같은 사진 다섯 번에 세 번). 그래서 조각마다 따로 부르고, 앞 조각은 통신사 머리글을
 *    찾아보라고 같이 보낼 뿐이다.
 */
const piecePrompt = (index: number, count: number) => `

이미지는 **세로로 긴 시세표 하나를 위에서부터 자른 ${count}조각 중 ${index + 1}번째까지**다.
- **"읽을 조각" 이라고 적힌 이미지에 있는 기종만 읽어라.** "참고용" 은 다른 사람이 이미 읽었다. models 와 items 에 넣지 마라.
- 읽을 조각의 윗부분에 통신사·요금제 머리글이 없으면 참고용 조각에서 이어지는 머리글을 쓴다. 이건 추측이 아니다.
- 위아래 끝에서 글자가 잘려 온전히 안 보이는 줄은 넣지 마라. 옆 조각에 온전히 나온다.
- 읽을 조각에 기종별 가격표가 없으면(부가서비스 안내 등) 빈 목록을 준다.
- note 에는 가격에 붙은 조건(요금제·부가서비스 유지 기간, 결합 조건 등)만 한두 문장으로 옮긴다.
  조각이 어떻다는 설명은 적지 말고, 조건이 없으면 비워 둔다.`;

type RawSheet = z.infer<typeof SheetSchema>;
type RawItem = RawSheet['items'][number];
type Client = NonNullable<ReturnType<typeof anthropic>>;

const MAX_TOKENS = 32000;
/** nginx 가 120초에 끊는다. 그 안에 이유를 돌려줘야 화면에 뜬다 */
const TOTAL_MS = 105_000;
/** 남은 시간이 이보다 짧으면 다시 읽지 않는다 */
const RETRY_MIN_MS = 45_000;
/** 먼저 적은 기종 가운데 이만큼은 items 에 나와야 다 읽은 것으로 본다 */
const COMPLETE_RATIO = 0.9;
/** 겹친 자리에 들어갈 수 있는 기종 수 */
const EDGE_ITEMS = 4;

/** 이미지(버퍼) → 시세표 초안. 사람이 확인한 뒤에 저장한다. */
export async function extractSheet(
  image: Buffer,
  mimetype: string,
  /** 모델을 바꿔 정확도를 견줄 때만 넘긴다. 평소엔 ANTHROPIC_MODEL 을 쓴다. */
  modelOverride?: string,
): Promise<SiseSheetDraft & { unpriced: string[]; usage: Usage; model: string }> {
  const client = anthropic();
  if (!client) throw badRequest('ANTHROPIC_API_KEY 가 없어 시세표를 읽을 수 없습니다.');

  const model = modelOverride ?? EXTRACT_MODEL;
  const pieces = await sliceSheet(image, mimetype);
  const deadline = Date.now() + TOTAL_MS;

  const answers = await Promise.all(
    pieces.map((_, index) => readPiece(client, model, pieces.slice(0, index + 1), pieces.length, deadline)),
  );
  const usage: Usage = {
    input_tokens: answers.reduce((sum, a) => sum + a.usage.input_tokens, 0),
    output_tokens: answers.reduce((sum, a) => sum + a.usage.output_tokens, 0),
  };
  const note = [...new Set(answers.map((a) => a.sheet.note.trim()).filter(Boolean))].join(' / ');

  const items = joinPieces(answers.map((a) => a.sheet.items));
  const rows = items
    .flatMap(({ prices, ...item }) => prices.map((price) => normalizeRow({ ...item, ...price })))
    .filter((row): row is SiseRow => row !== null);
  if (rows.length === 0) {
    // 왜 못 읽었는지는 모델이 note 에 적어 준다 — 그걸 그대로 보여줘야 사람이 고칠 수 있다
    // (통신사 머리글이 잘린 이미지가 가장 흔하다)
    throw badRequest(
      note
        ? `시세표를 읽지 못했습니다 — ${note.slice(0, 200)}`
        : '표에서 읽어낸 행이 없습니다. 통신사 머리글(SK·KT·LG)이 함께 보이는 이미지인지 확인해주세요.',
    );
  }

  // 가격 없이 빠지는 기종은 화면에 알린다. 말없이 빼면 잘못 빠진 것도 아무도 모른다
  const unpriced = [
    ...new Set(items.filter((item) => item.prices.length === 0).map((item) => `${item.model} ${item.storage}`.trim())),
  ];

  return { note: note.slice(0, 300), rows, unpriced, usage, model };
}

/**
 * 조각 하나(`upTo` 의 마지막)를 읽는다. 빠뜨린 게 많으면 시간이 남는 한 다시 읽는다.
 *
 * 일부만 읽은 걸 그대로 넘기면 사람이 빠진 줄을 못 알아챈다 — 끝내 모자라면 실패로 둔다.
 *
 * ⚠️ 가격이 빈 기종(`prices: []`)도 읽은 것으로 센다. 칸이 전부 "문의" 인 줄이 흔한데,
 *    그걸 못 읽은 것으로 세던 동안 멀쩡한 표가 "기종 8개 중 7개" 로 매번 실패했다.
 */
async function readPiece(
  client: Client,
  model: string,
  upTo: ImagePiece[],
  count: number,
  deadline: number,
): Promise<{ sheet: RawSheet; usage: Usage }> {
  const prompt = count > 1 ? PROMPT + piecePrompt(upTo.length - 1, count) : PROMPT;
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };
  let emptyOnce = false;
  for (;;) {
    const answer = await readOnce(client, model, upTo, prompt, Math.max(1, deadline - Date.now()));
    usage.input_tokens += answer.usage.input_tokens;
    usage.output_tokens += answer.usage.output_tokens;

    const listed = answer.sheet.models.length;
    const read = answer.sheet.items.length;
    // 표가 있는 조각을 "없다" 고 할 때가 있다. 정말 없는 조각(부가서비스 안내)도 있으니 한 번만 더 묻는다
    if (listed === 0 && read === 0 && count > 1 && !emptyOnce) {
      emptyOnce = true;
      continue;
    }
    if (read >= listed * COMPLETE_RATIO) return { sheet: answer.sheet, usage };
    if (deadline - Date.now() < RETRY_MIN_MS) {
      throw badRequest(`시세표를 끝까지 읽지 못했습니다 (기종 ${listed}개 중 ${read}개). 다시 시도하거나 나눠서 올려주세요.`);
    }
  }
}

/**
 * 한 번 부른다.
 *
 * ⚠️ `messages.parse` 를 쓰지 않는다. 답이 한도에서 잘리면 SDK 가 JSON 을 풀다 먼저 예외를
 *    던져서 `stop_reason` 을 볼 기회가 없다 — 화면에는 이유 없는 500 만 떴다.
 */
async function readOnce(
  client: Client,
  model: string,
  pieces: ImagePiece[],
  prompt: string,
  timeout: number,
): Promise<{ sheet: RawSheet; usage: Usage }> {
  const format = zodOutputFormat(SheetSchema);
  const response = await client.messages
    .create(
      {
        model,
        max_tokens: MAX_TOKENS,
        output_config: { format },
        messages: [
          {
            role: 'user',
            content: [
              ...pieces.flatMap((piece, index) => [
                // 어느 이미지를 읽을지 바로 앞에 적어 준다 — 순서로만 말하면 헷갈려서 빈 답을 준다
                ...(pieces.length > 1
                  ? [{ type: 'text' as const, text: index === pieces.length - 1 ? '읽을 조각:' : `참고용 (${index + 1}번째 조각):` }]
                  : []),
                {
                  type: 'image' as const,
                  source: {
                    type: 'base64' as const,
                    media_type: piece.mimetype as 'image/jpeg',
                    data: piece.data.toString('base64'),
                  },
                },
              ]),
              { type: 'text' as const, text: prompt },
            ],
          },
        ],
      },
      // 시간을 안 주면 SDK 가 긴 출력을 스트리밍 없이는 못 하게 막는다.
      // signal 은 SDK 가 알아서 다시 시도하는 것까지 합쳐서 끊는다
      { timeout, signal: AbortSignal.timeout(timeout) },
    )
    .catch((error: unknown) => {
      if (error instanceof APIConnectionTimeoutError || error instanceof APIUserAbortError) {
        throw new HttpError(504, '시세표를 읽는 데 너무 오래 걸렸습니다. 다시 시도하거나 나눠서 올려주세요.');
      }
      throw error;
    });

  if (response.stop_reason === 'refusal') throw badRequest('이 이미지는 읽을 수 없습니다.');
  if (response.stop_reason === 'max_tokens') throw badRequest('표가 너무 커서 다 읽지 못했습니다. 나눠서 올려주세요.');

  const text = response.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
  try {
    return { sheet: format.parse(text), usage: response.usage };
  } catch {
    throw badRequest('시세표를 읽지 못했습니다. 다른 이미지로 시도해보세요.');
  }
}

/**
 * 조각들을 이어 붙인다. 겹쳐 자른 자리의 기종은 두 조각에 다 나오므로 하나만 남긴다.
 *
 * 앞 조각의 끝과 뒤 조각의 처음만 견준다 — 한 시세표에 같은 기종이 조건만 달리 또 나오는
 * 양식이 있어서, 전체에서 찾으면 멀쩡한 줄을 지운다. 값이 다르면 사람이 보게 둘 다 둔다.
 */
function joinPieces(pieces: RawItem[][]): RawItem[] {
  const key = (item: RawItem) =>
    JSON.stringify([
      `${item.model}${item.storage}`.replace(/\s/g, '').toLowerCase(),
      item.prices.map((p) => `${CARRIER_ALIAS[p.carrier.trim()]}${JOIN_ALIAS[p.joinType.trim()]}${p.price}`).sort(),
    ]);
  const joined: RawItem[] = [];
  for (const items of pieces) {
    const tail = new Set(joined.slice(-EDGE_ITEMS).map(key));
    joined.push(...items.filter((item, index) => index >= EDGE_ITEMS || !tail.has(key(item))));
  }
  return joined;
}

/** 모델이 준 줄 하나를 우리 형식으로. 말이 안 되면 null 로 버린다. */
function normalizeRow(row: Omit<RawItem, 'prices'> & RawItem['prices'][number]): SiseRow | null {
  const carrier = CARRIER_ALIAS[row.carrier.trim()];
  const joinType = JOIN_ALIAS[row.joinType.trim()];
  const model = row.model.trim();

  if (!carrier || !joinType || !model || !Number.isFinite(row.price)) return null;

  return {
    series: row.series.trim().slice(0, 40),
    model: model.slice(0, 60),
    storage: row.storage.trim().slice(0, 20),
    carrier,
    plan: row.plan.trim().slice(0, 40),
    joinType,
    price: Math.round(row.price),
  };
}
