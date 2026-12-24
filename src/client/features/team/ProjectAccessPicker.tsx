import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { MemberScope, type ProjectAccess } from "@/types/schemas/team";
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

const SCOPES = [
  { value: MemberScope.Full, title: "Full access" },
  { value: MemberScope.ReadOnly, title: "Read only" },
];

function AccessChoices<T extends string>({
  label,
  choices,
  value,
  onChange,
}: {
  label: string;
  choices: readonly { value: T; title: string; description?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="o-ws-access">
      <legend>{label}</legend>
      <div className="o-ws-choices">
        {choices.map((choice) => (
          <label key={choice.value} className="o-ws-choice">
            <input
              type="radio"
              className="o-sr"
              name={label}
              value={choice.value}
              checked={value === choice.value}
              onChange={() => onChange(choice.value)}
            />
            <span className="o-ws-choice-mark" aria-hidden>
              {value === choice.value && <CheckIcon />}
            </span>
            <span>
              <b>{choice.title}</b>
              {choice.description && <small>{choice.description}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A checkbox drawn as the Optic box, with its label beside it. */
function PickBox({
  checked,
  indeterminate = false,
  onChange,
  children,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="o-ws-pick">
      <span className="o-cbx">
        <input
          ref={ref}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <span />
      </span>
      {children}
    </label>
  );
}

/** An Admin (null: every project) or a Member with the picked projects. */
export function ProjectAccessPicker({
  value: { projectIds, scope },
  onChange,
}: {
  value: ProjectAccess;
  onChange: (access: ProjectAccess) => void;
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
    projectIds?.includes(project.id),
  ).length;
  const role = projectIds === null ? "admin" : "member";

  return (
    <div className="o-ws-access">
      <AccessChoices
        label="Role"
        choices={ROLE_CHOICES}
        value={role}
        onChange={(next) =>
          onChange({
            projectIds: next === "admin" ? null : [],
            scope: MemberScope.Full,
          })
        }
      />
      {projectIds === null ? null : (
        <div className="o-ws-picks">
          <AccessChoices
            label="Scope"
            choices={SCOPES}
            value={scope}
            onChange={(next) => onChange({ projectIds, scope: next })}
          />
          {searchable ? (
            <label className="o-field">
              <MagnifyingGlassIcon aria-hidden />
              <input
                type="search"
                aria-label="Search projects"
                placeholder="Find project…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          ) : null}
          <div className="o-ws-picklist">
            {shownProjects.length === 0 ? (
              <p className="o-ws-faint o-ws-pick-empty">No matching projects</p>
            ) : (
              <PickBox
                checked={shownPicked === shownProjects.length}
                indeterminate={
                  shownPicked > 0 && shownPicked < shownProjects.length
                }
                onChange={(checked) => {
                  const shownIds = shownProjects.map((project) => project.id);
                  const others = projectIds.filter(
                    (id) => !shownIds.includes(id),
                  );
                  onChange({
                    scope,
                    projectIds: checked ? [...others, ...shownIds] : others,
                  });
                }}
              >
                <span className="o-ws-pick-all">
                  Select all
                  {query ? " shown" : ""}
                </span>
              </PickBox>
            )}
            {shownProjects.map((project) => (
              <PickBox
                key={project.id}
                checked={projectIds.includes(project.id)}
                onChange={(checked) =>
                  onChange({
                    scope,
                    projectIds: checked
                      ? [...projectIds, project.id]
                      : projectIds.filter((id) => id !== project.id),
                  })
                }
              >
                <span className="o-ws-pick-name">{project.name}</span>
                {project.domain ? (
                  <span className="o-ws-pick-domain">{project.domain}</span>
                ) : null}
              </PickBox>
            ))}
          </div>
          <p className="o-ws-hint">
            {projectIds.length === 0
              ? "Pick at least one project."
              : `${projectIds.length} of ${allProjects.length} selected`}
          </p>
        </div>
      )}
    </div>
  );
}
