import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { credentialStore } from '../services/credentials.js';

const credentialSchema = z.object({
  domain: z.string().min(1),
  username: z.string().min(1),
  password: z.string().min(1),
});

export async function settingsRoutes(fastify: FastifyInstance) {
  // Idempotent: the engine also starts the store from main(). Registering routes is part of startup,
  // never of importing this module.
  void credentialStore.start();
  fastify.setErrorHandler((err, request, reply) => {
    if (err instanceof z.ZodError) {
      return reply.status(400).send({ error: 'Validation failed', issues: err.issues.map((i) => i.message) });
    }
    request.log.error(err);
    const e = err as { statusCode?: number; message?: string };
    return reply.status(e.statusCode ?? 500).send({ error: e.message ?? 'Internal error' });
  });

  fastify.get('/credentials', async () => {
    await credentialStore.start();
    return { credentials: credentialStore.list(), store: credentialStore.kind };
  });

  fastify.post('/credentials', async (request, reply) => {
    const body = credentialSchema.parse(request.body);
    await credentialStore.set(body.domain, body.username, body.password);
    return reply.status(201).send({ success: true, domain: body.domain.toLowerCase().trim(), store: credentialStore.kind });
  });

  fastify.delete('/credentials/:domain', async (request) => {
    const { domain } = request.params as { domain: string };
    await credentialStore.start();
    if (!(await credentialStore.remove(domain))) return fastify.httpErrors.notFound('Credential not found');
    return { success: true };
  });
}
