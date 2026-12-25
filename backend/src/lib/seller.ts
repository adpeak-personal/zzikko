import * as applications from '../repositories/sellerApplications.js';
import * as shops from '../repositories/shops.js';
import * as users from '../repositories/users.js';
import { hashPhone } from './phone.js';
import { sendSms } from './sms.js';
import type { SellerApplication } from '../types.js';

/**
 * 판매자 입점 — 신청을 승인하면 실제로 글을 쓸 수 있게 만드는 자리.
 *
 * 흐름은 **가입 → 신청 → 알림 → 전화 → 승인 → 바로 활동**이다.
 *
 * 신청서에 **회원 번호**(`userId`)가 있어 승인하면 그 계정에 바로 붙는다. 카카오 가입자는 번호
 * 해시가 없어서, 연락처로 회원을 찾던 때는 승인해도 매장이 안 붙었다.
 *
 * ⚠️ 가입 없이 받던 때의 신청(`userId` 없음)만 번호로 회원을 찾는다 —
 *    `users.phone_hash` 가 `JWT_SECRET` 키의 HMAC 이라(`lib/phone.ts`) 같은 번호인지 맞춰볼 수 있다.
 *    - 찾으면: 매장을 만들고 역할을 판매자로 올린다. 그 자리에서 글을 쓸 수 있다.
 *    - 못 찾으면: 아직 가입을 안 한 것이다. 승인은 그대로 두고 **그 번호로 가입하는 순간**
 *      자동으로 붙는다(`routes/auth.ts` → `activateByPhone`). 운영진이 두 번 들어오지 않아도 된다.
 */

export type ActivateResult =
  | { ok: true; shopId: number; userId: number }
  /** 승인은 됐지만 그 번호로 가입한 회원이 없다 — 가입하면 자동으로 붙는다 */
  | { ok: false; reason: 'no-account' }
  /** 이미 승인해서 매장이 있다 */
  | { ok: false; reason: 'already'; shopId: number };

/**
 * 매장 주소 조각.
 *
 * ⚠️ **매장 이름을 그대로 쓰지 않는다.** 한글이 주소에 들어가면 `params.slug` 가 인코딩된 채로
 *    와서 받는 쪽에서 풀고 다시 걸어야 한다(`/compare/[slug]` 에서 겪은 그것이다).
 *    지금 `slug` 는 API(`/shops/:slug`)에서만 쓰지만 공개 주소가 될 수 있으니 ASCII 로 둔다.
 */
async function freeSlug(applicationId: number): Promise<string> {
  const base = `shop-${applicationId}`;
  if (!(await shops.slugTaken(base))) return base;
  for (let n = 2; n < 50; n += 1) {
    const candidate = `${base}-${n}`;
    if (!(await shops.slugTaken(candidate))) return candidate;
  }
  throw new Error('매장 주소를 만들지 못했습니다');
}

/** 승인된 신청 하나를 실제 매장·판매자로 만든다 */
export async function activate(application: SellerApplication): Promise<ActivateResult> {
  if (application.shopId) return { ok: false, reason: 'already', shopId: application.shopId };

  const user = application.userId
    ? await users.findById(application.userId)
    : await users.findByPhoneHash(hashPhone(application.phone));
  if (!user) return { ok: false, reason: 'no-account' };

  // 이미 매장이 있는 회원이면 하나 더 만들지 않고 그 매장에 잇는다
  if (user.shop_id) {
    await applications.setShop(application.id, user.shop_id);
    return { ok: false, reason: 'already', shopId: user.shop_id };
  }

  const shopId = await shops.createShop({
    slug: await freeSlug(application.id),
    name: application.shopName,
    region: application.region,
    // 시·군·구는 선택이라 비어 있을 수 있다. 칸이 NOT NULL 이므로 빈 문자열로 둔다
    area: application.area ?? '',
    ownerId: user.id,
  });

  await users.makeSeller(user.id, shopId);
  await applications.setShop(application.id, shopId);
  return { ok: true, shopId, userId: user.id };
}

/**
 * 가입이 끝난 뒤 — 그 번호로 승인된 신청이 있으면 그 자리에서 판매자로 만든다.
 *
 * 가입 끝에는 번호 원본이 없고 **해시만** 있어서(`phoneToken`), 승인 대기 목록을 받아
 * 하나씩 해시해 맞춰본다. 번호를 토큰에 더 실어 보내지 않으려고 이렇게 했다.
 *
 * 가입 없이 받던 때의 신청에만 쓴다. ⚠️ 카카오 가입에는 걸리지 않는다(`phone_hash` 가 없다) —
 *    그런 사장님은 로그인한 채로 한 번 더 신청하면 된다.
 *
 * 실패해도 가입은 성공으로 둔다. 판매자가 못 된 것보다 **가입이 통째로 막히는 쪽이 나쁘다** —
 * 운영진이 어드민에서 다시 승인하면 붙는다.
 */
export async function activateByPhoneHash(phoneHash: string): Promise<number | null> {
  try {
    const waiting = await applications.listApprovedUnlinked();
    const mine = waiting.find((application) => hashPhone(application.phone) === phoneHash);
    if (!mine) return null;
    const result = await activate(mine);
    return result.ok ? result.shopId : null;
  } catch (error) {
    console.error('[seller] 가입 뒤 판매자 전환 실패', error);
    return null;
  }
}

/**
 * 새 신청이 들어왔다고 운영진에게 문자로 알린다.
 *
 * ⚠️ **알림이 없으면 신청이 들어와도 아무도 모른다.** 어드민을 직접 열어봐야 알던 동안은
 *    광고로 들어온 매장을 며칠씩 놓칠 수 있었다.
 *
 * 받을 번호는 `SELLER_ALERT_PHONE` 이다(쉼표로 여러 명). **없으면 조용히 넘어간다** —
 * 알림 때문에 신청 접수가 실패하면 안 된다.
 */
export async function notifyNewApplication(application: { shopName: string; region: string; manager: string }) {
  const numbers = (process.env.SELLER_ALERT_PHONE ?? '')
    .split(',')
    .map((value) => value.replace(/\D/g, ''))
    .filter(Boolean);
  if (numbers.length === 0) return;

  const text = `[찍고] 입점 신청\n${application.shopName} (${application.region})\n담당 ${application.manager}\n확인: zzikko.co.kr/admin/sellers`;
  await Promise.all(
    numbers.map((to) =>
      sendSms(to, text).catch((error: unknown) => {
        console.error('[seller] 신청 알림 실패', error);
      }),
    ),
  );
}
