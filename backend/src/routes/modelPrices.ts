import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound, parse } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { aiReady, logUsage } from '../lib/anthropic.js';
import { FRESH_DAYS, MIN_REGIONS, collectPrices, countMoved, modelSlug } from '../lib/price/collect.js';
import { reportTitle, writeModelReport } from '../lib/price/write.js';
import { listSpecs } from '../repositories/content.js';
import { listLatestSheets } from '../repositories/sise.js';
import * as reports from '../repositories/modelPrices.js';
import type { ModelPriceCandidate } from '../types.js';

/**
 * 기종 가격 리포트 — 기종마다 글 하나. 사양 + 지역별 최근 성지 시세.
 *
 * 새 자료를 받지 않는다. 사람이 확인해 저장한 사양과 시세표만 묶으므로 숫자를 다시 읽을 일이 없다.
 */

const idParams = z.object({ id: z.coerce.number().int().positive() });

/**
 * 다음에 쓸 기종. **안 쓴 기종을 다 돈 뒤에야** 이미 쓴 글을 오래된 순으로 고친다.
 * 쓸 것이 없으면 next 가 null 이다 — 그날은 건너뛴다.
 */
async function pickCandidates(): Promise<{ candidates: ModelPriceCandidate[]; next: number | null }> {
  const [specs, sheets, written] = await Promise.all([
    listSpecs(),
    listLatestSheets(FRESH_DAYS),
    reports.listReports({ publishedOnly: false }),
  ]);
  const bySpec = new Map(written.map((report) => [report.spec.id, report]));

  const candidates = specs.map((spec): ModelPriceCandidate => {
    const prices = collectPrices(spec, sheets);
    const report = bySpec.get(spec.id);
    const state =
      prices.length < MIN_REGIONS ? 'few' : !report ? 'new' : countMoved(prices, report.prices) > 0 ? 'update' : 'same';
    return { specId: spec.id, name: spec.name, regions: prices.length, state, writtenAt: report?.writtenAt ?? null };
  });

  const order = { new: 0, update: 1, same: 2, few: 3 };
  candidates.sort(
    (a, b) =>
      order[a.state] - order[b.state] ||
      (a.writtenAt ?? '').localeCompare(b.writtenAt ?? '') ||
      b.regions - a.regions,
  );
  const first = candidates[0];
  return { candidates, next: first && (first.state === 'new' || first.state === 'update') ? first.specId : null };
}

export default async function modelPriceRoutes(app: FastifyInstance) {
  app.get('/model-prices', async () => ({ items: await reports.listReports({ publishedOnly: true }) }));

  app.get('/model-prices/:slug', async (request) => {
    const { slug } = parse(z.object({ slug: z.string().max(120) }), request.params);
    const report = await reports.getPublishedReport(slug);
    if (!report) throw notFound('기종 가격 리포트');
    await reports.increaseViews(report.id);
    return report;
  });

  app.get('/admin/model-prices', { preHandler: requireAdmin }, async () => ({
    items: await reports.listReports({ publishedOnly: false }),
    ...(await pickCandidates()),
    aiReady: aiReady(),
  }));

  /** 글을 쓴다. 이미 있는 기종이면 그 글을 갈아끼운다(발행 상태는 그대로) */
  app.post('/admin/model-prices', { preHandler: requireAdmin }, async (request, reply) => {
    const { specId } = parse(z.object({ specId: z.number().int().positive() }), request.body);
    const spec = (await listSpecs()).find((item) => item.id === specId);
    if (!spec) throw notFound('기종');

    const prices = collectPrices(spec, await listLatestSheets(FRESH_DAYS));
    if (prices.length < MIN_REGIONS) {
      throw badRequest(`최근 ${FRESH_DAYS}일 시세표에 이 기종이 ${prices.length}곳뿐이라 쓰지 않습니다. (${MIN_REGIONS}곳부터)`);
    }
    const existing = await reports.findBySpec(specId);
    if (existing && countMoved(prices, existing.prices) === 0) throw badRequest('지난 글과 달라진 값이 없습니다.');

    const written = await writeModelReport(spec, prices);
    const usd = logUsage(request, '기종 가격 글 작성', written.model, written.usage);
    const body = {
      title: existing?.title ?? reportTitle(spec.name),
      summary: written.summary,
      sections: written.sections,
      prices,
    };
    let id = existing?.id;
    if (id) await reports.replaceReport(id, body);
    else id = await reports.createReport(specId, modelSlug(spec.name), body);
    return reply.code(201).send({ ...(await reports.getReport(id)), usd });
  });

  app.patch('/admin/model-prices/:id', { preHandler: requireAdmin }, async (request) => {
    const { id } = parse(idParams, request.params);
    const patch = parse(
      z.object({
        title: z.string().trim().min(1).max(200).optional(),
        summary: z.string().trim().max(300).optional(),
        sections: z
          .object({
            lead: z.string().max(4000),
            blocks: z.array(z.object({ heading: z.string().max(80), body: z.string().max(6000) })).max(10),
            closing: z.string().max(4000),
          })
          .optional(),
        published: z.boolean().optional(),
      }),
      request.body,
    );
    if (!(await reports.getReport(id))) throw notFound('기종 가격 리포트');
    await reports.updateReport(id, patch);
    return reports.getReport(id);
  });

  app.delete('/admin/model-prices/:id', { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = parse(idParams, request.params);
    if (!(await reports.deleteReport(id))) throw notFound('기종 가격 리포트');
    return reply.code(204).send();
  });
}
