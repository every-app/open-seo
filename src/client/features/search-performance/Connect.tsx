import {
  ArrowsDownUpIcon,
  ChartLineIcon,
  TargetIcon,
} from "@phosphor-icons/react";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";

const FEATURES = [
  {
    icon: ChartLineIcon,
    title: "Performance",
    text: "Clicks, impressions, click-through rate and average position by day.",
  },
  {
    icon: ArrowsDownUpIcon,
    title: "What moved",
    text: "The queries and pages that gained or lost the most clicks.",
  },
  {
    icon: TargetIcon,
    title: "Opportunities",
    text: "Queries where you rank 5 to 20, with the page to improve.",
  },
];

/**
 * Before Search Console is connected: the connection, centred (link a Google
 * account, then choose a property), over what this page will show.
 */
export function ConnectSearchConsole({ projectId }: { projectId: string }) {
  return (
    <GoogleConnectionCard
      provider="gsc"
      projectId={projectId}
      start
      footer={
        <ul className="sp-start-features" aria-label="What you'll see here">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <Icon aria-hidden />
              <b>{title}</b>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      }
    />
  );
}
