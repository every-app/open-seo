import { sortBy } from "remeda";
import { z } from "zod";
import type { SerpLiveItem } from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import { isGoogleRedirect } from "@/shared/google-serp-url";

const BARE_HOST_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/|$)/i;

function hostnameOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function domainFromDisplayedLink(
  displayedLink: string | null | undefined,
): string | null {
  const first = displayedLink?.split("›")[0]?.trim();
  if (!first) return null;
  if (/^https?:\/\//i.test(first)) return hostnameOf(first);
  if (BARE_HOST_RE.test(first)) return hostnameOf(`https://${first}`);
  return null;
}

const cloroOrganicResultSchema = z
  .object({
    position: z.number().optional(),
    title: z.string().nullish(),
    link: z.string().nullish(),
    redirectLink: z.string().nullish(),
    displayedLink: z.string().nullish(),
    snippet: z.string().nullish(),
  })
  .passthrough();

const cloroPeopleAlsoAskItemSchema = z
  .object({
    question: z.string(),
    snippet: z.string().nullish(),
    link: z.string().nullish(),
    markdown: z.string().nullish(),
    sources: z
      .array(z.object({ url: z.string().nullish() }).passthrough())
      .nullish(),
  })
  .passthrough();

const cloroAdSchema = z
  .object({
    blockPosition: z.string().nullish(),
    title: z.string().nullish(),
    url: z.string().nullish(),
    domain: z.string().nullish(),
    description: z.string().nullish(),
  })
  .passthrough();

const cloroLocalResultSchema = z
  .object({
    title: z.string().nullish(),
    link: z.string().nullish(),
    redirectLink: z.string().nullish(),
    description: z.string().nullish(),
  })
  .passthrough();

const cloroTitledLinkSchema = z
  .object({
    title: z.string().nullish(),
    link: z.string().nullish(),
  })
  .passthrough();

export const cloroGoogleResultSchema = z
  .object({
    organicResults: z.array(cloroOrganicResultSchema).nullish(),
    peopleAlsoAsk: z.array(cloroPeopleAlsoAskItemSchema).nullish(),
    ads: z.array(cloroAdSchema).nullish(),
    localResults: z.array(cloroLocalResultSchema).nullish(),
    topStories: z.array(cloroTitledLinkSchema).nullish(),
    aioverview: z
      .object({ text: z.string().nullish(), markdown: z.string().nullish() })
      .passthrough()
      .nullish(),
    knowledgeGraph: z
      .object({
        title: z.string().nullish(),
        description: z.string().nullish(),
        website: z.string().nullish(),
      })
      .passthrough()
      .nullish(),
    videos: z
      .object({ items: z.array(cloroTitledLinkSchema).nullish() })
      .passthrough()
      .nullish(),
    shortVideos: z
      .object({ items: z.array(cloroTitledLinkSchema).nullish() })
      .passthrough()
      .nullish(),
    inlineImages: z
      .object({ images: z.array(z.unknown()).nullish() })
      .passthrough()
      .nullish(),
    shoppingCards: z.array(z.unknown()).nullish(),
    productResults: z.array(z.unknown()).nullish(),
  })
  .passthrough()
  .refine(
    (data) =>
      Array.isArray(data.organicResults) ||
      Array.isArray(data.peopleAlsoAsk) ||
      Array.isArray(data.ads) ||
      Array.isArray(data.localResults) ||
      Array.isArray(data.topStories) ||
      data.aioverview != null ||
      data.knowledgeGraph != null ||
      data.videos != null ||
      data.shortVideos != null ||
      data.inlineImages != null ||
      Array.isArray(data.shoppingCards) ||
      Array.isArray(data.productResults),
    "Cloro Google SERP result must contain at least one recognized SERP section",
  );

type CloroGoogleResult = z.infer<typeof cloroGoogleResultSchema>;

function mapOrganicItem(
  organic: z.infer<typeof cloroOrganicResultSchema>,
  index: number,
): SerpLiveItem {
  const rawLink = organic.link?.trim() || "";
  const redirectLink = organic.redirectLink?.trim() || "";
  const url = rawLink || redirectLink || null;
  const isRedirect = Boolean(url && isGoogleRedirect(url));
  const domain =
    rawLink && !isGoogleRedirect(rawLink)
      ? hostnameOf(rawLink)
      : domainFromDisplayedLink(organic.displayedLink);
  // serpSnapshotItemSchema's unwrapGoogleRedirect extracts the domain from
  // breadcrumb on cache reads and requires a scheme prefix; add https:// when
  // Cloro's displayedLink is a bare host so cached redirect items keep their domain.
  const rawDisplayed = organic.displayedLink?.trim() || null;
  const breadcrumb =
    isRedirect && rawDisplayed && domain && !/^https?:\/\//i.test(rawDisplayed)
      ? `https://${rawDisplayed}`
      : rawDisplayed;
  const position = organic.position ?? index + 1;
  return {
    type: "organic",
    rank_group: position,
    rank_absolute: position,
    title: organic.title ?? null,
    url,
    domain,
    description: organic.snippet ?? null,
    breadcrumb,
  };
}

function mapPeopleAlsoAsk(
  questions: z.infer<typeof cloroPeopleAlsoAskItemSchema>[],
): SerpLiveItem {
  return {
    type: "people_also_ask",
    items: questions.map((q) => {
      const answerUrl = q.link?.trim() || q.sources?.[0]?.url?.trim() || null;
      const answerDescription = q.snippet ?? q.markdown ?? null;
      return {
        title: q.question,
        expanded_element:
          answerUrl || answerDescription
            ? [
                {
                  url: answerUrl,
                  domain:
                    answerUrl && !isGoogleRedirect(answerUrl)
                      ? hostnameOf(answerUrl)
                      : null,
                  description: answerDescription,
                },
              ]
            : [],
      };
    }),
  };
}

function mapAdItem(ad: z.infer<typeof cloroAdSchema>): SerpLiveItem {
  const url = ad.url?.trim() || null;
  return {
    type: "paid",
    title: ad.title ?? null,
    url,
    domain: ad.domain?.toLowerCase().replace(/^www\./, "") ?? hostnameOf(url),
    description: ad.description ?? null,
  };
}

function mapLeadingFeatures(result: CloroGoogleResult): SerpLiveItem[] {
  const leading: SerpLiveItem[] = [];
  if (result.aioverview) {
    leading.push({
      type: "ai_overview",
      description: result.aioverview.text ?? result.aioverview.markdown ?? null,
    });
  }
  for (const ad of result.ads ?? []) {
    if (ad.blockPosition !== "bottom") leading.push(mapAdItem(ad));
  }
  if (result.knowledgeGraph) {
    const url = result.knowledgeGraph.website?.trim() || null;
    leading.push({
      type: "knowledge_panel",
      title: result.knowledgeGraph.title ?? null,
      url,
      domain: hostnameOf(url),
      description: result.knowledgeGraph.description ?? null,
    });
  }
  for (const place of result.localResults ?? []) {
    const url = place.link?.trim() || place.redirectLink?.trim() || null;
    leading.push({
      type: "local_pack",
      title: place.title ?? null,
      url,
      domain: url && !isGoogleRedirect(url) ? hostnameOf(url) : null,
      description: place.description ?? null,
    });
  }
  for (const story of result.topStories ?? []) {
    const url = story.link?.trim() || null;
    leading.push({
      type: "top_stories",
      title: story.title ?? null,
      url,
      domain: url && !isGoogleRedirect(url) ? hostnameOf(url) : null,
    });
  }
  return leading;
}

function mapTrailingFeatures(result: CloroGoogleResult): SerpLiveItem[] {
  const trailing: SerpLiveItem[] = [];
  if (result.peopleAlsoAsk && result.peopleAlsoAsk.length > 0) {
    trailing.push(mapPeopleAlsoAsk(result.peopleAlsoAsk));
  }
  for (const video of [
    ...(result.videos?.items ?? []),
    ...(result.shortVideos?.items ?? []),
  ]) {
    const url = video.link?.trim() || null;
    trailing.push({
      type: "video",
      title: video.title ?? null,
      url,
      domain: url && !isGoogleRedirect(url) ? hostnameOf(url) : null,
    });
  }
  if (result.inlineImages?.images && result.inlineImages.images.length > 0) {
    trailing.push({ type: "images" });
  }
  if (
    (result.shoppingCards && result.shoppingCards.length > 0) ||
    (result.productResults && result.productResults.length > 0)
  ) {
    trailing.push({ type: "shopping" });
  }
  for (const ad of result.ads ?? []) {
    if (ad.blockPosition === "bottom") trailing.push(mapAdItem(ad));
  }
  return trailing;
}

/**
 * Maps a Cloro Google Search result into OpenSEO's flat SerpLiveItem list.
 * Organic results preserve Google's 1..N `position` order and bottom ads
 * follow organic results; Cloro returns other SERP features as separate
 * top-level blocks without cross-block page coordinates, so non-organic
 * feature placement is grouped rather than interleaved.
 */
export function mapCloroGoogleResultToSerpItems(raw: unknown): SerpLiveItem[] {
  const parsed = cloroGoogleResultSchema.safeParse(raw);
  if (!parsed.success) {
    console.error("cloro.google.invalid-payload");
    throw new AppError(
      "INTERNAL_ERROR",
      "Cloro returned an invalid Google SERP response shape",
    );
  }
  const organic = (parsed.data.organicResults ?? []).map(mapOrganicItem);
  return [
    ...mapLeadingFeatures(parsed.data),
    ...sortBy(organic, (item) => item.rank_group ?? Infinity),
    ...mapTrailingFeatures(parsed.data),
  ];
}
