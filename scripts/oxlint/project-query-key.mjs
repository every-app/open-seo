import {
  importedName,
  isFunction,
  propertyName,
  variableOf,
  localValue,
  unwrap,
} from "./ast.mjs";
import { queryDefinitions, returned } from "./query-definitions.mjs";

function prop(object, name, resolve, depth = 0) {
  if (object?.type !== "ObjectExpression" || depth > 10) return;
  // Later spreads can replace an earlier property.
  for (let i = object.properties.length - 1; i >= 0; i--) {
    const entry = object.properties[i];
    if (entry.type === "Property" && propertyName(entry) === name)
      return entry.value;
    if (entry.type === "SpreadElement" && resolve) {
      const value = prop(resolve(entry.argument), name, resolve, depth + 1);
      if (value) return value;
    }
  }
}

function mappedInput(fn) {
  const call = fn.parent;
  if (
    call?.type === "CallExpression" &&
    call.arguments[0] === fn &&
    call.callee.type === "MemberExpression" &&
    ["map", "flatMap"].includes(propertyName(call.callee))
  )
    return call.callee.object;
}

function* constants(fn) {
  if (fn.body.type !== "BlockStatement") return;
  for (const statement of fn.body.body) {
    if (statement.kind === "const") yield* statement.declarations;
  }
}

// A wrapper may rename the request or the ID. Bind its parameters to the
// caller's expressions, so the two sides of the query compare in one scope.
function bind(def, values) {
  const args = new Map();
  for (const [index, param] of def.fn.params.entries()) {
    const target = param.type === "AssignmentPattern" ? param.left : param;
    const value = values[index];
    if (target.type === "Identifier") args.set(target.name, value);
    if (target.type === "ObjectPattern") {
      for (const field of target.properties) {
        if (field.value?.type !== "Identifier") continue;
        // ({projectId: id}) => ... is the same binding as input.projectId.
        args.set(field.value.name, {
          type: "MemberExpression",
          object: value,
          property: field.key,
          computed: field.computed,
        });
      }
    }
  }
  // Oxlint only has bindings for the file being linted. In an imported
  // wrapper, follow only immutable bindings in its outer scope.
  const locals = new Map();
  if (def.imports) {
    for (const { id, init } of constants(def.fn))
      if (id.type === "Identifier") locals.set(id.name, init);
  }
  return { imports: def.imports, args, locals };
}

export const projectQueryKey = {
  create(context) {
    const definition = queryDefinitions(context);

    // Resolve a reference back to its declaring binding and property path.
    // This makes a destructured ID equivalent to request.projectId while
    // distinguishing two variables with the same name in nested scopes.
    function path(expr, scope, fields = [], depth = 0) {
      const node = unwrap(expr);
      if (!node || depth > 10) return;
      const follow = (value, keys = fields) =>
        path(value, scope, keys, depth + 1);
      if (node.type === "MemberExpression") {
        const name = propertyName(node);
        if (name) return follow(node.object, [name, ...fields]);
      }
      if (node.type === "ObjectExpression" && fields.length) {
        // Reading fields.projectId must respect the same spread order as
        // passing the entire object. Never alias an overwritten ID.
        if (fields.length === 1 && fields[0] === "projectId")
          return projectIn(node, scope, depth + 1)?.project;
        return follow(prop(node, fields[0]), fields.slice(1));
      }
      if (node.type !== "Identifier") return;
      if (scope?.args.has(node.name))
        return path(scope.args.get(node.name), undefined, fields, depth + 1);
      if (scope?.locals.has(node.name))
        return follow(scope.locals.get(node.name));
      if (scope?.imports) return;
      const variable = variableOf(context, node);
      const id = variable?.identifiers[0];
      if (!id) return;
      const binding = id.parent?.type === "AssignmentPattern" ? id.parent : id;
      const sourceName =
        binding.parent?.parent?.type === "ObjectPattern"
          ? propertyName(binding.parent)
          : id.name;
      const ownPath = [id.range[0], sourceName, ...fields].join(".");
      const decl = variable.defs[0]?.node;
      if (isFunction(decl) && decl.params[0] === id) {
        const list = mappedInput(decl);
        if (list) return follow(list, ["*", ...fields]) ?? ownPath;
      }
      if (decl?.type === "VariableDeclarator" && decl.parent.kind === "const") {
        if (decl.id.type === "ObjectPattern") {
          const field = decl.id.properties.find((p) => p.value === id);
          if (field && propertyName(field))
            return (
              follow(decl.init, [propertyName(field), ...fields]) ?? ownPath
            );
        } else if (decl.id.type === "Identifier") {
          const init = unwrap(decl.init);
          if (
            init?.type === "Identifier" ||
            init?.type === "MemberExpression" ||
            (init?.type === "ObjectExpression" && fields.length)
          )
            return follow(init) ?? ownPath;
        }
      }
      return ownPath;
    }

    function resolveInput(value, scope) {
      if (scope?.imports) return unwrap(scope.locals.get(value?.name) ?? value);
      return localValue(context, value);
    }

    // An opaque spread can supply the ID even when its type omits projectId.
    // A key object may store that same ID under a different field name.
    function projectIn(data, scope, depth = 0, key = "projectId") {
      const input = unwrap(data);
      const node = resolveInput(input, scope);
      if (!node || depth > 10) return {};
      const follow = (value) => projectIn(value, scope, depth + 1, key);
      if (node.type === "ObjectExpression") {
        // An explicit ID wins over everything to its left.
        let later;
        let fixedBySpread = false;
        for (let i = node.properties.length - 1; i >= 0; i--) {
          const field = node.properties[i];
          const name = propertyName(field);
          if (name === key)
            return later
              ? { overridden: true }
              : { project: path(field.value, scope, [], depth + 1) };
          const spread = field.type === "SpreadElement";
          const dynamicKey = field.computed && name == null;
          if (fixedBySpread || (!spread && !dynamicKey)) continue;
          const source = spread ? follow(field.argument) : {};
          if (!source) continue;
          if (later) return { overridden: true };
          later = source;
          // A known field spread last also wins over earlier computed keys.
          fixedBySpread =
            spread && !!prop(resolveInput(field.argument, scope), key);
        }
        return later;
      }
      if (node.type === "Literal" || node.type === "ArrayExpression") return;
      if (node.type === "LogicalExpression" && node.operator === "&&")
        return follow(node.right);
      if (node.type === "ConditionalExpression") {
        const yes = follow(node.consequent);
        const no = follow(node.alternate);
        if (yes?.overridden || no?.overridden) return { overridden: true };
        // Keep the payload binding when the branches use different IDs.
        if (!yes || !no || (yes.project && yes.project === no.project))
          return yes ?? no;
      }
      if (node.type === "Identifier" && scope?.args.has(node.name))
        return projectIn(scope.args.get(node.name), undefined, depth + 1, key);
      if (node.type === "Identifier" && scope?.locals.has(node.name))
        return follow(scope.locals.get(node.name));
      if (!scope?.imports) {
        const binding = variableOf(context, node);
        if (node.name === "undefined" && !binding?.defs.length) return;
        // Destructuring { projectId, ...filters } removes the ID from filters.
        const rest = binding?.identifiers[0]?.parent;
        if (
          rest?.type === "RestElement" &&
          rest.parent.type === "ObjectPattern" &&
          rest.parent.properties.some((p) => propertyName(p) === key) &&
          !binding.references.some((ref) => ref.isWrite() && !ref.init)
        )
          return;
        if (!scope && node.type === "CallExpression") {
          const payload = factory(node);
          if (payload)
            return projectIn(payload.value, payload.scope, depth + 1, key);
        }
      }
      return { project: path(input, scope, [key], depth + 1) };
    }

    function* requests(call, direct) {
      // A provider picked at runtime has no static definition. A query
      // returning provider.read(projectId) still depends on that argument.
      const arg = unwrap(call.arguments[0]);
      if (direct && arg && call.callee.type === "MemberExpression") {
        const project = path(arg);
        if (
          project &&
          (arg.name === "projectId" ||
            propertyName(arg) === "projectId" ||
            project.endsWith(".projectId"))
        ) {
          yield { project, name: propertyName(call.callee) ?? "the query" };
          return;
        }
      }
      const def = definition(call.callee);
      if (def?.middleware) {
        yield serverRead(def, call);
        return;
      }
      if (!isFunction(def?.fn)) return;
      const scope = bind(def, call.arguments);
      // Streaming wrappers await a server response before deciding which
      // result to return. Check those reads too, without entering callbacks.
      const calls = new Set([returned(def.fn)]);
      for (const { init } of constants(def.fn)) calls.add(unwrap(init));
      for (const inner of calls) {
        if (inner?.type !== "CallExpression") continue;
        const server = definition(inner.callee, scope);
        if (server?.middleware) yield serverRead(server, inner, scope);
      }
    }

    function serverRead(def, call, scope) {
      const resolve = (value) => resolveInput(value, scope);
      const input = resolve(call.arguments[0]);
      const data = prop(input, "data", resolve);
      // ensureUserMiddleware also scopes authenticated reads that explicitly
      // pass data.projectId, including the project access check itself.
      if (
        def.middleware !== "requireProjectContext" &&
        def.middleware !== "requireProjectRead" &&
        !def.projectInput &&
        !prop(resolve(data), "projectId", resolve)
      )
        return;
      return { ...projectIn(data, scope), name: def.name };
    }

    function factory(call) {
      if (importedName(context, call.callee, "react") === "useMemo") {
        return { value: returned(localValue(context, call.arguments[0])) };
      }
      const def = definition(call.callee);
      if (!isFunction(def?.fn)) return;
      const value = returned(def.fn);
      if (value) return { value, scope: bind(def, call.arguments) };
    }

    // A dynamic value such as a date cannot stand in for an unknown project.
    // If branches select different projects, key by the selected input.
    function covers(expr, project, scope, depth = 0) {
      const node = unwrap(expr);
      if (!node || !project || depth > 10) return false;
      const part = (x) => covers(x, project, scope, depth + 1);
      const identifiesProject = (value) => {
        const ref = path(value, scope);
        return ref && (ref === project || project.startsWith(ref + "."));
      };
      if (identifiesProject(node)) return true;
      switch (node.type) {
        case "Identifier": {
          if (scope?.args.has(node.name))
            return covers(
              scope.args.get(node.name),
              project,
              undefined,
              depth + 1,
            );
          if (scope?.locals.has(node.name))
            return part(scope.locals.get(node.name));
          if (scope?.imports) return false;
          const init = localValue(context, node);
          return init !== node && part(init);
        }
        case "ArrayExpression":
          return node.elements.some(part);
        case "SpreadElement":
          return part(node.argument);
        case "ObjectExpression":
          // Follow the field carrying the ID, even if the key renames it.
          return node.properties.some((field, i, fields) => {
            if (!part(field.value ?? field.argument)) return false;
            const name =
              field.type === "SpreadElement"
                ? "projectId"
                : propertyName(field);
            return !fields.slice(i + 1).some((next) => {
              if (next.type === "SpreadElement")
                return projectIn(next.argument, scope, 0, name);
              const other = propertyName(next);
              return other == null || other === name;
            });
          });
        case "ConditionalExpression":
          // The idle branch of "request ? key(request) : idle" has no
          // project to read. Any other switch must scope both keys.
          return (
            part(node.consequent) &&
            (identifiesProject(node.test) || part(node.alternate))
          );
        case "CallExpression": {
          // Passing the ID to a helper doesn't guarantee its result keeps it.
          const key = !scope && factory(node);
          return !!key && covers(key.value, project, key.scope, depth + 1);
        }
        case "LogicalExpression":
          return node.operator === "&&"
            ? identifiesProject(node.left) && part(node.right)
            : part(node.left);
        case "BinaryExpression":
          return node.operator === "+" && (part(node.left) || part(node.right));
        case "TemplateLiteral":
          return node.expressions.some(part);
        default:
          return false;
      }
    }

    // Visit only the query callback, including a separately declared one.
    // Inline array projections participate in the result, unlike event handlers.
    function inspect(node, key, result) {
      if (!node || (isFunction(node) && !mappedInput(node))) return;
      if (node.type === "CallExpression") {
        const reads = requests(
          node,
          node === result || node.parent?.type === "ReturnStatement",
        );
        for (const read of reads) {
          if (read?.overridden)
            context.report({
              node,
              message: `Set projectId after any spreads or computed fields in the request to ${read.name}. Otherwise the request can use a different project than the cache key.`,
            });
          else if (read && !covers(key, read.project))
            context.report({
              node: key,
              message: `Include the project ID passed to ${read.name} in this query key. If a helper hides it, add it separately so projects cannot share cached results.`,
            });
        }
      }
      for (const field of context.sourceCode.visitorKeys[node.type] ?? []) {
        const value = node[field];
        if (Array.isArray(value)) {
          for (const child of value) inspect(child, key, result);
        } else inspect(value, key, result);
      }
    }

    return {
      Property(node) {
        if (
          propertyName(node) !== "queryFn" ||
          node.parent.type !== "ObjectExpression"
        )
          return;
        const key = prop(node.parent, "queryKey", (value) =>
          localValue(context, value),
        );
        const fn = localValue(context, node.value);
        if (key && isFunction(fn)) inspect(fn.body, key, returned(fn));
      },
    };
  },
};
