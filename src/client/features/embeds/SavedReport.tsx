import { useWidth } from "@/client/hooks/useWidth";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Panel,
  PanelHead,
  Pager,
  type GridSort,
  SectionMessage,
} from "@/client/components/optic";
import { SavedKeywordsTable } from "../saved-keywords/SavedKeywordsTable";
import {
  COMPACT_WIDTH,
  SAVED_KEYWORD_PAGE_SIZES,
  toSavedKeywordSort,
} from "../saved-keywords/savedKeywordsUtils";
import { embedMoney, embedQuery } from "./embedQuery";
import { ReportState } from "./ReportState";

const [pageSize] = SAVED_KEYWORD_PAGE_SIZES;
export function SavedReport({ token }: { token: string }) {
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root);
  const [sort, setSort] = useState<GridSort>();
  const [page, setPage] = useState(1);
  const [tagIds, setTags] = useState<string[]>([]);
  const { data, isError } = useQuery(
    embedQuery(token, "keywords", {
      page,
      pageSize,
      sort: toSavedKeywordSort(sort?.field),
      order: sort?.dir,
      tagIds,
    }),
  );
  if (isError) return <ReportState error />;
  const count = data?.totalCount;
  return (
    <div ref={root} className="o-area-saved-keywords">
      <Panel className="o-results o-sk-panel">
        <PanelHead
          title="Keywords"
          count={count}
          actions={
            tagIds.length > 0 && (
              <button
                className="o-btn o-btn-quiet o-sm"
                type="button"
                onClick={() => {
                  setTags([]);
                  setPage(1);
                }}
              >
                Clear tags
              </button>
            )
          }
        />
        {count === 0 ? (
          <SectionMessage
            divider
            title={
              tagIds.length
                ? "No keywords match these tags"
                : "No saved keywords yet"
            }
          />
        ) : (
          <SavedKeywordsTable
            money={embedMoney}
            rows={data?.rows ?? []}
            loading={!data}
            sort={sort}
            onSort={(field) => {
              setSort({
                field,
                dir:
                  sort?.field === field && sort.dir === "asc" ? "desc" : "asc",
              });
              setPage(1);
            }}
            selectedTagIds={tagIds}
            onToggleTag={(id) => {
              setTags(
                tagIds.includes(id)
                  ? tagIds.filter((tag) => tag !== id)
                  : [...tagIds, id],
              );
              setPage(1);
            }}
            showTags={Boolean(data?.tags.length)}
            compact={width < COMPACT_WIDTH}
          />
        )}
        {count !== undefined && count > pageSize && (
          <footer className="o-res-foot">
            <Pager
              page={page}
              pageCount={Math.ceil(count / pageSize)}
              onPage={setPage}
            />
          </footer>
        )}
      </Panel>
    </div>
  );
}
