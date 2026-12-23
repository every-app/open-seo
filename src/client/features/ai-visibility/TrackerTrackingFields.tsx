import { InfoIcon, WarningIcon } from "@phosphor-icons/react";
import { EngineLabel } from "./EngineLabel";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";
import { ProjectMarketFields } from "@/client/features/projects/ProjectMarketFields";
import {
  AI_UNSUPPORTED_LOCATIONS,
  aiCountryLabel,
  type AiCapability,
  type AiEngine,
  type AiTrackerState,
} from "@/shared/ai-visibility";

export type TrackerDraft = {
  locationCode: number;
  languageCode: string;
  engines: AiEngine[];
  excludeFromMetrics: boolean;
  topic: { name: string; prompts: string[] };
};

export const MAX_PROMPTS_PER_ADDITION = 5;

export function TrackerTrackingFields({
  state,
  value,
  onChange,
}: {
  state: AiTrackerState;
  value: TrackerDraft;
  onChange: (value: TrackerDraft) => void;
}) {
  const country = aiCountryLabel(value.locationCode);
  const engineGroup = (
    title: string,
    help: string,
    capabilities: AiCapability[],
  ) => (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <h3 className="font-semibold">{title}</h3>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={`About ${title.toLowerCase()}`}
                className="text-(--o-ink-2)"
              />
            }
          >
            <InfoIcon className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent>{help}</TooltipContent>
        </Tooltip>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {capabilities.map((capability) => {
          const unavailable = AI_UNSUPPORTED_LOCATIONS[
            capability.engine
          ].includes(value.locationCode);
          return (
            <Tooltip key={capability.engine} disabled={!unavailable}>
              <TooltipTrigger render={<label className="av-engine-opt" />}>
                <span className="o-cbx">
                  <input
                    type="checkbox"
                    checked={value.engines.includes(capability.engine)}
                    disabled={unavailable}
                    onChange={(event) =>
                      onChange({
                        ...value,
                        engines: event.target.checked
                          ? [...value.engines, capability.engine]
                          : value.engines.filter(
                              (engine) => engine !== capability.engine,
                            ),
                      })
                    }
                  />
                  <span />
                </span>
                <span className="font-medium">
                  <EngineLabel
                    engine={capability.engine}
                    label={capability.label}
                  />
                </span>
                {unavailable && (
                  <WarningIcon className="ml-auto size-4 text-(--o-ink-3)" />
                )}
              </TooltipTrigger>
              <TooltipContent>
                {capability.label} can't collect answers in {country}.
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
  return (
    <section className="space-y-5">
      {engineGroup(
        "Scraped responses",
        "Answers as users see them in each AI app.",
        state.capabilities.filter((capability) => !capability.modelApi),
      )}
      {engineGroup(
        "API responses",
        "Answers from each model's API, with web search.",
        state.capabilities.filter((capability) => capability.modelApi),
      )}
      <ProjectMarketFields
        value={value}
        onChange={(market) =>
          onChange({
            ...value,
            ...market,
            // Drop engines that cannot collect in the new country.
            engines: value.engines.filter(
              (engine) =>
                !AI_UNSUPPORTED_LOCATIONS[engine].includes(market.locationCode),
            ),
          })
        }
      />
    </section>
  );
}
