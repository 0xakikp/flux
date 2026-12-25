// Pure, so the Node tests can load it.

/**
 * The engine's own sentence for a refused request. Its replies say it in `error`, except Fastify's
 * HTTP errors (`httpErrors.notFound(...)`), which put the status name in `error` ("Not Found") and
 * the sentence in `message`.
 */
export function refusal(data?: { error?: string; message?: string; statusCode?: number }): string | undefined {
  if (!data) return undefined;
  if (typeof data.statusCode === 'number' && data.message) return data.message;
  return data.error || data.message;
}
