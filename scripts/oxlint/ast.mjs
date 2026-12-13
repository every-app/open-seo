import { dirname, posix, relative, resolve, sep } from "node:path";

export const src = resolve(import.meta.dirname, "../../src");

export function propertyName(node) {
  const key = node.property ?? node.key;
  if (key?.type === "Literal") return key.value;
  if (key?.type === "TemplateLiteral" && !key.expressions.length)
    return key.quasis[0].value.cooked;
  if (!node.computed && key?.type === "Identifier") return key.name;
}

export function modulePath(context, source) {
  const specifier = source.replace(/\.[jt]sx?$/, "");
  if (!specifier.startsWith(".") && !specifier.startsWith("@/"))
    return specifier;
  const path = specifier.startsWith("@/")
    ? posix.normalize(specifier)
    : "@/" +
      relative(src, resolve(dirname(context.filename), specifier))
        .split(sep)
        .join("/");
  return path.replace(/\/index$/, "");
}

export function variableOf(context, id) {
  if (id?.type !== "Identifier") return;
  for (
    let scope = context.sourceCode.getScope(id);
    scope;
    scope = scope.upper
  ) {
    const variable = scope.set.get(id.name);
    if (variable) return variable;
  }
}

export function unwrap(node) {
  while (
    [
      "TSAsExpression",
      "TSNonNullExpression",
      "TSSatisfiesExpression",
      "ParenthesizedExpression",
      "ChainExpression",
      "AwaitExpression",
    ].includes(node?.type)
  )
    node = node.type === "AwaitExpression" ? node.argument : node.expression;
  return node;
}

// Follow const aliases, but never a mutable binding or a property getter.
export function localValue(context, expr) {
  let node = unwrap(expr);
  for (let i = 0; i < 10 && node?.type === "Identifier"; i++) {
    const binding = variableOf(context, node)?.defs[0];
    const decl = binding?.node;
    if (binding?.type === "FunctionName") return decl;
    if (
      decl?.type !== "VariableDeclarator" ||
      decl.parent.kind !== "const" ||
      decl.id.type !== "Identifier"
    )
      break;
    node = unwrap(decl.init);
  }
  return node;
}

// Follow the binding so aliased imports work and shadowed identifiers are left alone.
export function imported(context, target) {
  target = localValue(context, target);
  const id =
    target?.type === "MemberExpression"
      ? localValue(context, target.object)
      : target;
  const specifier = variableOf(context, id)?.defs[0]?.node;
  const declaration = specifier?.parent;
  if (declaration?.type !== "ImportDeclaration") return;
  const module = modulePath(context, declaration.source.value);
  if (specifier.type === "ImportSpecifier" && target === id)
    return { module, name: specifier.imported.name };
  if (specifier.type === "ImportNamespaceSpecifier" && target !== id)
    return { module, name: propertyName(target) };
}

export function importedName(context, target, module) {
  const symbol = imported(context, target);
  if (symbol?.module === module) return symbol.name;
}

export function isFunction(node) {
  return (
    node?.type === "FunctionDeclaration" ||
    node?.type === "FunctionExpression" ||
    node?.type === "ArrowFunctionExpression"
  );
}
