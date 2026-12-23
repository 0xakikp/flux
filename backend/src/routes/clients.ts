import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  decidePairing,
  issueTicket,
  listClients,
  pairingStatus,
  pendingPairings,
  requestPairing,
  revokeClient,
} from '../utils/auth.js';

// Pairing lets a browser extension, which cannot read the engine token, ask for its own. The
// request shows in FLUX (or `flx clients`) with a code the extension also shows; the user
// approves it there. /pair and /pair/:id are the only routes that need no token.
export async function clientRoutes(fastify: FastifyInstance) {
  fastify.post('/pair', async (request, reply) => {
    const origin = request.headers.origin;
    if (!origin)
      return reply.code(400).send({ error: 'Pairing is for browser extensions. The app and the CLI read the engine token.' });
    const body = z.object({ name: z.string().max(200).optional() }).safeParse(request.body ?? {});
    if (!body.success) return reply.code(400).send({ error: 'Invalid pairing request.' });
    try {
      return reply.code(201).send(requestPairing(body.data.name || '', origin));
    } catch (err) {
      return reply.code(429).send({ error: (err as Error).message });
    }
  });

  fastify.get('/pair/:id', async (request) => {
    const { id } = request.params as { id: string };
    return pairingStatus(id, request.headers.origin);
  });

  fastify.get('/clients', async () => ({ clients: listClients(), pending: pendingPairings() }));

  fastify.post('/clients/pending/:id/:decision', async (request, reply) => {
    const { id, decision } = request.params as { id: string; decision: string };
    if (decision !== 'approve' && decision !== 'deny') return reply.code(404).send({ error: 'Not found' });
    if (!(await decidePairing(id, decision === 'approve')))
      return reply.code(404).send({ error: 'This request has expired. Start again from the extension.' });
    return { success: true };
  });

  fastify.delete('/clients/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await revokeClient(id))) return reply.code(404).send({ error: 'Not found' });
    return { success: true };
  });

  // For URLs a page cannot add headers to: media, thumbnails and the progress socket.
  fastify.get('/auth/ticket', async () => issueTicket());
}
