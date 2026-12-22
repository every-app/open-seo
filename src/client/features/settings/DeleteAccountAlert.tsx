import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  CheckIcon,
  ClockCounterClockwiseIcon,
  FoldersIcon,
  UserCircleIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react";
import { Btn, Favicon, GlassDialog } from "@/client/components/optic";

type Project = {
  id: string;
  name: string;
  domain: string | null;
  archived: boolean;
};

/**
 * The first step of deleting an account. It must not be mistaken for removing
 * one project, so it names everything that goes, and each loss has to be
 * acknowledged before the button turns on.
 */
export function DeleteAccountAlert({
  email,
  projects,
  deletionDate,
  onClose,
  onContinue,
}: {
  email: string;
  projects: Project[];
  deletionDate: string;
  onClose: () => void;
  onContinue: () => void;
}) {
  const [accepted, setAccepted] = useState<string[]>([]);
  const allProjects =
    projects.length === 1
      ? "your only project"
      : `all ${projects.length} projects`;

  const losses: {
    id: string;
    Icon: typeof FoldersIcon;
    title: string;
    text: ReactNode;
    more?: ReactNode;
  }[] = [
    ...(projects.length > 0
      ? [
          {
            id: "projects",
            Icon: FoldersIcon,
            title:
              projects.length === 1
                ? "Your only project will be deleted"
                : `All ${projects.length} projects will be deleted, not just one`,
            text: "Including all related SEO data and reports.",
            more: (
              <ul className="o-ws-doom-projects">
                {projects.map((project) => (
                  <li key={project.id}>
                    <Favicon
                      domain={project.domain ?? ""}
                      letter={project.name.charAt(0)}
                    />
                    <span>{project.name}</span>
                    {project.archived ? <small>Archived</small> : null}
                  </li>
                ))}
              </ul>
            ),
          },
        ]
      : []),
    {
      id: "account",
      Icon: UserCircleIcon,
      title: "Your whole account will be deleted",
      text: (
        <>
          <b>{email}</b> is signed out everywhere and locked out. API keys and
          AI connections stop working.
        </>
      ),
    },
    {
      id: "forever",
      Icon: ClockCounterClockwiseIcon,
      title: "It can't be undone",
      text: (
        <>
          On <b>{deletionDate}</b> everything is erased forever. After that,
          nobody can get it back, including our support team.
        </>
      ),
    },
  ];

  return (
    <GlassDialog
      size="lg"
      className="o-ws-doom"
      onClose={onClose}
      title={
        <>
          <WarningOctagonIcon weight="fill" aria-hidden />
          You are deleting your ENTIRE account
          {projects.length > 0 ? ` and ${allProjects}` : ""}
        </>
      }
      description="Click OK on each item to continue."
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            variant="destroy"
            disabled={accepted.length < losses.length}
            onClick={onContinue}
          >
            Delete my entire account
          </Btn>
        </>
      }
    >
      <ul className="o-ws-doom-list">
        {losses.map(({ id, Icon, title, text, more }) => {
          const isAccepted = accepted.includes(id);
          return (
            <li key={id}>
              <Icon aria-hidden />
              <div className="o-ws-doom-text">
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
              <Btn
                variant="danger"
                size="sm"
                aria-label={`OK: ${title}`}
                aria-pressed={isAccepted}
                onClick={() =>
                  setAccepted((ids) =>
                    isAccepted
                      ? ids.filter((other) => other !== id)
                      : [...ids, id],
                  )
                }
              >
                {isAccepted ? <CheckIcon weight="bold" aria-hidden /> : "OK"}
              </Btn>
              {more}
            </li>
          );
        })}
      </ul>
      {projects.length > 0 ? (
        <p className="o-ws-doom-instead">
          Only want to remove one project?{" "}
          <Link to="/projects">Go to Projects</Link> and archive it instead.
        </p>
      ) : null}
    </GlassDialog>
  );
}
