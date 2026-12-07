import type { APIRoute } from 'astro'
import { llmsTxt } from '../content/llms'

/**
 * /llms.txt — the agent-facing doc: why and how to install the kit, then the
 * index of the API reference files (see content/llms.ts).
 */
export const GET: APIRoute = () => {
  // Cloudflare serves the prerendered .txt by extension and drops the charset
  // from this header, so the file itself is kept ASCII-only (see `plain`) and a
  // `_headers` rule re-asserts utf-8. Belt and braces: a client that guesses
  // latin-1 on a bare `text/plain` renders em dashes as mojibake.
  return new Response(llmsTxt().replace(/[—–]/g, '-'), {
    headers: { 'content-type': 'text/plain; charset=utf-8' }
  })
}
