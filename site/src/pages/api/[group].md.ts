import type { APIRoute, GetStaticPaths } from 'astro'
import { API_GROUPS, groupMarkdown, siteRoot } from '../../content/llms'

/** /api/<group>.md — one group of the API reference, fetched on demand. */
export const getStaticPaths: GetStaticPaths = () =>
  API_GROUPS.map((g) => ({ params: { group: g.id } }))

export const GET: APIRoute = ({ params }) =>
  new Response(groupMarkdown(siteRoot(), String(params.group)), {
    headers: { 'content-type': 'text/markdown; charset=utf-8' }
  })
