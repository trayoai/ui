import { READING_NOTE, apiEntries, renderSections, type ApiEntry } from './api-reference'
import { SITE } from './kit'

/**
 * The API reference split into small files an agent fetches on demand
 * (/api/<id>.md), plus the index of them that ends /llms.txt.
 *
 * Each export goes to the group of the source file it is declared in, so a new
 * component lands in its file's group without anyone listing it here. A source
 * file no group claims fails the build: add it to a group below.
 */

export interface ApiGroup {
  id: string
  title: string
  /** One line for the index: what the group is for. */
  description: string
  /** Source files under src/, exact, or a directory ending in `/`. */
  files: string[]
}

export const API_GROUPS: ApiGroup[] = [
  {
    id: 'layout',
    title: 'Layout, surfaces and type',
    description: 'the app shell, page column and header, panels, splits, stat tiles, empty states, callouts, type roles',
    files: ['components/surfaces.tsx', 'components/typography.tsx', 'components/callout.tsx']
  },
  {
    id: 'people',
    title: 'People',
    description: 'a person as a row, card, banner or dialog, their face, a post by them, a job move',
    files: [
      'components/person.tsx',
      'components/person-dialog.tsx',
      'components/person-avatar.tsx',
      'components/tone-avatar.tsx',
      'components/post-card.tsx',
      'components/job-move.tsx',
      'lib/placeholder-faces.ts',
      'lib/profile-image.ts'
    ]
  },
  {
    id: 'company',
    title: 'Companies',
    description: 'a company as a row or card, its logo resolved from the domain',
    files: ['components/company.tsx', 'components/company-logo.tsx', 'lib/brand-image.ts']
  },
  {
    id: 'table',
    title: 'Tables',
    description: 'DataTable with columns, sorting, selection and paging; the plain table parts',
    files: [
      'components/data-table.tsx',
      'components/skeleton-row.tsx',
      'components/ui/pagination.tsx',
      'components/ui/use-pagination.ts',
      'components/ui/table.tsx'
    ]
  },
  {
    id: 'lists',
    title: 'Lists, facts and evidence',
    description: 'a list of people or companies, labelled facts, evidence items, a method note',
    files: [
      'components/entity-list.tsx',
      'components/fact-list.tsx',
      'components/evidence.tsx',
      'components/method-note.tsx'
    ]
  },
  {
    id: 'controls',
    title: 'Controls',
    description: 'buttons, badges, inputs, search, selects, segmented filters, tabs, checkboxes, cards',
    files: [
      'components/ui/button.tsx',
      'components/ui/badge.tsx',
      'components/ui/tag-chip.tsx',
      'components/ui/input.tsx',
      'components/ui/textarea.tsx',
      'components/ui/label.tsx',
      'components/ui/checkbox.tsx',
      'components/ui/switch.tsx',
      'components/ui/segmented-control.tsx',
      'components/ui/select.tsx',
      'components/ui/tabs.tsx',
      'components/ui/card.tsx',
      'components/ui/avatar.tsx',
      'components/ui/progress.tsx',
      'components/ui/separator.tsx',
      'components/ui/skeleton.tsx',
      'components/ui/scroll-area.tsx'
    ]
  },
  {
    id: 'overlays',
    title: 'Dialogs, menus and toasts',
    description: 'Dialog and its sizes, popovers, tooltips, dropdown menus, toasts',
    files: [
      'components/ui/dialog.tsx',
      'components/ui/popover.tsx',
      'components/ui/tooltip.tsx',
      'components/ui/dropdown-menu.tsx',
      'components/ui/toast.tsx'
    ]
  },
  {
    id: 'insights',
    title: 'Charts and insights',
    description: 'breakdown tiles, column charts, distributions, funnels, rings, sparklines, stat bands, chart colours',
    files: ['components/insights.tsx', 'components/chart-legend.tsx', 'lib/chart.ts']
  },
  {
    id: 'brand',
    title: 'Brand theme',
    description: "applyBrand, brandFromWorkspace and the palette types: a customer's colours on the kit",
    files: ['lib/brand-palette/']
  },
  {
    id: 'setup',
    title: 'Provider and helpers',
    description: 'TrayoUIProvider and its config, cn(), initials(), the entity scale context',
    files: ['lib/config.tsx', 'lib/cn.ts', 'lib/entity-scale.ts', 'lib/initials.ts']
  }
]

export const groupUrl = (id: string) => `${SITE}/api/${id}.md`

export function groupOf(file: string): ApiGroup {
  const group = API_GROUPS.find((g) =>
    g.files.some((f) => (f.endsWith('/') ? file.startsWith(f) : file === f))
  )
  if (!group) throw new Error(`api-groups: no group for src/${file}; add it to API_GROUPS`)
  return group
}

const byGroup = (entries: ApiEntry[], id: string) => entries.filter((e) => groupOf(e.file).id === id)

// Type names an entry mentions (not `Primitive.Root`'s `Root`, not text in quotes).
const mentions = (text: string) =>
  new Set(text.replace(/"[^"]*"|'[^']*'/g, '').match(/(?<![.\w])[A-Z]\w*/g) ?? [])

/** One group's reference, standing on its own: what it uses from another group is linked. */
export function groupMarkdown(root: string, id: string): string {
  const group = API_GROUPS.find((g) => g.id === id)
  if (!group) throw new Error(`api-groups: no group ${id}`)
  const all = apiEntries(root)
  const own = byGroup(all, id)
  const ownNames = new Set(own.map((e) => e.name))
  const home = new Map(all.map((e) => [e.name, groupOf(e.file)]))
  const elsewhere = new Map<string, ApiGroup>()
  for (const e of own) {
    for (const name of mentions(e.text)) {
      const g = home.get(name)
      if (g && g.id !== id && !ownNames.has(name)) elsewhere.set(name, g)
    }
  }
  const sections = renderSections(own, '##')
  const fenced: string[] = []
  // Each section's entries go in a code block so the layout survives a renderer.
  for (let i = 0; i < sections.length; i++) {
    const line = sections[i]
    if (line.startsWith('## ')) {
      const body: string[] = []
      for (i += 2; i < sections.length && !sections[i].startsWith('## '); i++) body.push(sections[i])
      i--
      while (body.length && !body[body.length - 1]) body.pop()
      fenced.push(line, '', '```text', ...body, '```', '')
    }
  }
  const links = [...elsewhere]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, g]) => `- ${name}: ${groupUrl(g.id)}`)
  return [
    `# Trayo GTM UI: ${group.title}`,
    '',
    `API reference for ${group.description}. Generated from the kit's TypeScript types.`,
    `Index of every group: ${SITE}/llms.txt`,
    '',
    ...READING_NOTE,
    '',
    ...fenced,
    ...(links.length
      ? ['## Types from other files', '', 'Named above, listed in another group:', '', ...links, '']
      : [])
  ].join('\n')
}

// `Dialog, DialogBody, DialogClose` -> `Dialog(+Body, Close)`: the parts of a
// compound component under its root, which keeps the index short. Only names
// of the same kind join a family, so PersonLike stays a name of its own.
export function families(entries: Pick<ApiEntry, 'name' | 'kind'>[]): string[] {
  const out: { root: string; kind: string; parts: string[] }[] = []
  for (const { name, kind } of entries) {
    const fam = out.find(
      (f) =>
        f.kind === kind &&
        /^[A-Z][a-z]/.test(f.root) &&
        name.startsWith(f.root) &&
        /^[A-Z]/.test(name.slice(f.root.length))
    )
    if (fam) fam.parts.push(name.slice(fam.root.length))
    else out.push({ root: name, kind, parts: [] })
  }
  return out.map((f) => (f.parts.length ? `${f.root}(+${f.parts.join(', ')})` : f.root))
}

/** The end of /llms.txt: one line per group, with the names it covers and its URL. */
export function apiIndex(root: string): string {
  const all = apiEntries(root)
  const lines = API_GROUPS.map((g) => {
    const own = byGroup(all, g.id).filter((e) => e.kind !== 'helper')
    return `- ${g.title}: ${groupUrl(g.id)}\n  ${families(own).join(', ')}`
  })
  return [
    '## API reference: fetch only what you use',
    '',
    'Props, types and signatures are in one small Markdown file per group below. Before',
    'you write App.tsx, fetch ONLY the files for the components you will use, e.g.',
    `curl -s ${groupUrl('people')}`,
    'A typical page needs layout, table, people or company, and controls.',
    '',
    ...lines,
    '',
    `Everything in one file instead: ${SITE}/llms-full.txt`,
    ''
  ].join('\n')
}
