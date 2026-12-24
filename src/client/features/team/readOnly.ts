import { createContext, useContext } from "react";

// The app layout resolves the live workspace role once for every surface.
// While the workspace is loading, hide controls but defer redirects.
export const ReadOnlyContext = createContext<boolean | undefined>(false);

export function useReadOnly() {
  return useContext(ReadOnlyContext) ?? true;
}
