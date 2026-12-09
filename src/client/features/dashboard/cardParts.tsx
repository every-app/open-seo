import { cn } from "cn";
import { buttonVariants } from "@/client/components/ui/button";

// Shared building blocks for the dashboard cards.
export const moreDetailsClass = cn(
  buttonVariants({ variant: "link", size: "sm" }),
  "px-0",
);
