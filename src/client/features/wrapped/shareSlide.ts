import { domToBlob } from "modern-screenshot";
import { downloadBlob } from "@/client/lib/download";

// 1080 × 1350 (4:5), the size LinkedIn and X show uncropped in the feed.
const EXPORT_WIDTH = 1080;

export enum ShareTarget {
  X = "x",
  LinkedIn = "linkedin",
  Copy = "copy",
  Download = "download",
  System = "system",
}

/** Draw one slide as a PNG at the export size, whatever its size on screen. */
export async function renderSlidePng(slide: HTMLElement) {
  // The image must not fall back to the browser's default font.
  await document.fonts.ready;
  return domToBlob(slide, {
    type: "image/png",
    scale: EXPORT_WIDTH / slide.offsetWidth,
  });
}

/** Whether the device can hand a PNG to its own share sheet (phones,
 *  Safari). */
export function canShareFiles() {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  const probe = new File([""], "slide.png", { type: "image/png" });
  return navigator.canShare({ files: [probe] });
}

/** Copy the PNG to the clipboard. The item takes the blob's promise, so the
 *  write starts inside the click even while the image is still drawing. */
async function copyImage(png: Promise<Blob>) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch {
    return false;
  }
}

const COMPOSERS = {
  [ShareTarget.X]: (text: string) =>
    `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`,
  [ShareTarget.LinkedIn]: (text: string) =>
    `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`,
};

/** Run one share action and say what happened, for a toast. Null when the
 *  person backed out of their device's share sheet. */
export async function shareSlide(
  target: ShareTarget,
  png: Promise<Blob>,
  { filename, caption }: { filename: string; caption: string },
): Promise<string | null> {
  switch (target) {
    case ShareTarget.Download:
      downloadBlob(await png, filename);
      return "Slide downloaded";
    case ShareTarget.Copy:
      if (await copyImage(png)) return "Slide copied";
      downloadBlob(await png, filename);
      return "Copying images isn’t supported here, so the slide downloaded";
    case ShareTarget.System: {
      const file = new File([await png], filename, { type: "image/png" });
      try {
        await navigator.share({ files: [file], text: caption });
        return "Slide shared";
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return null;
        throw error;
      }
    }
    case ShareTarget.X:
    case ShareTarget.LinkedIn: {
      // Copy before the composer opens: the clipboard refuses a write once
      // the new tab takes focus.
      const copied = await copyImage(png);
      if (!copied) downloadBlob(await png, filename);
      window.open(COMPOSERS[target](caption), "_blank", "noopener,noreferrer");
      return copied
        ? "Slide copied. Paste it into your post."
        : "Slide downloaded. Attach it to your post.";
    }
  }
}
