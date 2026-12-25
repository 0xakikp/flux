import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { rssManager } from '../services/rss.js';

const feedCreateSchema = z.object({
  name: z.string().min(1),
  url: z.string().url().refine((u) => /^https?:\/\//i.test(u), 'URL must be http(s)'),
  checkIntervalMins: z.number().int().min(1).optional(),
  enabled: z.boolean().optional(),
  // true: through Tor. false: directly. Left out: the Tor default for new downloads decides.
  useTor: z.boolean().optional(),
});

const feedPatchSchema = z.object({
  name: z.string().min(1).optional(),
  url: z.string().url().refine((u) => /^https?:\/\//i.test(u), 'URL must be http(s)').optional(),
  checkIntervalMins: z.number().int().min(1).optional(),
  enabled: z.boolean().optional(),
  // null: follow the Tor default again.
  useTor: z.boolean().nullable().optional(),
});

const ruleCreateSchema = z.object({
  pattern: z.string().min(1),
  feedId: z.string().optional(),
  enabled: z.boolean().optional(),
});

const rulePatchSchema = z.object({
  pattern: z.string().min(1).optional(),
  feedId: z.string().optional(),
  enabled: z.boolean().optional(),
});

function regexValid(pattern: string): boolean {
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

export async function rssRoutes(fastify: FastifyInstance) {
  // Answer only once rss.json has been read: before that the feeds would look empty, and a change
  // would be saved over the file.
  fastify.addHook('preHandler', async () => {
    await rssManager.ready();
  });
  fastify.setErrorHandler((err, request, reply) => {
    if (err instanceof z.ZodError) {
      return reply.status(400).send({ error: 'Validation failed', issues: err.issues.map((i) => i.message) });
    }
    request.log.error(err);
    const e = err as { statusCode?: number; message?: string };
    return reply.status(e.statusCode ?? 500).send({ error: e.message ?? 'Internal error' });
  });

  fastify.get('/feeds', async () => {
    return { feeds: rssManager.listFeeds() };
  });

  fastify.post('/feeds', async (request, reply) => {
    const body = feedCreateSchema.parse(request.body);
    const feed = rssManager.addFeed(body);
    return reply.status(201).send(feed);
  });

  fastify.patch('/feeds/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = feedPatchSchema.parse(request.body);
    const feed = rssManager.updateFeed(id, body);
    if (!feed) return fastify.httpErrors.notFound('Feed not found');
    return rssManager.listed(feed);
  });

  fastify.delete('/feeds/:id', async (request) => {
    const { id } = request.params as { id: string };
    if (!rssManager.removeFeed(id)) return fastify.httpErrors.notFound('Feed not found');
    return { success: true };
  });

  // A check that cannot keep the feed's route (409) or that fails (502) says why; it is never
  // made directly instead. Matches it could not add through that route also answer 409.
  fastify.post('/feeds/:id/check', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!rssManager.getFeed(id)) return fastify.httpErrors.notFound('Feed not found');
    const result = await rssManager.checkFeed(id);
    if (result.error) return reply.code(result.status ?? 502).send({ checked: result.fetched, matched: result.matched, error: result.error });
    return { checked: true, matched: result.matched };
  });

  fastify.get('/rules', async () => {
    return { rules: rssManager.listRules() };
  });

  fastify.post('/rules', async (request, reply) => {
    const body = ruleCreateSchema.parse(request.body);
    if (!regexValid(body.pattern)) {
      return fastify.httpErrors.badRequest('Invalid regex pattern');
    }
    if (body.feedId && !rssManager.getFeed(body.feedId)) {
      return fastify.httpErrors.badRequest('feedId does not match an existing feed');
    }
    const rule = rssManager.addRule(body);
    return reply.status(201).send(rule);
  });

  fastify.patch('/rules/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = rulePatchSchema.parse(request.body);
    if (body.pattern !== undefined && !regexValid(body.pattern)) {
      return fastify.httpErrors.badRequest('Invalid regex pattern');
    }
    if (body.feedId && !rssManager.getFeed(body.feedId)) {
      return fastify.httpErrors.badRequest('feedId does not match an existing feed');
    }
    const rule = rssManager.updateRule(id, body);
    if (!rule) return fastify.httpErrors.notFound('Rule not found');
    return rule;
  });

  fastify.delete('/rules/:id', async (request) => {
    const { id } = request.params as { id: string };
    if (!rssManager.removeRule(id)) return fastify.httpErrors.notFound('Rule not found');
    return { success: true };
  });
}
