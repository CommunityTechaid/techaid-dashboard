// CI guard: validates every GraphQL operation the dashboard sends against the
// server's schema, with no token, no browser and no running API. Turns "the org
// lookup queried a field that does not exist and never returned a row" and "the
// save used the bare plural instead of the *Connection field" into a red build
// at PR time instead of a UAT surprise.
//
// Why SDL files and not introspection: introspection is disabled on the API, so
// the server repo's `src/main/resources/graphql/*.graphqls` (Spring GraphQL) are
// the only source of the schema. CI sparse-checks them out of
// CommunityTechaid/techaid-server (see the `graphql-schema` job in ci.yml).
//
// What is checked: every `gql` tagged template under src/, plus plain string
// constants that look like a GraphQL document (the HttpClient/fetch callers:
// featureFlagsPublic, buildInfo, the public booking API ...). Interpolations
// (`${MEMBERSHIP_SELECTION}`, `${someFragmentDoc}`, a function parameter such as
// `membership: string`) are resolved with the TypeScript type checker: constants
// and imports are followed, a parameter is resolved from every call site, and a
// conditional contributes both branches, so each variant the app can actually
// send is validated. A document whose interpolation cannot be resolved is
// reported as NOT COVERED (and fails the check) rather than silently skipped.
//
// Validation uses graphql-js's standard rules except NoUnusedFragmentsRule: a
// document that only defines fragments (to be interpolated elsewhere) would
// otherwise be flagged, and an unused fragment is not a drift hazard.
//
// Usage: node build/check-graphql-schema.mjs [schemaDir]
//   GRAPHQL_CHECK_VERBOSE=1 lists every document found.
//   schemaDir defaults to $GRAPHQL_SCHEMA_DIR, then .server-schema/src/main/resources/graphql
//   Known, accepted errors live in build/graphql-schema-known-errors.json (each with a reason).

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import ts from 'typescript';
import { buildASTSchema, parse, validate, specifiedRules, NoUnusedFragmentsRule, Kind } from 'graphql';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, '..');
const knownErrorsPath = path.join(__dirname, 'graphql-schema-known-errors.json');
const MAX_VARIANTS = 64;

// Scalars the server implements in Kotlin (Spring GraphQL RuntimeWiring) without an SDL
// `scalar` declaration. Validation only needs the name to exist; add here, with a reason,
// only if the server schema references a scalar it never declares.
const SCALAR_STUBS = [];

function fail(msg) {
  console.error(`graphql:check: ${msg}`);
  process.exit(1);
}

// ---------------------------------------------------------------- schema
function loadSchema(dir) {
  if (!fs.existsSync(dir)) {
    fail(`schema directory not found: ${dir}\n  (CI checks it out into .server-schema; locally pass the path to techaid-server/src/main/resources/graphql)`);
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.graphqls') || f.endsWith('.graphql')).sort();
  if (files.length === 0) fail(`no .graphqls files in ${dir}`);
  // Spring GraphQL merges every file into one schema (`extend type Query` across files),
  // so concatenate and parse as a single document.
  let sdl = SCALAR_STUBS.map((s) => `scalar ${s}\n`).join('');
  for (const f of files) sdl += `\n# ---- ${f}\n${fs.readFileSync(path.join(dir, f), 'utf8')}\n`;
  try {
    return { schema: buildASTSchema(parse(sdl)), fileCount: files.length };
  } catch (e) {
    fail(`could not build the schema from ${dir}: ${e.message}`);
  }
}

// ---------------------------------------------------------------- extraction
function createProgram() {
  const cfgPath = path.join(repoRoot, 'src', 'tsconfig.app.json');
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, path.dirname(cfgPath));
  // Every non-spec .ts under src/, not just what main.ts reaches: a lazily-loaded or orphaned file
  // that still sends an operation must be checked too.
  const rootNames = ts.sys.readDirectory(path.join(repoRoot, 'src'), ['.ts'], undefined, ['**/*.ts']).filter((f) => !/\.spec\.ts$|\.d\.ts$/.test(f));
  return ts.createProgram({ rootNames, options: { ...parsed.options, noEmit: true } });
}

const GQL_START = /^\s*(query|mutation|subscription|fragment)\b|^\s*\{\s*[A-Za-z_]/;

class Unresolved extends Error {}

function cartesian(parts) {
  let out = [''];
  for (const options of parts) {
    const next = [];
    for (const a of out) for (const b of options) next.push(a + b);
    out = [...new Set(next)];
    if (out.length > MAX_VARIANTS) throw new Unresolved(`more than ${MAX_VARIANTS} variants`);
  }
  return out;
}

function makeEvaluator(checker) {
  const seen = new Set();

  function resolveSymbol(node) {
    let sym = checker.getSymbolAtLocation(node);
    if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
    return sym;
  }

  function callSites(fnNode, program) {
    // All call expressions whose callee resolves to the function-valued declaration.
    const decl = fnNode.parent && ts.isVariableDeclaration(fnNode.parent) ? fnNode.parent : fnNode;
    const name = decl.name;
    const sites = [];
    if (!name || !ts.isIdentifier(name)) return sites;
    for (const sf of program.getSourceFiles()) {
      if (sf.isDeclarationFile) continue;
      const visit = (n) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name.text) {
          const s = resolveSymbol(n.expression);
          if (s && s.declarations && s.declarations.includes(decl)) sites.push(n);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    return sites;
  }

  function evalNode(node, program) {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression?.(node)) {
      return evalNode(node.expression, program);
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
    if (ts.isTemplateExpression(node)) {
      const parts = [[node.head.text]];
      for (const span of node.templateSpans) {
        parts.push(evalNode(span.expression, program));
        parts.push([span.literal.text]);
      }
      return cartesian(parts);
    }
    if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'gql') return evalNode(node.template, program);
    if (ts.isConditionalExpression(node)) {
      return [...new Set([...evalNode(node.whenTrue, program), ...evalNode(node.whenFalse, program)])];
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return cartesian([evalNode(node.left, program), evalNode(node.right, program)]);
    }
    if (ts.isIdentifier(node)) {
      if (node.text === 'undefined') return [''];
      const sym = resolveSymbol(node);
      const decl = sym && sym.declarations && sym.declarations[0];
      if (!decl) throw new Unresolved(`cannot resolve \`${node.text}\``);
      const key = `${decl.getSourceFile().fileName}:${decl.pos}`;
      if (seen.has(key)) throw new Unresolved(`circular reference via \`${node.text}\``);
      seen.add(key);
      try {
        if (ts.isVariableDeclaration(decl) && decl.initializer) return evalNode(decl.initializer, program);
        if (ts.isParameter(decl)) return evalParameter(decl, program, node.text);
      } finally {
        seen.delete(key);
      }
      throw new Unresolved(`cannot evaluate \`${node.text}\``);
    }
    throw new Unresolved(`unsupported interpolation \`${node.getText().slice(0, 60)}\``);
  }

  function evalParameter(param, program, name) {
    const fn = param.parent;
    const idx = fn.parameters.indexOf(param);
    const sites = callSites(fn, program);
    if (sites.length === 0) throw new Unresolved(`parameter \`${name}\` has no call sites to resolve it from`);
    const values = new Set();
    for (const call of sites) {
      const arg = call.arguments[idx];
      const opts = arg ? evalNode(arg, program) : param.initializer ? evalNode(param.initializer, program) : [''];
      for (const o of opts) values.add(o);
    }
    return [...values];
  }

  return evalNode;
}

function extractDocuments(program) {
  const checker = program.getTypeChecker();
  const evalNode = makeEvaluator(checker);
  const docs = []; // { file, line, texts[] , error? }
  const srcPrefix = path.join(repoRoot, 'src').split(path.sep).join('/') + '/';
  const rel = (f) => path.relative(repoRoot, f).split(path.sep).join('/');

  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile || !sf.fileName.startsWith(srcPrefix)) continue;
    const visit = (n, inGql) => {
      const isGql = ts.isTaggedTemplateExpression(n) && n.tag.getText() === 'gql';
      const isStr = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n);
      let candidate = null;
      if (isGql) candidate = n.template;
      else if (isStr && !inGql) {
        const head = ts.isTemplateExpression(n) ? n.head.text : n.text;
        if (GQL_START.test(head) && /[{]/.test(n.getText()) && !(ts.isTemplateExpression(n.parent) || ts.isTemplateSpan(n.parent))) candidate = n;
      }
      if (candidate) {
        const { line } = sf.getLineAndCharacterOfPosition(candidate.getStart());
        const entry = { file: rel(sf.fileName), line: line + 1, kind: isGql ? 'gql' : 'string' };
        try {
          entry.texts = evalNode(candidate, program);
        } catch (e) {
          if (!(e instanceof Unresolved)) throw e;
          entry.error = e.message;
        }
        docs.push(entry);
        // Do not descend: nested templates are part of this document's evaluation.
        return;
      }
      ts.forEachChild(n, (c) => visit(c, inGql || isGql));
    };
    visit(sf, false);
  }
  return docs;
}

// ---------------------------------------------------------------- main
function main() {
  const schemaDir = path.resolve(process.argv[2] || process.env.GRAPHQL_SCHEMA_DIR || path.join(repoRoot, '.server-schema', 'src', 'main', 'resources', 'graphql'));
  const { schema, fileCount } = loadSchema(schemaDir);

  const known = fs.existsSync(knownErrorsPath) ? JSON.parse(fs.readFileSync(knownErrorsPath, 'utf8')) : [];
  for (const k of known) {
    if (!k.file || !k.message || !k.reason) fail(`${knownErrorsPath}: every entry needs file, message and reason`);
  }
  const usedKnown = new Set();

  const program = createProgram();
  const docs = extractDocuments(program);
  const rules = specifiedRules.filter((r) => r !== NoUnusedFragmentsRule);

  const errors = [];
  const notCovered = [];
  let validated = 0;
  let operations = 0;
  const skippedStrings = [];

  for (const d of docs) {
    if (process.env.GRAPHQL_CHECK_VERBOSE) console.log(`  ${d.kind.padEnd(6)} ${d.file}:${d.line}${d.error ? ' UNRESOLVED ' + d.error : ` (${d.texts.length} variant${d.texts.length > 1 ? 's' : ''})`}`);
    if (d.error) {
      // A plain string that merely looks like GraphQL but cannot be resolved is a heuristic
      // miss, not a gap in the gql coverage: report it but do not fail on it.
      (d.kind === 'gql' ? notCovered : skippedStrings).push(`${d.file}:${d.line} — ${d.error}`);
      continue;
    }
    for (const text of d.texts) {
      let ast;
      try {
        ast = parse(text);
      } catch (e) {
        if (d.kind === 'string') {
          skippedStrings.push(`${d.file}:${d.line} — not a GraphQL document (${e.message})`);
          continue;
        }
        errors.push({ file: d.file, line: d.line, op: '(unparsable)', message: e.message });
        continue;
      }
      validated++;
      const opNames = ast.definitions
        .filter((x) => x.kind === Kind.OPERATION_DEFINITION)
        .map((x) => x.name?.value ?? '(anonymous)');
      operations += opNames.length;
      for (const err of validate(schema, ast, rules)) {
        const docLine = err.locations?.[0]?.line;
        const owner = ast.definitions.find(
          (x) => x.loc && err.nodes?.[0]?.loc && x.loc.start <= err.nodes[0].loc.start && err.nodes[0].loc.end <= x.loc.end,
        );
        errors.push({
          file: d.file,
          line: d.line + (docLine ? docLine - 1 : 0),
          op: owner?.name?.value ?? opNames.join(',') ?? '(unknown)',
          message: err.message,
        });
      }
    }
  }

  // De-duplicate (a parameterised document is validated once per variant).
  const uniq = new Map();
  for (const e of errors) uniq.set(`${e.file}|${e.op}|${e.message}`, e);
  const fresh = [];
  for (const e of uniq.values()) {
    const k = known.findIndex((x) => x.file === e.file && x.message === e.message && (!x.operation || x.operation === e.op));
    if (k >= 0) usedKnown.add(k);
    else fresh.push(e);
  }

  console.log(
    `graphql:check: ${fileCount} schema files; ${docs.length - skippedStrings.length} documents found, ` +
      `${validated} variants / ${operations} operations validated; ${uniq.size - fresh.length} known error(s) allowlisted.`,
  );
  for (const s of skippedStrings) console.log(`  note (string, not validated): ${s}`);
  known.forEach((k, i) => {
    if (!usedKnown.has(i)) console.warn(`  warning: stale allowlist entry no longer matches anything: ${k.file} — ${k.message}`);
  });

  let bad = false;
  if (notCovered.length) {
    bad = true;
    console.error(`\nNOT COVERED — interpolation could not be resolved statically (${notCovered.length}):`);
    for (const n of notCovered) console.error(`  ${n}`);
  }
  if (fresh.length) {
    bad = true;
    console.error(`\nSchema validation errors (${fresh.length}):`);
    for (const e of fresh) console.error(`  ${e.file}:${e.line}  [${e.op}]  ${e.message}`);
  }
  if (bad) {
    console.error('\ngraphql:check FAILED. Fix the operation, or — if the server change is not on `dev` yet — add a reasoned entry to build/graphql-schema-known-errors.json.');
    process.exit(1);
  }
  console.log('graphql:check OK');
}

main();
