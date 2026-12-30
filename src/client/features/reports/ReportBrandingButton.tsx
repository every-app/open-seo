import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PaintBrushIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  Btn,
  ColorPicker,
  GlassDialog,
  Spinner,
  Switch,
} from "@/client/components/optic";
import { Input } from "@/client/components/ui/input";
import { useOrgPermission } from "@/client/features/team/organizationQueries";
import { saveReportBranding } from "@/serverFunctions/reportBranding";
import { ReportMasthead } from "@/shared/ReportMasthead";
import {
  reportBrandingSchema,
  type ReportBranding,
} from "@/types/schemas/reportBranding";
import { brandingQuery } from "./shared";

async function rasterize(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 5_000_000
  )
    throw new Error("Choose a PNG, JPEG or WebP under 5 MB.");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 512 / image.width, 256 / image.height);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Couldn't read the logo.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const logo = canvas.toDataURL("image/png");
    if (!reportBrandingSchema.shape.logo.safeParse(logo).success)
      throw new Error("Choose a smaller, simpler logo.");
    return logo;
  } finally {
    image.close();
  }
}

export function ReportBrandingButton({ projectId }: { projectId: string }) {
  const canManage = useOrgPermission({ organization: ["update"] });
  const [open, setOpen] = useState(false);
  const query = useQuery({
    ...brandingQuery(projectId),
    enabled: open && canManage,
    refetchOnWindowFocus: false,
  });
  if (!canManage) return null;
  return (
    <>
      <Btn icon={<PaintBrushIcon />} onClick={() => setOpen(true)}>
        Branding
      </Btn>
      {open &&
        (query.isError || query.data === undefined || query.isFetching ? (
          <GlassDialog
            title="Workspace branding"
            closeButton
            onClose={() => setOpen(false)}
          >
            {query.isError ? (
              <div role="alert">
                Couldn’t load branding.{" "}
                <Btn onClick={() => void query.refetch()}>Try again</Btn>
              </div>
            ) : (
              <Spinner label="Loading branding" />
            )}
          </GlassDialog>
        ) : (
          <BrandingForm
            projectId={projectId}
            initial={query.data}
            onClose={() => setOpen(false)}
          />
        ))}
    </>
  );
}

const empty: ReportBranding = {
  name: "",
  logo: null,
  accent: "#315fc4",
  whiteLabel: true,
};

function BrandingForm({
  projectId,
  initial,
  onClose,
}: {
  projectId: string;
  initial: ReportBranding | null;
  onClose: () => void;
}) {
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const [brand, setBrand] = useState(initial ?? empty);
  const upload = useMutation({
    meta: { errorToast: false },
    mutationFn: rasterize,
    onSuccess: (logo) => setBrand((current) => ({ ...current, logo })),
  });
  const save = useMutation({
    mutationFn: (branding: ReportBranding | null) =>
      saveReportBranding({ data: { projectId, branding } }),
    onSuccess: () => {
      onClose();
      void client.invalidateQueries({ queryKey: ["report-branding"] });
      toast.success("Report branding updated for the workspace");
    },
  });
  const busy = save.isPending || upload.isPending;
  return (
    <GlassDialog
      title="Workspace branding"
      className="o-area-reports-pop"
      busy={busy}
      onClose={onClose}
      closeButton
      description="Changes apply to all projects, including existing reports, public links and PDF exports."
      actions={
        <>
          {initial && (
            <Btn
              variant="quiet"
              disabled={busy}
              onClick={() => save.mutate(null)}
            >
              Restore defaults
            </Btn>
          )}
          <Btn
            variant="primary"
            pending={save.isPending}
            disabled={busy || !brand.name.trim() || upload.isError}
            onClick={() => save.mutate(brand)}
          >
            Save branding
          </Btn>
        </>
      }
    >
      <div className="o-rp-paper">
        <ReportMasthead
          brand={{ ...brand, name: brand.name.trim() || "Your business name" }}
        />
      </div>
      <div className="o-rp-brand-fields">
        <div className="o-rp-field">
          <label htmlFor={id + "-name"}>Business name</label>
          <Input
            id={id + "-name"}
            maxLength={80}
            value={brand.name}
            onChange={(e) => setBrand({ ...brand, name: e.target.value })}
          />
        </div>
        <div className="o-rp-field">
          <label htmlFor={id + "-accent"}>Accent color</label>
          <ColorPicker
            id={id + "-accent"}
            value={brand.accent}
            onChange={(accent) => setBrand({ ...brand, accent })}
          />
        </div>
      </div>
      <div className="o-rp-field">
        <label htmlFor={id + "-logo"}>
          Logo (PNG, JPEG or WebP up to 5 MB)
        </label>
        <div className="o-rp-row">
          <Input
            type="file"
            className="hidden"
            ref={fileInput}
            id={id + "-logo"}
            disabled={busy}
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = "";
            }}
          />
          <Btn
            disabled={busy}
            size="sm"
            onClick={() => fileInput.current?.click()}
          >
            {brand.logo ? "Change logo" : "Choose logo"}
          </Btn>
          {(brand.logo || upload.isError) && (
            <Btn
              disabled={busy}
              size="sm"
              onClick={() => {
                if (upload.isError) upload.reset();
                else setBrand({ ...brand, logo: null });
              }}
            >
              {upload.isError ? "Dismiss" : "Remove"}
            </Btn>
          )}
        </div>
        {upload.error && (
          <p className="o-rp-error" role="alert">
            {upload.error.message}
          </p>
        )}
      </div>
      <div className="o-rp-row">
        <Switch
          id={id + "-white"}
          checked={brand.whiteLabel}
          onCheckedChange={(whiteLabel) => setBrand({ ...brand, whiteLabel })}
        />
        <label htmlFor={id + "-white"}>Remove mentions of OpenSEO</label>
      </div>
    </GlassDialog>
  );
}
