import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { NameSection } from "@/client/features/settings/NameSection";
import { authClient, useSession } from "@/lib/auth-client";
import { userNameSchema } from "@/lib/auth-options";

/** The signed-in person's own name. */
export function ProfileSettings() {
  const queryClient = useQueryClient();
  const { data: session, refetch } = useSession();
  if (!session) return null;
  return (
    <NameSection
      title="Profile"
      description="Your teammates see this name."
      name={session.user.name}
      schema={userNameSchema}
      onSave={async (name) => {
        // Better Auth's own session refresh lands after this resolves, and the
        // field would show the old name until then. Refetch and wait instead.
        const result = await authClient.updateUser({
          name,
          fetchOptions: { disableSignal: true },
        });
        if (result.error) {
          throw new Error(result.error.message || "Failed to change your name");
        }
        await refetch();
        await queryClient.invalidateQueries({
          queryKey: ["organization-team"],
        });
        toast.success("Name changed");
      }}
    />
  );
}
