// Checks that the keys the code asks for exist in the English messages.
// check-i18n.mjs only compares locales with each other; this one reads the
// source: every translator made by useTranslations / getTranslations and
// every call on it with a literal key (static or template string).
//
//   node scripts/check-i18n-usage.mjs            frontend (this folder)
//   node scripts/check-i18n-usage.mjs ../admin   admin (single messages/en.json)
//   add --dynamic to also list calls whose key is a variable (review by hand)
//
// Template keys like t(`status.${s}`) pass when at least one key matches the
// pattern; the script cannot know every value of ${s}, so --dynamic lists them.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const showDynamic = args.includes("--dynamic");
const rootDir = path.resolve(here, args.find((a) => !a.startsWith("--")) ?? ".");

function flatten(obj, prefix = "", out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    out.add(key);
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
  }
  return out;
}

function loadKeys() {
  const single = path.join(rootDir, "messages", "en.json");
  if (fs.existsSync(single)) return flatten(JSON.parse(fs.readFileSync(single, "utf-8")));
  const dir = path.join(rootDir, "messages", "en");
  const keys = new Set();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const ns = f.slice(0, -5);
    keys.add(ns);
    flatten(JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8")), ns, keys);
  }
  return keys;
}

const keys = loadKeys();
const keyList = [...keys];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", "test-results", "tests"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const sources = ["app", "components", "lib", "hook", "hooks"]
  .map((d) => path.join(rootDir, d))
  .filter((d) => fs.existsSync(d))
  .flatMap((d) => walk(d));

const bindRe =
  /(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:["']([^"']*)["']|\{[^}]*?namespace:\s*["']([^"']*)["'][^}]*\})?\s*\)/g;

const missing = [];
const dynamic = [];
let checked = 0;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

for (const file of sources) {
  const src = fs.readFileSync(file, "utf-8");
  const rel = path.relative(rootDir, file).replace(/\\/g, "/");
  const bindings = [...src.matchAll(bindRe)].map((m) => ({ name: m[1], ns: m[2] ?? m[3] ?? "", at: m.index }));
  if (!bindings.length) continue;
  const lineOf = (i) => src.slice(0, i).split("\n").length;
  for (const name of new Set(bindings.map((b) => b.name))) {
    const callRe = new RegExp(`(?<![\\w.])${name}(\\.rich|\\.raw|\\.markup|\\.has)?\\(\\s*([^,)]*)`, "g");
    for (const m of src.matchAll(callRe)) {
      const binding = bindings.filter((b) => b.name === name && b.at < m.index).pop();
      if (!binding) continue;
      const arg = m[2].trim();
      const isHas = m[1] === ".has";
      const full = (k) => (binding.ns ? `${binding.ns}.${k}` : k);
      const where = `${rel}:${lineOf(m.index)}`;
      const lit = arg.match(/^(["'])(.*)\1$/);
      if (lit) {
        checked++;
        if (!isHas && !keys.has(full(lit[2]))) missing.push(`${where}  ${full(lit[2])}`);
        continue;
      }
      const tpl = arg.match(/^`(.*)`$/);
      if (tpl) {
        checked++;
        const pattern = new RegExp(
          "^" + tpl[1].split(/\$\{[^}]*\}/).map(escapeRe).join("[^.]+") + "$",
        );
        const prefix = binding.ns ? `${binding.ns}.` : "";
        const hits = keyList.filter((k) => k.startsWith(prefix) && pattern.test(k.slice(prefix.length)));
        if (!hits.length && !isHas) missing.push(`${where}  ${full(tpl[1])}  (no key matches)`);
        else if (!isHas) dynamic.push(`${where}  ${full(tpl[1])}  (${hits.length} keys match)`);
        continue;
      }
      if (arg && !isHas) dynamic.push(`${where}  ${binding.ns || "(root)"} <- ${arg}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Scoped namespaces (frontend only). The root layout sends client components
// only GLOBAL_NAMESPACES; an area layout adds its scope with
// <ScopedIntlProvider scope="x">. A client component that reads a scoped
// namespace on a page outside that scope shows raw keys.
// ---------------------------------------------------------------------------
const scopeFile = path.join(rootDir, "components", "i18n", "ScopedIntlProvider.tsx");
if (fs.existsSync(scopeFile)) {
  const scopeSrc = fs.readFileSync(scopeFile, "utf-8");
  const body = scopeSrc.match(/SCOPES\s*=\s*\{([\s\S]*?)\}\s*as const/)[1];
  const scopes = {};
  for (const m of body.matchAll(/(\w+):\s*\[([^\]]*)\]/g)) scopes[m[1]] = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  const always = [...(scopeSrc.match(/ALWAYS_GLOBAL\s*=\s*new Set<string>\(\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  const scoped = new Set(Object.values(scopes).flat());
  const isGlobal = (ns) => !scoped.has(ns) || always.includes(ns);

  // Import graph (static and dynamic imports, "@/..." and relative paths).
  const exts = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"];
  const resolve = (from, spec) => {
    const base = spec.startsWith("@/") ? path.join(rootDir, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
    if (!base) return null;
    for (const e of exts) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return base + e;
    return null;
  };
  const text = new Map(sources.map((f) => [f, fs.readFileSync(f, "utf-8")]));
  const importers = new Map(sources.map((f) => [f, new Set()]));
  const deps = new Map(sources.map((f) => [f, new Set()]));
  for (const [f, src] of text) {
    for (const m of src.matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)) {
      const target = resolve(f, m[1]);
      if (target && importers.has(target)) {
        importers.get(target).add(f);
        deps.get(f).add(target);
      }
    }
  }
  // Client files: "use client" and everything they import.
  const client = new Set();
  const stack = sources.filter((f) => /^\s*["']use client["']/.test(text.get(f)));
  while (stack.length) {
    const f = stack.pop();
    if (client.has(f)) continue;
    client.add(f);
    for (const d of deps.get(f)) stack.push(d);
  }
  const appDir = path.join(rootDir, "app");
  const scopesOfRoute = (entry) => {
    // Scopes given by layout.tsx files from the entry's folder up to app/.
    const found = [];
    for (let dir = path.dirname(entry); dir.startsWith(appDir); dir = path.dirname(dir)) {
      const layout = path.join(dir, "layout.tsx");
      const m = fs.existsSync(layout) && fs.readFileSync(layout, "utf-8").match(/ScopedIntlProvider\s+scope="(\w+)"/);
      if (m) found.push(m[1]);
    }
    return found;
  };
  const entriesOf = (file) => {
    const seen = new Set();
    const out = new Set();
    const todo = [file];
    while (todo.length) {
      const f = todo.pop();
      if (seen.has(f)) continue;
      seen.add(f);
      if (f.startsWith(appDir) && /[\\/](page|layout|template|error|not-found|loading)\.tsx$/.test(f)) out.add(f);
      for (const i of importers.get(f) ?? []) todo.push(i);
    }
    return [...out];
  };
  for (const f of client) {
    const src = text.get(f);
    const used = new Set([...src.matchAll(/useTranslations\(\s*["']([^"'.]+)/g)].map((m) => m[1]));
    for (const ns of used) {
      if (isGlobal(ns)) continue;
      for (const entry of entriesOf(f)) {
        const have = scopesOfRoute(entry).flatMap((s) => scopes[s] ?? []);
        if (!have.includes(ns)) {
          missing.push(
            `${path.relative(rootDir, f).replace(/\\/g, "/")}  reads "${ns}", not sent to ${path.relative(rootDir, entry).replace(/\\/g, "/")}`,
          );
        }
      }
    }
  }
}

if (showDynamic && dynamic.length) {
  console.log(`Keys built at run time (${dynamic.length}), check their values by hand:`);
  for (const d of dynamic) console.log("  " + d);
}
if (missing.length) {
  console.error(`Missing message keys (${missing.length}):\n` + missing.map((m) => "  - " + m).join("\n"));
  process.exit(1);
}
console.log(`i18n usage check passed: ${checked} literal keys found in ${path.basename(rootDir)}/messages/en.`);
