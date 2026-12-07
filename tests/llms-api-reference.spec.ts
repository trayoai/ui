import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

import { apiReference } from '../site/src/content/api-reference'
import { API_GROUPS, groupMarkdown, llmsFullTxt, llmsTop, llmsTxt } from '../site/src/content/llms'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// llms.txt is read whole by every agent, so the reference lives one fetch away.
// About 20 KB: today's ~21 KB with room for a few more exports in the index.
const LLMS_BUDGET = 22_000
const GROUP_BUDGET = 12_000

// Read the export list out of index.ts as text, independently of the
// generator, so a generator that skips an export cannot also hide it here.
function indexExports(): { values: string[]; types: string[] } {
  const text = readFileSync(resolve(ROOT, 'src/index.ts'), 'utf8')
  const values: string[] = []
  const types: string[] = []
  for (const m of text.matchAll(/export\s+(type\s+)?\{([^}]*)\}\s+from/g)) {
    const names = m[2]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.replace(/^type\s+/, '').split(/\s+as\s+/).pop()!.trim())
    ;(m[1] ? types : values).push(...names)
  }
  return { values, types }
}

const isComponentName = (n: string) => /^[A-Z]/.test(n) && !/^[A-Z0-9_]+$/.test(n)

// An entry starts a line with its name: `Surface`, `Surface<T>`, `cn(...)`,
// `CHART_COLORS: ...`.
const entry = (ref: string, name: string) =>
  new RegExp(`^${name}(?=[ <(:]|$)`, 'm').test(ref)

// The block of lines that belongs to one entry: its header line and the
// indented lines under it.
function block(ref: string, name: string): string {
  const lines = ref.split('\n')
  const start = lines.findIndex((l) => new RegExp(`^${name}(?=[ <(:]|$)`).test(l))
  if (start < 0) return ''
  const out = [lines[start]]
  for (const l of lines.slice(start + 1)) {
    if (!l.startsWith('  ')) break
    out.push(l)
  }
  return out.join('\n')
}

describe('llms.txt API reference', () => {
  let ref = ''
  const { values, types } = indexExports()

  beforeAll(() => {
    ref = apiReference(ROOT)
  }, 60_000)

  it('reads a sane export list out of index.ts', () => {
    expect(values.length).toBeGreaterThan(100)
    expect(values).toContain('DataTable')
    expect(values).toContain('TypeLabel')
  })

  it('lists every component exported from index.ts', () => {
    const missing = values.filter(isComponentName).filter((n) => !entry(ref, n))
    expect(missing).toEqual([])
  })

  it('lists every other value export (functions, hooks, constants)', () => {
    const missing = values.filter((n) => !isComponentName(n)).filter((n) => !entry(ref, n))
    expect(missing).toEqual([])
  })

  it('lists every exported data type that is not a component props type', () => {
    const missing = types
      .filter((t) => !/Props$/.test(t))
      .filter((t) => !entry(ref, t))
    expect(missing).toEqual([])
  })

  it('gives a component its own props with types and required marks', () => {
    const header = block(ref, 'PageHeader')
    expect(header).toMatch(/^ {2}title: ReactNode/m)
    for (const p of ['subtitle', 'description', 'eyebrow', 'icon', 'stats', 'actions', 'size', 'variant']) {
      expect(header).toMatch(new RegExp(`^ {2}${p}\\?: `, 'm'))
    }
    const size = header.match(/^ {2}size\?: (.*)$/m)?.[1] ?? ''
    for (const s of ['default', 'large', 'lead']) expect(size).toContain(`"${s}"`)
    expect(block(ref, 'Surface')).toMatch(/^ {2}padded\?: boolean/m)
  })

  it('names what a component passes through instead of listing HTML attributes', () => {
    const surface = block(ref, 'Surface')
    expect(surface).not.toMatch(/onClick|aria-label/)
    expect(surface).toMatch(/^ {2}\+ .*ComponentProps<'div'>/m)
  })

  it('keeps a type written over several lines readable on one', () => {
    // SegmentedControl's props are Omit<...> split over lines in the source.
    expect(block(ref, 'SegmentedControl')).toMatch(/^ {2}\+ Omit<ComponentProps<'div'>, 'onChange' \| 'defaultValue'>$/m)
    expect(ref).not.toMatch(/<;|;\s*>|;\s*,/)
  })

  it('spells out a private union that shares a name with an export', () => {
    // card.tsx has its own `type Surface = 'card' | ...`, not the Surface component.
    const surface = block(ref, 'Card').match(/^ {2}surface\?: (.*)$/m)?.[1] ?? ''
    for (const v of ['card', 'well', 'row', 'shell']) expect(surface).toContain(`"${v}"`)
  })

  it('keeps a template literal type a template literal', () => {
    expect(block(ref, 'BrandSlot')).toContain('cssVar: `--brand-${string}`')
  })

  it('keeps a type parameter\'s constraint', () => {
    expect(ref).toMatch(/^SegmentedControl<T extends string = string>/m)
    expect(ref).toMatch(/^SegmentedControlOption<T extends string = string>/m)
  })

  it('works out a mapped type into its keys and values (Dialect)', () => {
    const dialect = block(ref, 'Dialect')
    for (const axis of ['button', 'table', 'card', 'callout', 'tile']) {
      expect(dialect).toMatch(new RegExp(`^ {2}${axis}\\?: "`, 'm'))
    }
  })

  it('carries the one-line JSDoc', () => {
    expect(block(ref, 'Surface')).toMatch(/The elevated card surface/)
  })

  it('spells out unions the reader cannot look up (Dialog sizes, Badge variants)', () => {
    const size = block(ref, 'DialogContent').match(/^ {2}size\?: (.*)$/m)?.[1] ?? ''
    for (const s of ['small', 'medium', 'large', 'xl']) expect(size).toContain(`"${s}"`)
    const variant = block(ref, 'Badge').match(/^ {2}variant\?: (.*)$/m)?.[1] ?? ''
    for (const v of ['soft', 'success', 'warning', 'accent', 'count']) expect(variant).toContain(`"${v}"`)
  })

  it('covers the data shapes and generics a page needs', () => {
    const person = block(ref, 'PersonLike')
    for (const f of ['profileImageUrl', 'photoUrl', 'imageUrl', 'avatarUrl']) expect(person).toContain(f)
    expect(block(ref, 'Column')).toMatch(/accessor/)
    expect(block(ref, 'DataTable')).toMatch(/^DataTable<T>/m)
    expect(block(ref, 'DataTable')).toMatch(/selection\?: DataTableSelection/)
    expect(block(ref, 'BreakdownItem')).not.toBe('')
  })

  it('gives function signatures', () => {
    expect(block(ref, 'brandFromWorkspace')).toMatch(/^brandFromWorkspace\(.*\): /m)
    expect(block(ref, 'applyBrand')).toMatch(/^applyBrand\(.*\): /m)
  })

  it('never prints a type name the reader cannot find in the reference or in React', () => {
    expect(unknownNames(ref)).toEqual([])
  })
})

const BUILTINS = new Set([
  'ReactNode', 'ReactElement', 'CSSProperties', 'ComponentProps', 'Omit', 'Pick',
  'Partial', 'Record', 'Readonly', 'Set', 'Map', 'Date', 'Promise', 'Array',
  'ReadonlyArray', 'HTMLElement', 'HTMLDivElement', 'HTMLInputElement',
  'HTMLButtonElement', 'Element', 'Document', 'MouseEvent', 'KeyboardEvent',
  'ChangeEvent', 'Dispatch', 'SetStateAction', 'Ref', 'RefObject', 'JSX',
  'T', 'K', 'V', 'A', 'P', 'React', 'ElementType', 'Exclude', 'Extract', 'NonNullable',
  'ComponentType', 'FC', 'Context', 'Provider', 'Consumer', 'ProviderProps',
  'MouseEventHandler', 'ComponentPropsWithoutRef', 'RefAttributes', 'HTMLAttributes',
  // class-variance-authority and clsx, which the kit's install line adds.
  'VariantProps', 'ClassValue'
])

// Capitalised identifiers used in a type that have no entry in `text` (nor a
// link line `- Name: url`) and are not React / DOM / TS built-ins.
function unknownNames(text: string): string[] {
  const listed = new Set([
    ...(text.match(/^[A-Z]\w*/gm) ?? []),
    ...[...text.matchAll(/^- ([A-Z]\w*): https:\/\//gm)].map((m) => m[1])
  ])
  const unknown = new Set<string>()
  for (const line of text.split('\n')) {
    // The type part of every kind of line: `  name?: Type  doc`, a `+` line,
    // a signature, a constant, an alias. Doc text follows two spaces.
    const m =
      line.match(/^ {2}[\w$.]+\??: (.*?)(?: {2}.*)?$/) ??
      line.match(/^ {2}\+ (.*)$/) ??
      line.match(/^[\w$.]+(?:<[^>]*>)?(?:\(| = |: | {2}\+ )(.*?)(?: {2}.*)?$/)
    if (!m) continue
    // `DialogPrimitive.Root`: the namespace is the name to know, not `Root`.
    for (const id of m[1].replace(/"[^"]*"|'[^']*'/g, '').match(/(?<![.\w])[A-Z]\w*/g) ?? []) {
      if (!listed.has(id) && !BUILTINS.has(id) && !id.includes('Primitive')) unknown.add(id)
    }
  }
  return [...unknown]
}

describe('llms.txt, the per-group reference files and llms-full.txt', () => {
  const { values, types } = indexExports()
  let llms = ''
  let full = ''
  let top = ''
  let files: Record<string, string> = {}
  let paths: string[] = []

  beforeAll(async () => {
    llms = llmsTxt(ROOT)
    full = llmsFullTxt(ROOT)
    top = llmsTop()
    files = Object.fromEntries(API_GROUPS.map((g) => [g.id, groupMarkdown(ROOT, g.id)]))
    const route = await import('../site/src/pages/api/[group].md')
    const found = (await route.getStaticPaths({} as never)) as { params: { group: string } }[]
    paths = found.map((p) => p.params.group)
  }, 60_000)

  // Exports that have an entry of their own: everything but a props type the
  // reference shows as its component's props.
  const entryNames = () => [...values, ...types].filter((n) => !/Props$/.test(n) || entry(full, n))

  it('keeps llms.txt small: under the budget, with the install top unchanged first', () => {
    expect(llms.length).toBeLessThan(LLMS_BUDGET)
    expect(llms.startsWith(top)).toBe(true)
    expect(full.startsWith(top)).toBe(true)
    for (const marker of ['## QUICKSTART', 'npx degit', '## The rules that matter', '## More']) {
      expect(top).toContain(marker)
    }
    // The props themselves are not in llms.txt; they are one fetch away.
    expect(llms).not.toMatch(/^ {2}padded\?: boolean/m)
  })

  it('puts every export in exactly one group file', () => {
    const counts = entryNames().map((n) => [n, Object.values(files).filter((f) => entry(f, n)).length])
    expect(counts.filter(([, c]) => c !== 1)).toEqual([])
  })

  it('names every export in the llms.txt index', () => {
    // `Dialog(+Body, Close)` names Dialog, DialogBody and DialogClose.
    const index = llms
      .slice(top.length)
      .replace(/(\w+)\(\+([^)]*)\)/g, (_, root: string, parts: string) =>
        [root, ...parts.split(', ').map((p) => root + p)].join(', ')
      )
    expect(entryNames().filter((n) => !new RegExp(`\\b${n}\\b`).test(index))).toEqual([])
  })

  it('links only files the site builds, and links every one of them', () => {
    const linked = [...llms.matchAll(/https:\/\/ui\.trayo\.ai\/api\/([\w-]+)\.md/g)].map((m) => m[1])
    expect(new Set(linked)).toEqual(new Set(paths))
    expect(paths.sort()).toEqual(API_GROUPS.map((g) => g.id).sort())
    expect(llms).toContain('https://ui.trayo.ai/llms-full.txt')
  })

  it('makes each group file stand on its own', () => {
    for (const [id, md] of Object.entries(files)) {
      expect([id, unknownNames(md)]).toEqual([id, []])
    }
    // People uses CompanyLike from Companies: linked, not copied.
    expect(files.people).toContain('- CompanyLike: https://ui.trayo.ai/api/company.md')
    expect(files.people).not.toMatch(/^CompanyLike/m)
  })

  it('keeps each group file a few KB, so a page needs a few small fetches', () => {
    for (const [id, md] of Object.entries(files)) expect([id, md.length < GROUP_BUDGET]).toEqual([id, true])
  })

  it('puts every group in llms-full.txt', () => {
    for (const md of Object.values(files)) {
      // The entries are the code blocks; the prose around them is the file's own.
      const blocks = [...md.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1]).join('')
      const names = blocks.match(/^[A-Za-z]\w*(?=[ <(:]|$)/gm) ?? []
      expect(names.length).toBeGreaterThan(0)
      expect(names.filter((n) => !entry(full, n))).toEqual([])
    }
  })
})
