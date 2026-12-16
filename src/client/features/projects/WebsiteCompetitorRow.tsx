import { CheckIcon, PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { DomainFavicon } from "@/client/features/ai-visibility/DomainFavicon";
import { Btn } from "@/client/components/optic";
import { Input } from "@/client/components/ui/input";

export type WebsiteCompetitor = {
  id: string;
  name: string;
  domain: string;
  notes: string;
};

export function WebsiteCompetitorRow({
  competitor,
  index,
  editing,
  onChange,
  onEdit,
  onRemove,
}: {
  competitor: WebsiteCompetitor;
  index: number;
  editing: boolean;
  onChange: (competitor: WebsiteCompetitor) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <tr>
      <td>
        <span className="flex items-center gap-2">
          <DomainFavicon domain={competitor.domain} />
          {editing ? (
            <Input
              autoFocus
              aria-label={`Competitor ${index + 1} name`}
              placeholder="Competitor name"
              maxLength={120}
              value={competitor.name}
              onChange={(event) =>
                onChange({ ...competitor, name: event.target.value })
              }
            />
          ) : (
            <span className="font-medium">
              {competitor.name || competitor.domain}
            </span>
          )}
        </span>
      </td>
      <td>
        {editing ? (
          <Input
            aria-label={`Competitor ${index + 1} website`}
            placeholder="example.com"
            maxLength={255}
            value={competitor.domain}
            onChange={(event) =>
              onChange({ ...competitor, domain: event.target.value, notes: "" })
            }
          />
        ) : (
          <span className="o-setup-muted">{competitor.domain}</span>
        )}
      </td>
      <td className="w-20">
        <div className="flex items-center justify-end gap-1">
          <Btn
            variant="quiet"
            size="sm"
            className="o-icon-btn"
            aria-label={
              editing
                ? "Done editing competitor"
                : `Edit ${competitor.name || competitor.domain}`
            }
            disabled={editing && !competitor.domain.trim()}
            onClick={onEdit}
          >
            {editing ? (
              <CheckIcon aria-hidden />
            ) : (
              <PencilSimpleIcon aria-hidden />
            )}
          </Btn>
          <Btn
            variant="quiet"
            size="sm"
            className="o-icon-btn"
            aria-label={`Remove ${competitor.name || competitor.domain || `competitor ${index + 1}`}`}
            onClick={onRemove}
          >
            <TrashIcon aria-hidden />
          </Btn>
        </div>
      </td>
    </tr>
  );
}
