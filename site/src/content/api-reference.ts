import { resolve, sep } from 'node:path'
import ts from 'typescript'

/**
 * The "API reference" section of /llms.txt, generated from the TypeScript
 * types of everything `src/index.ts` exports.
 *
 * An agent reading llms.txt should be able to write a page without opening
 * the source: for each component, its own props with their types, which are
 * required and the first sentence of their docs; for each function, its
 * signature; for each exported data type, its fields. Attributes a component
 * passes through to an HTML element or a Radix primitive are not listed one
 * by one: a `+` line names what it passes them to.
 *
 * Generated rather than written, so it cannot fall behind the code.
 */

const FORMAT =
  ts.TypeFormatFlags.NoTruncation |
  ts.TypeFormatFlags.WriteArrowStyleSignature |
  ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope

// Longest doc text kept on a component line; a prop's note is kept only when
// its whole first sentence fits in PROP_DOC_MAX.
const DOC_MAX = 110
const PROP_DOC_MAX = 50
// A printed type longer than this falls back to the text written in the source.
const TYPE_MAX = 140

// Props every component takes that a reader does not need told about.
const OBVIOUS = new Set(['className'])

function collect(root: string): ApiEntry[] {
  const srcDir = resolve(root, 'src') + sep
  const indexPath = resolve(root, 'src/index.ts')
  const config = ts.readConfigFile(resolve(root, 'tsconfig.json'), ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root)
  const program = ts.createProgram([indexPath], { ...parsed.options, noEmit: true, types: [] })
  const checker = program.getTypeChecker()
  const index = program.getSourceFile(indexPath)
  if (!index) throw new Error(`cannot read ${indexPath}`)

  const isLocal = (node: ts.Node | undefined) =>
    !!node && resolve(node.getSourceFile().fileName).startsWith(srcDir)

  const target = (s: ts.Symbol) =>
    s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s

  const exported = new Map<string, ts.Symbol>()
  for (const s of checker.getExportsOfModule(checker.getSymbolAtLocation(index)!)) {
    exported.set(s.getName(), s)
  }

  // Types declared in src/ that index.ts does not export, by name. A printed
  // type that uses one gets an entry of its own, so every name a reader meets
  // is either listed here or React's.
  const unexported = new Map<string, ts.Symbol>()
  for (const file of program.getSourceFiles()) {
    if (!isLocal(file)) continue
    for (const st of file.statements) {
      if (!(ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st))) continue
      const name = st.name.text
      const sym = checker.getSymbolAtLocation(st.name)
      if (sym && !exported.has(name) && !unexported.has(name)) unexported.set(name, sym)
    }
  }
  const referenced = new Set<string>()

  const doc = (s: ts.Symbol | undefined, max: number, whole = false) => {
    if (!s) return ''
    const text = ts.displayPartsToString(s.getDocumentationComment(checker)).trim()
    if (!text) return ''
    const para = text.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim()
    // First sentence; an abbreviation's full stop does not end one.
    const sentence = para.match(/^.*?(?<!\be\.g|\bi\.e|\betc)[.!?](?=\s|$)/)?.[0] ?? para
    const out = plain(sentence)
    // On a prop line, a note is kept only whole: a cut one misleads.
    if (whole) return out.length > max ? '' : out.replace(/[.]$/, '')
    return out.length > max ? out.slice(0, max - 3).replace(/[\s,;:]+\S*$/, '') + '...' : out
  }

  // Note every local, unexported type name a printed type uses.
  const track = (text: string) => {
    for (const id of text.replace(/"[^"]*"|'[^']*'/g, '').match(/\b[A-Z]\w*/g) ?? []) {
      if (unexported.has(id)) referenced.add(id)
    }
    return text
  }

  // `keepUndefined` for a required prop or parameter that takes undefined;
  // on an optional one the `?` already says it.
  const typeText = (type: ts.Type, at?: ts.Node, keepUndefined = false): string => {
    let parts = type.isUnion() ? type.types : [type]
    const hasUndefined = keepUndefined && parts.some((t) => t.flags & ts.TypeFlags.Undefined)
    parts = parts.filter((t) => !(t.flags & ts.TypeFlags.Undefined))
    const literal = (t: ts.Type) => checker.typeToString(t)
    const hasBoth =
      parts.some((t) => t.flags & ts.TypeFlags.BooleanLiteral && literal(t) === 'true') &&
      parts.some((t) => t.flags & ts.TypeFlags.BooleanLiteral && literal(t) === 'false')
    const out: string[] = []
    let hasNull = false
    for (const t of parts) {
      if (t.flags & ts.TypeFlags.Null) {
        hasNull = true
        continue
      }
      if (hasBoth && t.flags & ts.TypeFlags.BooleanLiteral) {
        if (!out.includes('boolean')) out.push('boolean')
        continue
      }
      out.push(checker.typeToString(t, at, FORMAT))
    }
    if (hasNull) out.push('null')
    if (hasUndefined) out.push('undefined')
    // An alias the whole union came from reads better than its members,
    // when the reader can look the alias up.
    const nn = checker.getNonNullableType(type)
    const alias = nn.aliasSymbol
    // Compared by symbol: a private alias can share an exported name (Card's
    // own `Surface` union is not the Surface component).
    const named = alias && exported.get(alias.getName())
    if (alias && !nn.aliasTypeArguments && named && target(named) === alias) {
      return alias.getName() + (hasNull ? ' | null' : '') + (hasUndefined ? ' | undefined' : '')
    }
    return track(clean([...new Set(out)].join(' | ')))
  }

  const declaredText = (decl: ts.Declaration | undefined) =>
    decl && (ts.isPropertySignature(decl) || ts.isPropertyDeclaration(decl)) && decl.type
      ? track(clean(decl.type.getText()))
      : undefined

  const propLine = (p: ts.Symbol, at: ts.Node) => {
    const decl = p.valueDeclaration ?? p.declarations?.[0]
    const optional = p.flags & ts.SymbolFlags.Optional ? '?' : ''
    let text = typeText(checker.getTypeOfSymbolAtLocation(p, decl ?? at), at, !optional)
    if (text.length > TYPE_MAX) text = declaredText(decl) ?? text
    const note = doc(p, PROP_DOC_MAX, true)
    return `  ${p.getName()}${optional}: ${text}${note ? `  ${note}` : ''}`
  }

  // Props declared in src/ are the component's own; required ones first.
  const ownProps = (type: ts.Type) =>
    type
      .getProperties()
      .filter((p) => (p.declarations ?? []).some(isLocal))
      .filter((p) => !OBVIOUS.has(p.getName()))
      .sort(
        (a, b) =>
          (a.flags & ts.SymbolFlags.Optional ? 1 : 0) - (b.flags & ts.SymbolFlags.Optional ? 1 : 0)
      )

  // What a props type passes the rest through to: the parts of its
  // declaration that are not written in src/ (`ComponentProps<'div'>`, a
  // Radix primitive's props).
  const throughNode = (node: ts.Node | undefined): string[] => {
    if (!node) return []
    if (ts.isIntersectionTypeNode(node)) return node.types.flatMap(throughNode)
    if (ts.isParenthesizedTypeNode(node)) return throughNode(node.type)
    if (ts.isTypeLiteralNode(node)) return []
    if (ts.isTypeReferenceNode(node) || ts.isExpressionWithTypeArguments(node)) {
      const sym = checker.getSymbolAtLocation(
        ts.isTypeReferenceNode(node) ? node.typeName : node.expression
      )
      const decl = sym && target(sym).declarations?.[0]
      if (decl && isLocal(decl)) return throughDecl(decl)
    }
    return [clean(node.getText())]
  }
  const throughDecl = (decl: ts.Declaration): string[] => {
    if (ts.isInterfaceDeclaration(decl)) {
      return (decl.heritageClauses ?? []).flatMap((h) => h.types.flatMap(throughNode))
    }
    if (ts.isTypeAliasDeclaration(decl)) return throughNode(decl.type)
    return []
  }
  // From a resolved type, when there is no annotation in src/ to read.
  const throughType = (type: ts.Type): string[] => {
    const decl = (type.aliasSymbol ?? type.getSymbol())?.declarations?.[0]
    if (decl && isLocal(decl)) return throughDecl(decl)
    return [clean(checker.typeToString(type, undefined, FORMAT))]
  }

  const propsLines = (type: ts.Type, through: string[], at: ts.Node) => {
    const lines = ownProps(type).map((p) => propLine(p, at))
    const rest = [...new Set(through)]
    if (rest.length) lines.push(`  + ${track(rest.join(' & '))}`)
    return lines
  }

  // A header line, then its body; a body of just a `+` line joins the header.
  const entry = (head: string, note: string, body: string[]) => {
    if (body.length === 1 && body[0].startsWith('  + ') && !note) return `${head}${body[0]}`
    return [`${head}${note ? ` - ${note}` : ''}`, ...body].join('\n')
  }

  // A type parameter as written, with its constraint and default: `T extends string`.
  const typeParam = (t: ts.TypeParameter) => {
    const decl = t.getSymbol()?.declarations?.[0]
    return decl ? track(clean(decl.getText())) : checker.typeToString(t)
  }

  const entries: ApiEntry[] = []
  const fileOf = (node: ts.Node) => resolve(node.getSourceFile().fileName).slice(srcDir.length).split(sep).join('/')
  const add = (kind: ApiKind, name: string, node: ts.Node, text: string) => {
    if (text) entries.push({ kind, name, file: fileOf(node), text })
  }
  // Props types already shown as a component's props.
  const shownProps = new Set<string>()

  const signature = (name: string, sig: ts.Signature) => {
    const params = sig.getParameters().map((p) => {
      const decl = p.valueDeclaration as ts.ParameterDeclaration | undefined
      const optional = decl?.questionToken || decl?.initializer ? '?' : ''
      const rest = decl?.dotDotDotToken ? '...' : ''
      const label = decl && !ts.isIdentifier(decl.name) ? 'options' : p.getName()
      const type = checker.getTypeOfSymbolAtLocation(p, decl ?? sig.getDeclaration())
      let text = typeText(type, decl, !optional && !rest)
      if (text.length > TYPE_MAX) {
        // A class-variance-authority function: name the options, not the class map.
        const keys = checker.getNonNullableType(type).getProperties().map((k) => `${k.getName()}?`)
        text = `{ ${keys.join(', ')} }`
      }
      return `${rest}${label}${optional}: ${text}`
    })
    const returns = clean(checker.typeToString(sig.getReturnType(), undefined, FORMAT))
    return `${name}(${params.join(', ')}): ${track(returns)}`
  }

  for (const [name, sym] of exported) {
    const real = target(sym)
    if (!(real.flags & ts.SymbolFlags.Value)) continue
    const decl = real.valueDeclaration ?? real.declarations?.[0]
    if (!decl) continue
    const type = checker.getTypeOfSymbolAtLocation(real, decl)
    const sigs = type.getCallSignatures()
    const isConst = /^[A-Z0-9_]+$/.test(name)
    const isContext = !!type.getProperty('Provider') && !!type.getProperty('Consumer')
    const isComponent = /^[A-Z]/.test(name) && !isConst && !isContext && sigs.length > 0

    if (isComponent) {
      const sig = sigs[0]
      const params = sig.getTypeParameters() ?? []
      const generic = params.length ? `<${params.map(typeParam).join(', ')}>` : ''
      const param = sig.getParameters()[0]
      let body: string[] = []
      if (param) {
        const pDecl = param.valueDeclaration as ts.ParameterDeclaration | undefined
        const pType = checker.getTypeOfSymbolAtLocation(param, pDecl ?? decl)
        const annotation = pDecl && isLocal(pDecl) ? pDecl.type : undefined
        if (annotation && ts.isTypeReferenceNode(annotation)) shownProps.add(annotation.typeName.getText())
        body = propsLines(pType, annotation ? throughNode(annotation) : throughType(pType), pDecl ?? decl)
      }
      add('component', name, decl, entry(`${name}${generic}`, doc(real, DOC_MAX), body))
      continue
    }

    if (sigs.length && !isContext) {
      const lines = sigs.map((s) => signature(name, s))
      const note = doc(real, DOC_MAX)
      if (note) lines.push(`  ${note}`)
      // A function with members of its own (`toast.dismiss`).
      for (const p of type.getProperties()) {
        const s = checker.getTypeOfSymbolAtLocation(p, decl).getCallSignatures()[0]
        if (s) lines.push(`  ${signature(`.${p.getName()}`, s)}`)
      }
      add('function', name, decl, lines.join('\n'))
      continue
    }

    let text = typeText(type, decl)
    if (text.length > TYPE_MAX) {
      // A long map: its keys are what a caller uses.
      const keys = type.getProperties().map((p) => p.getName())
      text = keys.length ? `{ ${keys.join(', ')} }` : text
    }
    const note = doc(real, DOC_MAX)
    add('constant', name, decl, `${name}: ${text}${note ? `  ${note}` : ''}`)
  }

  const typeEntry = (name: string, real: ts.Symbol, note = '') => {
    const decl = real.declarations?.[0]
    if (!decl) return ''
    const typeParams =
      (ts.isInterfaceDeclaration(decl) || ts.isTypeAliasDeclaration(decl)) && decl.typeParameters
        ? `<${decl.typeParameters.map((p) => track(clean(p.getText()))).join(', ')}>`
        : ''
    const type = checker.getDeclaredTypeOfSymbol(real)
    // A helper's own comment may be the file's header; it gets the note only.
    const text = note || doc(real, DOC_MAX)
    if (ts.isInterfaceDeclaration(decl) || (ts.isTypeAliasDeclaration(decl) && ts.isTypeLiteralNode(decl.type))) {
      return entry(`${name}${typeParams}`, text, propsLines(type, throughDecl(decl), decl))
    }
    if (ts.isTypeAliasDeclaration(decl) && ts.isMappedTypeNode(decl.type)) {
      // `{ [A in Axis]?: Option<A> }`: the keys and their values, worked out.
      return entry(`${name}${typeParams}`, text, type.getProperties().map((p) => propLine(p, decl)))
    }
    let value = ts.isTypeAliasDeclaration(decl)
      ? clean(checker.typeToString(type, decl, FORMAT | ts.TypeFormatFlags.InTypeAlias))
      : name
    if (value.length > TYPE_MAX && ts.isTypeAliasDeclaration(decl)) {
      const literals = type.isUnion() && type.types.every((t) => t.isStringLiteral())
      // A union of names is spelled out unless it is very long.
      if (!literals) value = clean(decl.type.getText())
      else if (value.length > TYPE_MAX * 3) value = `string (one of ${(type as ts.UnionType).types.length} names)`
    }
    return `${name}${typeParams} = ${track(value)}${text ? `  ${text}` : ''}`
  }

  for (const [name, sym] of exported) {
    const real = target(sym)
    if (!(real.flags & ts.SymbolFlags.Type) || real.flags & ts.SymbolFlags.Value) continue
    if (shownProps.has(name) && /Props$/.test(name)) continue
    if (real.declarations?.[0]) add('type', name, real.declarations[0], typeEntry(name, real))
  }

  // Unexported types the entries above use, until none is left unlisted.
  const done = new Set<string>()
  for (let pending = [...referenced]; pending.length; pending = [...referenced].filter((n) => !done.has(n))) {
    for (const name of pending) {
      done.add(name)
      const sym = unexported.get(name)!
      if (sym.declarations?.[0]) add('helper', name, sym.declarations[0], typeEntry(name, sym, '(not exported)'))
    }
  }

  return entries
}

export type ApiKind = 'component' | 'function' | 'type' | 'helper' | 'constant'

/** One entry of the reference: a header line and its indented body. */
export interface ApiEntry {
  kind: ApiKind
  name: string
  /** The source file it is declared in, relative to src/. */
  file: string
  text: string
}

const SECTIONS: [string, ApiKind[]][] = [
  ['Components', ['component']],
  ['Functions and hooks', ['function']],
  ['Types', ['type', 'helper']],
  ['Constants', ['constant']]
]

/** Entries under `### Components` / `### Functions and hooks` / ... headings. */
export function renderSections(entries: ApiEntry[], level = '###'): string[] {
  return SECTIONS.flatMap(([title, kinds]) => {
    const lines = entries.filter((e) => kinds.includes(e.kind)).map((e) => e.text)
    return lines.length ? [`${level} ${title}`, '', ...lines, ''] : []
  })
}

export const READING_NOTE = [
  "Every name is exported from './trayo-ui' (types with `import type { Column, PersonLike }",
  "from './trayo-ui'`). A component lists its own props, one per line (`?` = optional;",
  'className is accepted everywhere). A `+` line names what the rest of its props pass',
  "through to: an HTML element's attributes (`ComponentProps<'div'>`) or a Radix primitive's",
  'props. `(not exported)` marks a type you meet in a signature but cannot import.'
]

// The TypeScript program is the slow part; every page of the site build asks.
const cache = new Map<string, ApiEntry[]>()
export function apiEntries(root: string): ApiEntry[] {
  let out = cache.get(root)
  if (!out) cache.set(root, (out = collect(root)))
  return out
}

/** The whole reference as one section (llms-full.txt). */
export function apiReference(root: string): string {
  return [
    '## API reference',
    '',
    'Generated from the TypeScript types of src/index.ts.',
    ...READING_NOTE,
    '',
    ...renderSections(apiEntries(root))
  ].join('\n')
}

// Names as a reader would write them: no `React.` or `import("...")` prefixes,
// one line, ASCII only (llms.txt is served as plain text).
function clean(s: string): string {
  // Backticks stay: in a type they are a template literal.
  return ascii(
    s
      .replace(/import\("[^"]*"\)\./g, '')
      .replace(/\bReact\./g, '')
      // Members written one per line in the source get their separator back.
      .replace(/([^{;,(<|&\s])[ \t]*\n\s*(?=[^})>,\s|&])/g, '$1; ')
      .replace(/\s+/g, ' ')
      .replace(/< /g, '<')
      .replace(/ >/g, '>')
  )
}

function plain(s: string): string {
  return ascii(s.replace(/`/g, ''))
}

function ascii(s: string): string {
  return s
    .replace(/[—–]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/→/g, '->')
    .replace(/·/g, '-')
    .replace(/[^\x00-\x7f]/g, '')
}
