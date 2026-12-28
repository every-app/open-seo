import { customerHasPaidPlan } from "@/server/billing/subscription";
import { requireAgent, type AgentOwner } from "@/server/features/agent/access";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { reportRunLimit, type ReportSkill } from "@/types/schemas/reportRuns";
import { ReportRunRepository } from "../repositories/ReportRunRepository";

export const ReportRunService = {
  async start(user: AgentOwner, skill: ReportSkill, id: string) {
    await requireAgent(user);
    const free =
      (await isHostedServerAuthMode()) &&
      !(await customerHasPaidPlan(user.organizationId));
    await ReportRunRepository.start(user, skill, id, reportRunLimit(free));
  },
  async list(user: AgentOwner) {
    await requireAgent(user);
    return ReportRunRepository.list(user);
  },
  checkpoint: ReportRunRepository.checkpoint,
  stop: ReportRunRepository.stop,
};
