import { useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "@phosphor-icons/react";
import { Btn, Panel } from "@/client/components/optic";
import {
  WebsiteCompetitorRow,
  type WebsiteCompetitor,
} from "./WebsiteCompetitorRow";
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@/client/components/ui/field";
import { Input } from "@/client/components/ui/input";
import { Note } from "@/client/features/settings/optic/layout";
import type {
  SaveProjectWebsiteSetup,
  WebsiteResearch,
} from "@/types/schemas/projectWebsite";

export function WebsiteSetupReview({
  projectId,
  research,
  saving,
  error,
  onSave,
}: {
  projectId: string;
  research: WebsiteResearch;
  saving: boolean;
  error: boolean;
  onSave: (accepted: Omit<SaveProjectWebsiteSetup, "projectId">) => void;
}) {
  const [brandName, setBrandName] = useState(research.name);
  const [competitors, setCompetitors] = useState<WebsiteCompetitor[]>(
    research.competitors.map(({ name, domain, notes }) => ({
      id: uuidv4(),
      name,
      domain,
      notes,
    })),
  );
  const [editing, setEditing] = useState<string | null>(null);
  // Blank rows are dropped and a row with only a website saves under its
  // domain, but a name alone gives answers nothing to match.
  const filled = competitors.filter(
    (row) => row.name.trim() || row.domain.trim(),
  );
  const missingWebsite = filled.find((row) => !row.domain.trim());
  return (
    <Panel as="div" className="o-setup o-setup-wide">
      <form
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            name: brandName.trim(),
            domain: research.domain,
            overview: research.overview,
            suggestedTopics: research.suggestedTopics,
            suggestedKeywords: research.suggestedKeywords,
            competitors: filled.map(({ name, domain, notes }) => ({
              name: name.trim() || undefined,
              domain,
              notes,
            })),
          });
        }}
      >
        <div>
          <h1 className="o-setup-title">
            {research.preserveCompetitors
              ? "Complete project setup"
              : "Edit your brand and competitors"}
          </h1>
          <p className="o-setup-lede">
            You can edit your{" "}
            <Link to="/p/$projectId/settings/context" params={{ projectId }}>
              project context
            </Link>{" "}
            at any time.
          </p>
        </div>
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          <Field>
            <FieldLabel htmlFor="setup-brand-name">Brand name</FieldLabel>
            <Input
              id="setup-brand-name"
              value={brandName}
              onChange={(event) => setBrandName(event.target.value)}
              maxLength={120}
              required
            />
            <FieldDescription>
              We look for this name in AI answers.
            </FieldDescription>
          </Field>
          {research.preserveCompetitors ? (
            <p className="o-setup-lede">
              We’ll use the competitors already saved in your project context.
            </p>
          ) : (
            <div className="o-setup-table">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Website</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {competitors.map((competitor, index) => (
                    <WebsiteCompetitorRow
                      key={competitor.id}
                      competitor={competitor}
                      index={index}
                      editing={editing === competitor.id}
                      onChange={(changed) =>
                        setCompetitors(
                          competitors.map((row) =>
                            row.id === changed.id ? changed : row,
                          ),
                        )
                      }
                      onEdit={() =>
                        setEditing(
                          editing === competitor.id ? null : competitor.id,
                        )
                      }
                      onRemove={() =>
                        setCompetitors(
                          competitors.filter((row) => row.id !== competitor.id),
                        )
                      }
                    />
                  ))}
                  <tr>
                    <td colSpan={3} className="text-right">
                      <Btn
                        variant="quiet"
                        size="sm"
                        icon={<PlusIcon aria-hidden />}
                        disabled={competitors.length >= 100}
                        onClick={() => {
                          const id = uuidv4();
                          setCompetitors([
                            ...competitors,
                            { id, name: "", domain: "", notes: "" },
                          ]);
                          setEditing(id);
                        }}
                      >
                        Add competitor
                      </Btn>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {error && (
            <Note tone="bad">
              We couldn’t save your project. Check the competitor names and
              websites, then try again.
            </Note>
          )}
          <div className="flex items-center justify-end gap-3">
            {missingWebsite && (
              <span className="o-setup-note">
                Add a website for {missingWebsite.name.trim()}, or remove it.
              </span>
            )}
            <Btn
              type="submit"
              variant="primary"
              pending={saving}
              disabled={!brandName.trim() || Boolean(missingWebsite)}
            >
              Continue
            </Btn>
          </div>
        </fieldset>
      </form>
    </Panel>
  );
}
