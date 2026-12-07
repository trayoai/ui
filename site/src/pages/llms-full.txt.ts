import type { APIRoute } from 'astro'
import { llmsFullTxt } from '../content/llms'

/** /llms-full.txt — llms.txt with the whole API reference in it, for one fetch. */
export const GET: APIRoute = () =>
  new Response(llmsFullTxt().replace(/[—–]/g, '-'), {
    headers: { 'content-type': 'text/plain; charset=utf-8' }
  })
