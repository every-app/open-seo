export type RankingObservation = {
  domain: string;
  keyword: string;
  position: number | null;
  url: string | null;
  searchVolume: number | null;
  difficulty: number | null;
  traffic: number | null;
  observedAt: string;
};

export type GapState =
  | "missing"
  | "weak"
  | "shared"
  | "strong"
  | "unique"
  | "no_data";

export function classifyGap(
  ownPosition: number | null,
  rivalPositions: Array<number | null>,
): GapState {
  const bestRival = rivalPositions
    .filter((value): value is number => value !== null)
    .reduce<
      number | null
    >((best, value) => (best === null ? value : Math.min(best, value)), null);
  if (ownPosition === null && bestRival === null) return "no_data";
  if (ownPosition === null) return "missing";
  if (bestRival === null) return "unique";
  if (ownPosition - bestRival >= 5) return "weak";
  if (bestRival - ownPosition >= 5) return "strong";
  return "shared";
}

export function buildGapMatrix(input: {
  ownDomain: string;
  rivalDomains: string[];
  keywords: Array<{
    clusterId: string;
    clusterName: string;
    targetUrl: string | null;
    keyword: string;
  }>;
  observations: RankingObservation[];
}) {
  const byKey = new Map(
    input.observations.map((row) => [
      `${row.domain}\u0000${row.keyword.toLocaleLowerCase("pt-BR")}`,
      row,
    ]),
  );
  return input.keywords.map((item) => {
    const keywordKey = item.keyword.toLocaleLowerCase("pt-BR");
    const own = byKey.get(`${input.ownDomain}\u0000${keywordKey}`) ?? null;
    const rivals = input.rivalDomains.map((domain) => ({
      domain,
      observation: byKey.get(`${domain}\u0000${keywordKey}`) ?? null,
    }));
    const state = classifyGap(
      own?.position ?? null,
      rivals.map((rival) => rival.observation?.position ?? null),
    );
    const nextStep =
      state === "no_data"
        ? "Ampliar amostra"
        : state === "missing" || state === "weak"
          ? item.targetUrl
            ? "Revisar URL-alvo e SERP"
            : "Definir URL-alvo"
          : state === "unique"
            ? "Proteger posição"
            : "Monitorar";
    return {
      ...item,
      own,
      rivals,
      state,
      nextStep,
      searchVolume:
        own?.searchVolume ??
        rivals.find(
          (rival) => typeof rival.observation?.searchVolume === "number",
        )?.observation?.searchVolume ??
        null,
    };
  });
}
