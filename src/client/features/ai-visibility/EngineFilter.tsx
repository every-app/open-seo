import { Menu } from "@base-ui/react/menu";
import { CaretDownIcon } from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import type { AiEngine } from "@/shared/ai-visibility";
import { EngineMark, EngineName } from "./marks";

/** Picks which AI models a view counts. */
export function EngineFilter({
  engines,
  value,
  onChange,
  label,
}: {
  engines: AiEngine[];
  value: AiEngine[];
  onChange: (value: AiEngine[]) => void;
  label: string;
}) {
  const all = value.length === engines.length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        render={
          <button
            type="button"
            className="o-btn o-btn-secondary av-engine-filter"
          />
        }
      >
        {all ? (
          <>
            <span className="av-engine-stack" aria-hidden>
              {engines.map((engine) => (
                <EngineMark key={engine} engine={engine} />
              ))}
            </span>
            All AI models
          </>
        ) : value.length === 1 && value[0] ? (
          <EngineName engine={value[0]} />
        ) : value.length ? (
          `${value.length} AI models`
        ) : (
          "No AI models"
        )}
        <CaretDownIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-60 p-1.5">
        {engines.map((engine) => {
          const checked = value.includes(engine);
          return (
            <Menu.CheckboxItem
              key={engine}
              checked={checked}
              closeOnClick={false}
              onCheckedChange={(next) =>
                onChange(
                  next
                    ? engines.filter(
                        (item) => item === engine || value.includes(item),
                      )
                    : value.filter((selected) => selected !== engine),
                )
              }
              className="av-check-item"
            >
              <span
                className="av-box"
                data-on={checked ? "" : undefined}
                aria-hidden
              />
              <EngineName engine={engine} />
            </Menu.CheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
