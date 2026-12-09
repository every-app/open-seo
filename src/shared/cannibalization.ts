export function normalizeCannibalizationQuery(query: string) {
  return query.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}
