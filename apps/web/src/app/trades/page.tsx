"use client";
import { useConfirm } from "@/components/ui/use-confirm";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, Suspense, useEffect, useMemo, useState } from "react";
import {
  createSortedRowModel,
  rowSelectionFeature,
  rowSortingFeature,
  columnVisibilityFeature,
  tableFeatures,
  useTable,
  sortFns,
  type ColumnDef,
  type Row,
} from "@tanstack/react-table";
import { ArrowUpDown, Check, Columns3, Download, Tag, Trash2, Star } from "lucide-react";
import { dayKeyOf, type TradeMetrics } from "@cronix/journal-core";
import { FilterBar, useFilters } from "@/components/filter-bar";
import { Pnl } from "@/components/pnl";
import { MonetaryValue } from "@/components/privacy";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import Loading from "@/app/loading";
import { postJson, useApi } from "@/lib/use-api";
import { cn, fmtDuration, fmtMoney, fmtNumber, fmtPercent } from "@/lib/utils";

interface TradeRow {
  key: string;
  accountId: string;
  symbol: string;
  direction: "long" | "short";
  status: string;
  openedAt: string;
  closedAt: string | null;
  quantity: number;
  avgEntry: number;
  avgExit: number | null;
  grossPnl: number;
  fees: number;
  netPnl: number;
  executionCount: number;
  durationMs: number | null;
  rating: number | null;
  tags: string[];
  mistakes: string[];
  reviewed: boolean;
}

const features = tableFeatures({
  rowSortingFeature,
  rowSelectionFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns,
});

const EMPTY_TRADES: TradeRow[] = [];

const PAGE_SIZES = [100, 250, Infinity];

/** Re-renders only when its data, its selection or the columns change. */
const TradeTableRow = memo(function TradeTableRow({
  row,
  FlexRender,
  query,
}: {
  row: Row<typeof features, TradeRow>;
  FlexRender: ReturnType<typeof useTable<typeof features, TradeRow>>["FlexRender"];
  query: string;
  // compared by memo only: the row object keeps its identity when these change
  selected: boolean;
  columnKey: string;
  columns: unknown;
}) {
  const router = useRouter();
  return (
    <tr
      className="cursor-pointer border-b transition-colors last:border-0 hover:bg-muted/50"
      onClick={() => router.push(`/trades/${encodeURIComponent(row.original.key)}?${query}`)}
    >
      {row.getVisibleCells().map((cell) => (
        <td key={cell.id} className="whitespace-nowrap px-2 py-2 align-middle">
          <FlexRender cell={cell} />
        </td>
      ))}
    </tr>
  );
});

export default function TradesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Trades />
    </Suspense>
  );
}

function Trades() {
  const { query } = useFilters();
  const { data, error, refresh } = useApi<{
    trades: TradeRow[];
    metrics: TradeMetrics;
    timeZone: string;
  }>(`/api/trades?view=list&${query}`);
  const timeZone = data?.timeZone ?? "UTC";
  const [tagInput, setTagInput] = useState("");
  const [showColumns, setShowColumns] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]!);
  useEffect(() => setPage(0), [query]);

  const columns = useMemo<ColumnDef<typeof features, TradeRow>[]>(
    () => [
      {
        id: "select",
        enableSorting: false,
        header: ({ table }) => (
          <Checkbox
            checked={
              table.getIsAllRowsSelected()
                ? true
                : table.getIsSomeRowsSelected()
                  ? "indeterminate"
                  : false
            }
            onCheckedChange={(value) => table.toggleAllRowsSelected(value === true)}
            aria-label="Select all matching trades"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(value === true)}
            onClick={(event) => event.stopPropagation()}
            aria-label="Select trade"
          />
        ),
      },
      {
        id: "closedAt",
        accessorKey: "closedAt",
        header: "Close date",
        cell: ({ getValue }) => (
          <span className="text-muted-foreground">
            {getValue<string | null>() ? dayKeyOf(getValue<string>(), timeZone) : "open"}
          </span>
        ),
      },
      {
        id: "symbol",
        accessorKey: "symbol",
        header: "Symbol",
        cell: ({ row, getValue }) => (
          <span className="flex items-center gap-2">
            {getValue<string>()}
            <span className="text-meta text-muted-foreground">{row.original.direction}</span>
          </span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Status",
        cell: ({ getValue }) => {
          const status = getValue<string>();
          return (
            <Badge variant={status === "win" ? "profit" : status === "loss" ? "loss" : "secondary"}>
              {status.toUpperCase()}
            </Badge>
          );
        },
      },
      {
        id: "quantity",
        accessorKey: "quantity",
        header: "Volume",
        cell: ({ getValue }) => <span className="tnum">{fmtNumber(getValue<number>(), 4)}</span>,
      },
      {
        id: "avgEntry",
        accessorKey: "avgEntry",
        header: "Entry",
        cell: ({ getValue }) => (
          <span className="tnum">
            <MonetaryValue>{fmtNumber(getValue<number>())}</MonetaryValue>
          </span>
        ),
      },
      {
        id: "avgExit",
        accessorKey: "avgExit",
        header: "Exit",
        cell: ({ getValue }) => (
          <span className="tnum">
            <MonetaryValue>
              {getValue<number | null>() === null ? "–" : fmtNumber(getValue<number>()!)}
            </MonetaryValue>
          </span>
        ),
      },
      {
        id: "netPnl",
        accessorKey: "netPnl",
        header: "Net P&L",
        cell: ({ getValue }) => <Pnl value={getValue<number>()} />,
      },
      {
        id: "roi",
        accessorFn: (row) =>
          row.avgEntry * row.quantity > 0 ? row.netPnl / (row.avgEntry * row.quantity) : 0,
        header: "Net ROI",
        cell: ({ getValue }) => <span className="tnum">{fmtPercent(getValue<number>(), 2)}</span>,
      },
      {
        id: "fees",
        accessorKey: "fees",
        header: "Fees",
        cell: ({ getValue }) => (
          <span className="tnum text-muted-foreground">
            <MonetaryValue>{fmtMoney(getValue<number>())}</MonetaryValue>
          </span>
        ),
      },
      {
        id: "durationMs",
        accessorKey: "durationMs",
        header: "Duration",
        cell: ({ getValue }) => (
          <span className="text-muted-foreground">{fmtDuration(getValue<number | null>())}</span>
        ),
      },
      {
        id: "executionCount",
        accessorKey: "executionCount",
        header: "Execs",
        cell: ({ getValue }) => (
          <span className="tnum text-muted-foreground">{getValue<number>()}</span>
        ),
      },
      {
        id: "tags",
        accessorKey: "tags",
        enableSorting: false,
        header: "Tags",
        cell: ({ getValue }) => (
          <span className="flex max-w-40 flex-wrap gap-1">
            {getValue<string[]>().map((tag) => (
              <Badge key={tag} variant="secondary" className="text-meta">
                {tag}
              </Badge>
            ))}
          </span>
        ),
      },
      {
        id: "rating",
        accessorKey: "rating",
        header: "Rating",
        cell: ({ getValue }) => {
          const rating = getValue<number | null>();
          return (
            <span className="text-muted-foreground">
              {rating === null ? (
                "–"
              ) : (
                <span
                  role="img"
                  aria-label={`Rating ${rating} of 5`}
                  className="inline-flex gap-0.5"
                >
                  {Array.from({ length: rating }, (_, i) => (
                    <Star key={i} aria-hidden="true" className="size-3 fill-current" />
                  ))}
                </span>
              )}
            </span>
          );
        },
      },
      {
        id: "reviewed",
        accessorKey: "reviewed",
        header: "Reviewed",
        cell: ({ getValue }) =>
          getValue<boolean>() ? (
            <Check className="h-4 w-4 text-profit-text" />
          ) : (
            <span className="text-muted-foreground">–</span>
          ),
      },
    ],
    [timeZone],
  );

  const table = useTable({
    features,
    columns,
    data: data?.trades ?? EMPTY_TRADES,
    getRowId: (row) => row.key,
    initialState: {
      sorting: [{ id: "closedAt", desc: true }],
      columnVisibility: { fees: false, executionCount: false, rating: false },
    },
  });

  const selectedKeys = table.getSelectedRowModel().rows.map((row) => row.original.key);
  const sortedRows = table.getRowModel().rows;
  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const firstRow = pageSize === Infinity ? 0 : currentPage * pageSize;
  const visibleRows = sortedRows.slice(firstRow, firstRow + pageSize);
  const columnKey = table
    .getVisibleLeafColumns()
    .map((column) => column.id)
    .join();
  const bulk = async (action: string, extra?: Record<string, unknown>) => {
    await postJson("/api/trades/bulk", { keys: selectedKeys, action, ...extra });
    table.resetRowSelection();
    refresh();
  };

  const m = data?.metrics;
  const { ask, dialog } = useConfirm();
  return (
    <>
      <div>
        <FilterBar
          title="Trades"
          actions={
            <div className="flex items-center gap-2">
              <a href={`/api/export?format=csv&${query}`} download>
                <Button variant="outline" size="sm">
                  <Download />
                  CSV
                </Button>
              </a>
              <Button variant="outline" size="sm" onClick={() => setShowColumns((value) => !value)}>
                <Columns3 />
                Columns
              </Button>
            </div>
          }
        />
        <div className="space-y-3 p-4">
          {m && (
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
              <Card>
                <CardHeader>
                  <CardTitle>Net cumulative P&L</CardTitle>
                </CardHeader>
                <CardContent>
                  <Pnl value={m.netPnl} className="text-heading font-semibold" />
                  <span className="ml-2 text-meta text-muted-foreground">
                    {m.closedTrades} trades
                  </span>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Profit factor</CardTitle>
                </CardHeader>
                <CardContent>
                  <span className="text-heading font-semibold tnum">
                    {m.profitFactorIsInfinite
                      ? "∞"
                      : m.profitFactor === null
                        ? "–"
                        : fmtNumber(m.profitFactor)}
                  </span>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Trade win %</CardTitle>
                </CardHeader>
                <CardContent>
                  <span className="text-heading font-semibold tnum">{fmtPercent(m.winRate)}</span>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Avg win / loss</CardTitle>
                </CardHeader>
                <CardContent>
                  <span className="text-heading font-semibold tnum">
                    {m.avgWinLossRatio === null ? "–" : fmtNumber(m.avgWinLossRatio)}
                  </span>
                </CardContent>
              </Card>
            </div>
          )}

          {showColumns && (
            <Card>
              <CardContent className="flex flex-wrap gap-3 py-3">
                {table
                  .getAllLeafColumns()
                  .filter((column) => column.id !== "select")
                  .map((column) => (
                    <label key={column.id} className="flex items-center gap-1.5 text-body">
                      <Checkbox
                        checked={column.getIsVisible()}
                        onCheckedChange={(value) => column.toggleVisibility(value === true)}
                      />
                      {typeof column.columnDef.header === "string"
                        ? column.columnDef.header
                        : column.id}
                    </label>
                  ))}
              </CardContent>
            </Card>
          )}

          {selectedKeys.length > 0 && (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-2 py-2">
                <span className="text-body text-muted-foreground">
                  {selectedKeys.length} selected
                </span>
                <Button variant="outline" size="sm" onClick={() => bulk("review")}>
                  <Check />
                  Mark reviewed
                </Button>
                <Button variant="outline" size="sm" onClick={() => bulk("unreview")}>
                  Unreview
                </Button>
                <div className="flex max-w-full flex-wrap items-center gap-1">
                  <Input
                    value={tagInput}
                    onChange={(event) => setTagInput(event.target.value)}
                    placeholder="tag"
                    className="h-8 w-28 text-meta"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!tagInput}
                    onClick={() => {
                      void bulk("tag", { tag: tagInput });
                      setTagInput("");
                    }}
                  >
                    <Tag />
                    Tag
                  </Button>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={async () => {
                    if (
                      await ask({
                        title: `Delete ${selectedKeys.length} trades and their executions? This cannot be undone.`,
                        confirm: "Delete trades",
                      })
                    )
                      void bulk("delete");
                  }}
                >
                  <Trash2 />
                  Delete
                </Button>
              </CardContent>
            </Card>
          )}

          {error ? (
            <div role="alert" className="space-y-2 text-body text-danger-text">
              <p>{error}</p>
              <Button variant="outline" onClick={refresh}>
                Try again
              </Button>
            </div>
          ) : !data ? (
            <Skeleton className="h-96" />
          ) : (
            <Card>
              <div className="relative min-w-0 max-w-full overflow-x-auto">
                <table className="w-full text-body">
                  <thead>
                    {table.getHeaderGroups().map((headerGroup) => (
                      <tr key={headerGroup.id} className="border-b">
                        {headerGroup.headers.map((header) => (
                          <th
                            key={header.id}
                            scope="col"
                            aria-sort={
                              !header.column.getCanSort()
                                ? undefined
                                : header.column.getIsSorted() === "asc"
                                  ? "ascending"
                                  : header.column.getIsSorted() === "desc"
                                    ? "descending"
                                    : "none"
                            }
                            className="h-9 whitespace-nowrap px-2 text-left text-meta text-muted-foreground"
                          >
                            {header.isPlaceholder ? null : header.column.getCanSort() ? (
                              <button
                                className="inline-flex items-center gap-1 hover:text-foreground"
                                onClick={(event) => {
                                  setPage(0);
                                  header.column.getToggleSortingHandler()?.(event);
                                }}
                              >
                                <table.FlexRender header={header} />
                                <ArrowUpDown
                                  className={cn(
                                    "h-3 w-3",
                                    header.column.getIsSorted() && "text-foreground",
                                  )}
                                />
                              </button>
                            ) : (
                              <table.FlexRender header={header} />
                            )}
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <TradeTableRow
                        key={row.id}
                        row={row}
                        FlexRender={table.FlexRender}
                        query={query}
                        selected={row.getIsSelected()}
                        columnKey={columnKey}
                        columns={columns}
                      />
                    ))}
                    {table.getRowModel().rows.length === 0 && (
                      <tr>
                        <td
                          colSpan={columns.length}
                          className="py-16 text-center text-muted-foreground"
                        >
                          No trades match these filters.{" "}
                          <Link href="/import" className="underline">
                            Import some
                          </Link>
                          .
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {sortedRows.length > PAGE_SIZES[0]! && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-meta text-muted-foreground">
                  <span>
                    {firstRow + 1}–{Math.min(firstRow + pageSize, sortedRows.length)} of{" "}
                    {fmtNumber(sortedRows.length, 0)} trades
                  </span>
                  <div role="group" aria-label="Rows per page" className="flex items-center gap-1">
                    {PAGE_SIZES.map((size) => (
                      <Button
                        key={size}
                        variant={size === pageSize ? "secondary" : "ghost"}
                        size="sm"
                        aria-pressed={size === pageSize}
                        onClick={() => {
                          setPage(0);
                          setPageSize(size);
                        }}
                      >
                        {size === Infinity ? "All" : size}
                      </Button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={currentPage === 0}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      Previous
                    </Button>
                    <span>
                      Page {currentPage + 1} of {pageCount}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={currentPage + 1 === pageCount}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
      {dialog}
    </>
  );
}
