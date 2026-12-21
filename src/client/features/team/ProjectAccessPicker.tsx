import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { z } from "zod";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { usesBetterAuthClient } from "@/lib/auth-mode";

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
  const role = value === null ? "admin" : "member";

  // min-width 0 on the fieldset: it never shrinks below its content, so a long
  // project name would widen the dialog.
  return (
    <fieldset className="o-ws-access">
      <legend>Role</legend>
      <div role="radiogroup" aria-label="Role" className="o-ws-choices">
        {ROLE_CHOICES.map((choice) => {
          const on = role === choice.value;
          return (
            <button
              key={choice.value}
              type="button"
              role="radio"
              aria-checked={on}
              className="o-ws-choice"
              onClick={() => {
                if (!on) onChange(choice.value === "admin" ? null : []);
              }}
            >
              <span className="o-ws-choice-mark" aria-hidden>
                {on ? <CheckIcon /> : null}
              </span>
              <span>
                <b>{choice.title}</b>
                <small>{choice.description}</small>
              </span>
            </button>
          );
        })}
      </div>
      {value === null ? null : (
        <div className="o-ws-picks">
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
                  const others = value.filter((id) => !shownIds.includes(id));
                  onChange(checked ? [...others, ...shownIds] : others);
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
                checked={value.includes(project.id)}
                onChange={(checked) =>
                  onChange(
                    checked
                      ? [...value, project.id]
                      : value.filter((id) => id !== project.id),
                  )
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
            {value.length === 0 && usesBetterAuthClient()
              ? "Pick at least one project."
              : `${value.length} of ${allProjects.length} selected`}
          </p>
        </div>
      )}
    </fieldset>
  );
}
