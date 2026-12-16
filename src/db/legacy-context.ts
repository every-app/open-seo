// Imports can restore old authored entries after the destination has migrated.
export function contextAuthorColumn(table: string) {
  switch (table) {
    case "project_context_sections":
    case "project_competitors":
    case "project_key_pages":
      return "updated_by";
    case "project_research_log":
      return "created_by";
  }
}
