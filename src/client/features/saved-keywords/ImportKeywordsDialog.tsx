import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { fmtInt, Spinner, Switch } from "@/client/components/optic";
import {
  refreshSavedKeywordMetrics,
  saveKeywords,
} from "@/serverFunctions/keywords";

/** saveKeywords takes at most this many keywords per call. */
const SAVE_CHUNK_SIZE = 500;

/** Most keywords one import takes; stats for them are fetched in one call. */
const MAX_IMPORT_KEYWORDS = 2000;

/**
 * One keyword per line. A pasted CSV keeps its first column, and a header
 * named "keyword" is skipped.
 */
function parseKeywordList(text: string): string[] {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const keyword = (line.split(/[,\t]/)[0] ?? "")
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .trim();
    const key = keyword.toLocaleLowerCase();
    if (!keyword || key === "keyword" || key === "keywords" || seen.has(key))
      continue;
    seen.add(key);
    keywords.push(keyword);
  }
  return keywords;
}

/** Paste a list of keywords into this project's saved keywords. */
export function ImportKeywordsDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [tag, setTag] = useState("");
  const [fetchStats, setFetchStats] = useState(true);
  const listId = useId();
  const tagId = useId();
  const statsId = useId();
  const statsNoteId = useId();

  const importMutation = useMutation({
    mutationFn: async (input: {
      keywords: string[];
      tag: string | null;
      fetchStats: boolean;
    }) => {
      const savedKeywordIds: string[] = [];
      for (let i = 0; i < input.keywords.length; i += SAVE_CHUNK_SIZE) {
        const result = await saveKeywords({
          data: {
            projectId,
            keywords: input.keywords.slice(i, i + SAVE_CHUNK_SIZE),
            tags: input.tag ? [input.tag] : undefined,
          },
        });
        savedKeywordIds.push(...result.savedKeywordIds);
      }
      if (input.fetchStats && savedKeywordIds.length > 0) {
        await refreshSavedKeywordMetrics({
          data: { projectId, savedKeywordIds },
        });
      }
      return savedKeywordIds.length;
    },
    onSuccess: (count) => {
      onClose();
      toast.success(`Imported ${count} keyword${count === 1 ? "" : "s"}`);
    },
    // Saved chunks stay saved when a later step fails, so refresh either way.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["savedKeywords", projectId] }),
  });
  const pending = importMutation.isPending;

  const keywords = parseKeywordList(text);
  const tooMany = keywords.length > MAX_IMPORT_KEYWORDS;
  const canImport = !pending && keywords.length > 0 && !tooMany;
  const noun = keywords.length === 1 ? "keyword" : "keywords";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className="o-area-saved-keywords o-sk-dialog gap-0 p-0 sm:max-w-lg"
        showCloseButton={false}
      >
        <div className="o-sk-dialog-head">
          <DialogTitle className="o-sk-dialog-title">
            Import keywords
          </DialogTitle>
          <DialogDescription className="o-dialog-body">
            Paste one keyword per line, or a CSV with keywords in the first
            column. They’re saved for this project’s country and language.
          </DialogDescription>
        </div>
        <div className="o-sk-form">
          <div className="o-sk-form-field">
            <label className="o-sk-label" htmlFor={listId}>
              Keywords
            </label>
            <textarea
              id={listId}
              className="o-sk-textarea"
              rows={8}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={"best running shoes\nrunning shoes for flat feet"}
            />
            <p
              className={tooMany ? "o-sk-field-hint o-bad" : "o-sk-field-hint"}
              aria-live="polite"
            >
              {tooMany
                ? `${fmtInt(keywords.length)} keywords. Import up to ${fmtInt(MAX_IMPORT_KEYWORDS)} at a time.`
                : keywords.length === 0
                  ? "Duplicates and a “keyword” header row are skipped."
                  : `${fmtInt(keywords.length)} ${noun} to import`}
            </p>
          </div>
          <div className="o-sk-form-field">
            <label className="o-sk-label" htmlFor={tagId}>
              Tag <span className="o-sk-optional">optional</span>
            </label>
            <span className="o-field">
              <input
                id={tagId}
                value={tag}
                maxLength={64}
                onChange={(event) => setTag(event.target.value)}
                placeholder="Client list"
              />
            </span>
          </div>
          <div className="o-toggle-row o-sk-toggle">
            <label htmlFor={statsId}>
              <b>Fetch volume, difficulty and CPC now</b>
              <small id={statsNoteId}>
                {fetchStats
                  ? "Uses credits for each keyword."
                  : "They’re saved without numbers until you update stats."}
              </small>
            </label>
            <Switch
              id={statsId}
              checked={fetchStats}
              onCheckedChange={setFetchStats}
              aria-describedby={statsNoteId}
            />
          </div>
        </div>
        <div className="o-dialog-actions o-sk-dialog-foot">
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="o-btn o-btn-primary"
            disabled={!canImport}
            onClick={() =>
              importMutation.mutate({
                keywords,
                tag: tag.trim() || null,
                fetchStats,
              })
            }
          >
            {pending ? <Spinner size="xs" /> : null}
            {pending
              ? "Importing"
              : keywords.length > 0 && !tooMany
                ? `Import ${fmtInt(keywords.length)} ${noun}`
                : "Import"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
