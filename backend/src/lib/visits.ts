import type { FastifyRequest } from 'fastify';
import * as visits from '../repositories/visits.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isKey = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/**
 * 가입·글쓰기처럼 서버가 끝낸 일을 그 방문에 적는다. 화면이 보내는 `x-visit` 머리말로 잇는다
 * (`frontend/src/lib/api.ts`).
 *
 * 화면이 "가입했다" 고 알리게 하지 않는 이유 — 실제로 끝난 것만 세야 전환율이 맞는다.
 * 기록에 실패해도 원래 일은 성공이다. 기다리지도 않는다.
 */
export function recordEvent(request: FastifyRequest, type: visits.VisitEventType) {
  const key = request.headers['x-visit'];
  if (!isKey(key)) return;
  visits.addEvent(key, type).catch((error: unknown) => request.log.warn({ err: error }, '방문 기록 실패'));
}
