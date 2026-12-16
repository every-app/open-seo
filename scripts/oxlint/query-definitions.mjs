import { existsSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { parseSync } from "oxc-parser";
import {
  imported,
  modulePath,
  propertyName,
  src,
  localValue,
  unwrap,
} from "./ast.mjs";

export function returned(fn) {
  const body = fn?.body;
  if (body?.type !== "BlockStatement") return unwrap(body);
  // Follow local const aliases only when there is a single return path.
  const last = body.body.at(-1);
  if (last?.type !== "ReturnStatement") return;
  let value = unwrap(last.argument);
  for (let i = body.body.length - 2; i >= 0; i--) {
    const statement = body.body[i];
    if (statement.type !== "VariableDeclaration" || statement.kind !== "const")
      return;
    if (value?.type !== "Identifier") continue;
    const def = statement.declarations.find((d) => d.id.name === value.name);
    if (def) value = unwrap(def.init);
  }
  return value;
}

function serverContext(node, imports, locals) {
  let projectInput = false;
  while (
    node?.type === "CallExpression" &&
    node.callee.type === "MemberExpression"
  ) {
    // Access checks run before there is a project context. Their validator
    // can still make the query project-specific when data is spread in.
    const method = propertyName(node.callee);
    if (method === "validator") {
      const arg = node.arguments[0];
      const schema = locals.get(arg?.name) ?? arg;
      const shape =
        schema?.type === "CallExpression" &&
        propertyName(schema.callee) === "object" &&
        schema.arguments[0];
      projectInput =
        shape?.type === "ObjectExpression" &&
        shape.properties.some((p) => propertyName(p) === "projectId");
    }
    if (method === "middleware") {
      const guard = imports.get(node.arguments[0]?.name);
      if (guard?.module === "@/serverFunctions/middleware")
        return { middleware: guard.name, projectInput };
    }
    node = node.callee.object;
  }
}

// Parse imports on demand. Never execute a server module in the linter.
function readExports(module) {
  const base = join(src, module.slice(2));
  if (!base.startsWith(src + sep)) return;
  const file = [
    base + ".ts",
    base + ".tsx",
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ].find(existsSync);
  if (!file) return;
  const parsed = parseSync(file, readFileSync(file, "utf8"));
  if (parsed.errors.length) return;
  const reference = (source, entry) => ({
    module: modulePath({ filename: file }, source.value),
    name: entry.importName.name,
  });
  const imports = new Map();
  for (const { moduleRequest, entries } of parsed.module.staticImports)
    for (const entry of entries)
      if (!entry.isType && entry.importName.kind === "Name")
        imports.set(entry.localName.value, reference(moduleRequest, entry));

  const locals = new Map();
  for (const statement of parsed.program.body) {
    const decl = statement.declaration ?? statement;
    if (decl.type === "FunctionDeclaration" && decl.id)
      locals.set(decl.id.name, decl);
    if (decl.type === "VariableDeclaration" && decl.kind === "const")
      for (const { id, init } of decl.declarations)
        if (id.type === "Identifier") locals.set(id.name, init);
  }

  // Oxc maps export aliases to their local name or original import, including
  // import-then-export. Follow just the symbol the query actually uses.
  const definitions = new Map();
  for (const { entries } of parsed.module.staticExports) {
    for (const entry of entries) {
      const name = entry.exportName.name;
      if (entry.isType || !name) continue;
      if (entry.moduleRequest) {
        definitions.set(name, reference(entry.moduleRequest, entry));
        continue;
      }
      const fn = locals.get(entry.localName.name);
      if (!fn) continue;
      const server = serverContext(fn, imports, locals);
      definitions.set(name, server ? { name, ...server } : { fn, imports });
    }
  }
  return definitions;
}

// Keep the cache local to a single linted file. An edit to a factory or
// middleware in another file must be visible on the next lint run.
export function queryDefinitions(context) {
  const modules = new Map();
  return (callee, scope) => {
    let symbol = scope?.imports
      ? scope.imports.get(callee.name)
      : imported(context, callee);
    // Keep re-exports within the same source roots and stop on cycles.
    for (let depth = 0; symbol; depth++) {
      const { module, name } = symbol;
      if (
        depth > 10 ||
        (!module.startsWith("@/serverFunctions/") &&
          !module.startsWith("@/client/"))
      )
        return;
      if (!modules.has(module)) modules.set(module, readExports(module));
      const def = modules.get(module)?.get(name);
      if (!def?.module) return def;
      symbol = def;
    }
    if (scope?.imports) return;
    return { fn: localValue(context, callee) };
  };
}
