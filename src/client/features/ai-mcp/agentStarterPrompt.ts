export function getAgentStarterPrompt(domain: string | null) {
  const question = `What’s the most impactful SEO change I can make to ${domain ?? "my site"}?`;
  const prompt = `${question}\n\nUse my OpenSEO data and, if available, the SEO Coach skill.`;
  return { question, prompt };
}
