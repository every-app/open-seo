import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Checkbox } from "@/client/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/client/components/ui/field";
import { Input } from "@/client/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/client/components/ui/radio-group";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";

const ROLE_CHOICES = [
  {
    value: "admin",
    title: "Admin",
    description:
      "Can access every project, invite teammates, and add projects.",
  },
  {
    value: "member",
    title: "Member",
    description: "Can access only selected projects.",
  },
] as const;

// Past this many projects, the list gets a search box.
const SEARCH_THRESHOLD = 8;

export const projectAccessSchema = z.array(z.string()).min(1).nullable();

/** An Admin (null: every project) or a Member with the picked projects. */
export function ProjectAccessPicker({
  value,
  onChange,
}: {
  value: string[] | null;
  onChange: (projectIds: string[] | null) => void;
}) {
  const projectsQuery = useQuery(projectsQueryOptions());
  const [search, setSearch] = useState("");
  const allProjects = projectsQuery.data ?? [];
  const query = search.trim().toLowerCase();
  const searchable = allProjects.length > SEARCH_THRESHOLD;
  const shownProjects = allProjects.filter((project) =>
    [project.name, project.domain ?? ""].some((text) =>
      text.toLowerCase().includes(query),
    ),
  );
  const shownPicked = shownProjects.filter((project) =>
    value?.includes(project.id),
  ).length;

  // min-w-0 here and on the dialogs' forms: a fieldset and a grid item never
  // shrink below their content, so a long project name would widen the dialog.
  return (
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">Role</FieldLegend>
      <RadioGroup
        value={value === null ? "admin" : "member"}
        onValueChange={(choice) => onChange(choice === "admin" ? null : [])}
      >
        {ROLE_CHOICES.map((choice) => (
          <FieldLabel key={choice.value} className="border-border">
            <Field orientation="horizontal">
              <RadioGroupItem value={choice.value} />
              <FieldContent>
                <FieldTitle>{choice.title}</FieldTitle>
                <FieldDescription>{choice.description}</FieldDescription>
              </FieldContent>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      {value === null ? null : (
        <div className="space-y-2">
          {searchable ? (
            <Input
              type="search"
              aria-label="Search projects"
              placeholder="Find project…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          ) : null}
          <div className="max-h-48 space-y-2.5 overflow-y-auto rounded-lg border border-border p-3">
            {shownProjects.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No matching projects
              </p>
            ) : (
              <Field
                orientation="horizontal"
                className="border-b border-border pb-2.5"
              >
                <Checkbox
                  id="project-access-all"
                  checked={shownPicked === shownProjects.length}
                  indeterminate={
                    shownPicked > 0 && shownPicked < shownProjects.length
                  }
                  onCheckedChange={(checked) => {
                    const shownIds = shownProjects.map((project) => project.id);
                    const others = value.filter((id) => !shownIds.includes(id));
                    onChange(checked ? [...others, ...shownIds] : others);
                  }}
                />
                <FieldLabel htmlFor="project-access-all">Select all</FieldLabel>
              </Field>
            )}
            {shownProjects.map((project) => (
              <Field key={project.id} orientation="horizontal">
                <Checkbox
                  id={`project-access-${project.id}`}
                  checked={value.includes(project.id)}
                  onCheckedChange={(checked) =>
                    onChange(
                      checked
                        ? [...value, project.id]
                        : value.filter((id) => id !== project.id),
                    )
                  }
                />
                <FieldLabel
                  htmlFor={`project-access-${project.id}`}
                  className="min-w-0 font-normal"
                >
                  <span className="truncate">{project.name}</span>
                  {project.domain ? (
                    <span className="truncate text-muted-foreground">
                      {project.domain}
                    </span>
                  ) : null}
                </FieldLabel>
              </Field>
            ))}
          </div>
          {searchable ? (
            <p className="text-sm text-muted-foreground">
              {value.length} selected
            </p>
          ) : null}
        </div>
      )}
    </FieldSet>
  );
}
