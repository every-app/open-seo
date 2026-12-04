import { InfoIcon } from "@phosphor-icons/react";

/**
 * The agent saved this report in the format an old `seo-report` skill copy
 * carries. Only the person can update their skills, so the page says so.
 */
export function OutdatedSkillsNote() {
  return (
    <div className="o-rd-note" role="note">
      <InfoIcon aria-hidden />
      <span>
        This report uses an older format because the OpenSEO skills that wrote
        it are out of date.
      </span>
      <a
        className="o-btn o-btn-quiet o-sm"
        href="https://openseo.so/docs/agent-setup#update-your-skills"
        target="_blank"
        rel="noreferrer"
      >
        Update skills
      </a>
    </div>
  );
}
