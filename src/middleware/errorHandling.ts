import { createMiddleware } from "@tanstack/react-start";
import { handleServerFunctionError } from "@/server/lib/handleServerFunctionError";

export const errorHandlingMiddleware = createMiddleware({
  type: "function",
}).server(async (c) => {
  const { next } = c;

  try {
    return await next();
  } catch (error) {
    handleServerFunctionError(error);
  }
});
