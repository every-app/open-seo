import {
  modulePath,
  importedName,
  propertyName,
  localValue,
  isFunction,
} from "./ast.mjs";
import {
  billingImports,
  clientImports,
  databaseImports,
  staffImports,
} from "./imports.mjs";
import { projectQueryKey } from "./project-query-key.mjs";

function banMethod(name, message) {
  return {
    create(context) {
      return {
        CallExpression(node) {
          const { callee } = node;
          if (
            callee.type === "MemberExpression" &&
            propertyName(callee) === name
          ) {
            context.report({ node: callee.property, message });
          }
        },
      };
    },
  };
}

// Scope analysis is only needed in files that import the guarded API.
function importsFrom(context, source) {
  return context.sourceCode.ast.body.some(
    (node) =>
      node.type === "ImportDeclaration" &&
      modulePath(context, node.source.value) === source,
  );
}

const batchTransaction = {
  create(context) {
    const usesBatch = importsFrom(context, "@/db/runBatch");
    const { sourceCode } = context;
    return {
      CallExpression(node) {
        if (!usesBatch) return;
        const { callee, arguments: args } = node;
        const name = importedName(context, callee, "@/db/runBatch");
        if (name !== "runBatch" && name !== "executeInBatches") return;
        const callback = localValue(context, args[name === "runBatch" ? 0 : 1]);
        if (!isFunction(callback)) return;
        for (const { identifier } of sourceCode.getScope(callback).through) {
          const member = identifier.parent;
          const target =
            member.type === "MemberExpression" && member.object === identifier
              ? member
              : identifier;
          if (
            importedName(context, identifier, "@/db") === "db" ||
            importedName(context, target, "@/db") === "db"
          ) {
            context.report({
              node: identifier,
              message:
                "Use the transaction passed to the callback. Queries built from the outer db run outside the Postgres transaction.",
            });
          }
        }
      },
    };
  },
};

// Check uses of the actual engine parameter, including nested callbacks.
// An unused call to yieldingStep must not excuse passing the raw step on.
const yieldingStep = {
  create(context) {
    return {
      MethodDefinition(method) {
        if (propertyName(method) !== "run") return;
        const base = method.parent.parent.superClass;
        if (
          importedName(context, base, "cloudflare:workers") !==
          "WorkflowEntrypoint"
        )
          return;
        const step = method.value.params[1];
        if (!step) return;
        if (step.type !== "Identifier") {
          context.report({
            node: step,
            message:
              "Pass the intact engine step to yieldingStep before destructuring it.",
          });
          return;
        }
        const variable = context.sourceCode
          .getDeclaredVariables(method.value)
          .find((v) => v.identifiers.includes(step));
        for (const { identifier } of variable?.references ?? []) {
          const call = identifier.parent;
          if (
            call.type === "CallExpression" &&
            call.arguments[0] === identifier &&
            importedName(
              context,
              call.callee,
              "@/server/workflows/yieldingStep",
            ) === "yieldingStep"
          )
            continue;
          context.report({
            node: identifier,
            message:
              "Wrap the engine step in yieldingStep before using it so long workflows yield to the standalone runtime.",
          });
        }
      },
    };
  },
};

// This checks the declaration. ensureUserMiddleware owns authorization.
const serverContext = {
  create(context) {
    const usesStart = importsFrom(context, "@tanstack/react-start");
    return {
      CallExpression(node) {
        if (
          !usesStart ||
          importedName(context, node.callee, "@tanstack/react-start") !==
            "createServerFn"
        )
          return;
        const guards = new Set();
        let validator = false;
        let next = node.parent;
        while (
          next.type === "MemberExpression" &&
          next.parent.type === "CallExpression"
        ) {
          const method = propertyName(next);
          const [arg] = next.parent.arguments;
          if (method === "middleware")
            guards.add(
              importedName(context, arg, "@/serverFunctions/middleware"),
            );
          if (method === "validator" && arg) validator = true;
          if (method === "handler") break;
          next = next.parent.parent;
        }
        const project =
          guards.has("requireProjectContext") ||
          guards.has("requireProjectRead");
        if (
          !project &&
          !guards.has("requireAuthenticatedContext") &&
          !guards.has("requireAuthenticatedRead")
        ) {
          context.report({
            node,
            message:
              "Declare authenticated or project context. Document the credential at any public exception.",
          });
        } else if (project && !validator) {
          context.report({
            node,
            message: "Provide a validator for project-scoped input.",
          });
        }
      },
    };
  },
};

export default {
  meta: { name: "openseo" },
  rules: {
    "database-imports": databaseImports,
    "billing-imports": billingImports,
    "client-imports": clientImports,
    "staff-imports": staffImports,
    "no-direct-batch": banMethod(
      "batch",
      "Use runBatch from @/db/runBatch. Only D1 supports batch().",
    ),
    "batch-transaction": batchTransaction,
    "no-raw-step": banMethod(
      "do",
      "Use pgStep to open a fresh Postgres scope for the step.",
    ),
    "no-raw-registration": banMethod(
      "registerTool",
      "Use the central OpenSEO tool registry so handlers receive instrumentation and output validation.",
    ),
    "project-query-key": projectQueryKey,
    "server-context": serverContext,
    "yielding-step": yieldingStep,
  },
};
