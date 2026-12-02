/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarRange,
  Download,
  ExternalLink,
  FileHeart,
  FileText,
  Layers,
  Loader2,
  Repeat,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import toast from "react-hot-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TablePagination,
  TableRow,
} from "@/components/ui/table";
import { groupService, reportService, transactionService } from "@/services/api.service";
import type {
  EnrollmentFeeRow,
  EnrollmentMetrics,
  EnrollmentReportMode,
  EnrollmentReportParams,
  EnrollmentWaiverRow,
  WaiverKind,
} from "@/types/api";
import { downloadFile } from "@/lib/export-utils";
import { formatFullName } from "@/lib/name-utils";
import { usePermissions } from "@/hooks/usePermissions";
import { useLanguageStore } from "@/store/languageStore";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const MONTH_KEYS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
] as const;

/** Tariffs in the order the client asked for: 800, 400, 600. */
const TARIFFS = [
  { fee: 800000, table: "fee_800000", count: "fee_800000_count", color: "var(--chart-1)" },
  { fee: 400000, table: "fee_400000", count: "fee_400000_count", color: "var(--chart-2)" },
  { fee: 600000, table: "fee_600000", count: "fee_600000_count", color: "var(--chart-3)" },
] as const;

type DetailTab =
  | "spravka"
  | "bildirgi"
  | "fee_800000"
  | "fee_400000"
  | "fee_600000"
  | "other_fees";

const fmt = (value: number | null | undefined) =>
  new Intl.NumberFormat("ru-RU").format(Math.round(Number(value) || 0));
const fmtSigned = (value: number) => (value > 0 ? `+${fmt(value)}` : fmt(value));
const thousands = (fee: number) => fmt(fee / 1000);

const errorDetail = (error: any): string | null => {
  const detail = error?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  return null;
};

export default function EnrollmentPaymentsReport({ year }: { year: number }) {
  const { t } = useLanguageStore();
  const { can, canWrite } = usePermissions();
  const queryClient = useQueryClient();
  const canReclassify = canWrite("finance:transactions:manual");
  const monthName = (month: number) => t(MONTH_KEYS[month - 1]);
  // Short label; 4-letter names stay whole so Iyun / Iyul don't both read "Iyu".
  const monthShort = (month: number) => {
    const name = monthName(month);
    return name.length <= 4 ? name : name.slice(0, 3);
  };
  const monthList = (months: number[]) =>
    months.length ? [...months].sort((a, b) => a - b).map(monthName).join(", ") : "—";

  // ------------------------------------------------------------------ filters
  const [month, setMonth] = useState<number | null>(null);
  const [mode, setMode] = useState<EnrollmentReportMode>("monthly");
  const [groupId, setGroupId] = useState<number | null>(null);
  const [birthYear, setBirthYear] = useState<number | null>(null);
  const [monthlyFee, setMonthlyFee] = useState<number | null>(null);
  const [tab, setTab] = useState<DetailTab>("spravka");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  useEffect(() => setPage(1), [tab, search, year, month, mode, groupId, birthYear, monthlyFee]);

  const params = useMemo<EnrollmentReportParams>(() => {
    const p: EnrollmentReportParams = { year, mode };
    if (month) p.month = month;
    if (groupId) p.group_id = groupId;
    if (birthYear) p.birth_year = birthYear;
    if (monthlyFee !== null) p.monthly_fee = monthlyFee;
    return p;
  }, [year, mode, month, groupId, birthYear, monthlyFee]);

  const { data: groupedGroups } = useQuery({
    queryKey: ["groups-grouped-by-year"],
    queryFn: () => groupService.getGroupsGroupedByYear(),
    staleTime: 5 * 60 * 1000,
  });

  const { groupOptions, birthYearOptions } = useMemo(() => {
    const groups: { value: string; label: string; section?: string }[] = [];
    const years = new Set<number>();
    for (const yearGroup of (groupedGroups as any)?.data || []) {
      if (yearGroup?.birth_year) years.add(Number(yearGroup.birth_year));
      for (const group of yearGroup.groups || []) {
        if (!group?.id) continue;
        groups.push({
          value: String(group.id),
          label: group.name,
          section: yearGroup.birth_year ? String(yearGroup.birth_year) : undefined,
        });
      }
    }
    return {
      groupOptions: [{ value: "", label: t("epAllGroups") }, ...groups],
      birthYearOptions: [
        { value: "", label: t("epAllBirthYears") },
        ...[...years].sort((a, b) => a - b).map((y) => ({ value: String(y), label: String(y) })),
      ],
    };
  }, [groupedGroups, t]);

  // ------------------------------------------------------------------- report
  // queryKey carries every filter, so an older response never overwrites a
  // newer selection; keepPreviousData keeps the last result on screen meanwhile.
  const {
    data: reportResponse,
    isLoading,
    isFetching,
    isError,
    error,
  } = useQuery({
    queryKey: ["enrollment-payments", params],
    queryFn: () => reportService.getEnrollmentPayments(params),
    placeholderData: keepPreviousData,
    enabled: can("reports:finance:view"),
    refetchOnWindowFocus: false,
  });
  const report = reportResponse?.data;
  const totals: EnrollmentMetrics | undefined = report?.totals;
  const metricsOf = (row: { monthly: EnrollmentMetrics; cumulative: EnrollmentMetrics }) =>
    mode === "cumulative" ? row.cumulative : row.monthly;

  const reclassify = useMutation({
    mutationFn: ({ id, kind }: { id: number; kind: WaiverKind }) =>
      transactionService.updateWaiverKind(id, kind),
    onSuccess: () => {
      toast.success(t("epReclassified"));
      queryClient.invalidateQueries({ queryKey: ["enrollment-payments"] });
    },
    onError: (err: any) => {
      toast.error(errorDetail(err) || t("epLoadError"));
    },
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await reportService.exportEnrollmentPaymentsExcel(params);
      const from = report?.from_month ?? month ?? 1;
      const to = report?.to_month ?? month ?? 12;
      downloadFile(blob, filename || `bunyodkor_hisobot_${year}_${from}-${to}_${mode}.xlsx`);
      toast.success(t("exportedSuccessfully"));
    } catch (err: any) {
      // The error body arrives as a Blob; read it for the backend `detail`.
      let message: string | null = null;
      const data = err?.response?.data;
      if (data instanceof Blob) {
        try {
          message = errorDetail({ response: { data: JSON.parse(await data.text()) } });
        } catch {
          /* not JSON */
        }
      }
      toast.error(message || t("errorExportingData"));
    } finally {
      setExporting(false);
    }
  };

  // --------------------------------------------------------- detail tables
  const tables = report?.tables;
  const tabDefs: { id: DetailTab; label: string; icon: any; color: string }[] = [
    { id: "spravka", label: t("epSpravka"), icon: FileHeart, color: "var(--t-violet)" },
    { id: "bildirgi", label: t("epBildirgi"), icon: FileText, color: "var(--t-pink)" },
    ...TARIFFS.map((tariff) => ({
      id: tariff.table as DetailTab,
      label: t("epFeeTab").replace("{{fee}}", thousands(tariff.fee)),
      icon: Wallet,
      color: tariff.color,
    })),
    { id: "other_fees", label: t("epOtherFees"), icon: Layers, color: "var(--t-neutral)" },
  ];

  const isDocTab = tab === "spravka" || tab === "bildirgi";
  const filteredRows = useMemo(() => {
    const rawRows: (EnrollmentWaiverRow | EnrollmentFeeRow)[] = (tables as any)?.[tab] || [];
    const q = search.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter((row) =>
      [row.student_name, row.contract_number, row.group_name, row.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [tables, tab, search]);
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const pageRows = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // ----------------------------------------------------------------- render
  const periodLabel = report
    ? report.from_month === report.to_month
      ? `${monthName(report.from_month)} ${report.year}`
      : `${monthName(report.from_month)} – ${monthName(report.to_month)} ${report.year}`
    : String(year);

  const received = totals?.received_amount ?? 0;
  const expected = totals?.expected_amount ?? 0;
  const difference = totals?.difference ?? 0;
  const coverage = expected > 0 ? Math.min(100, Math.round((received / expected) * 100)) : 0;
  const tariffTotal =
    (totals?.fee_800000_count ?? 0) +
    (totals?.fee_400000_count ?? 0) +
    (totals?.fee_600000_count ?? 0) +
    (totals?.other_fee_count ?? 0);

  const statusLabel = (status: string) =>
    ["active", "terminated", "expired", "archived"].includes(status) ? t(status as any) : status;

  const numCell = "text-right tabular-nums";
  const numHead = "text-right [&>div]:justify-end";

  if (!can("reports:finance:view")) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      {/* ---------------------------------------------------- header + filters */}
      <Card className="overflow-hidden">
        <div className="relative border-b bg-gradient-to-r from-primary/10 via-transparent to-transparent px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-xl font-semibold">
                <ShieldCheck className="h-5 w-5 text-primary" />
                {t("epTitle")}
              </h2>
              <p className="max-w-2xl text-sm text-muted-foreground">{t("epHint")}</p>
            </div>
            <Button className="gap-2" onClick={handleExport} disabled={exporting || !report}>
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {t("epExport")}
            </Button>
          </div>
        </div>

        <CardContent className="space-y-4 p-6">
          {/* month strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={month === null ? "default" : "ghost"}
              onClick={() => setMonth(null)}
            >
              {t("epAllMonths")}
            </Button>
            {MONTH_KEYS.map((key, index) => (
              <Button
                key={key}
                size="sm"
                variant={month === index + 1 ? "default" : "ghost"}
                className="px-2.5"
                onClick={() => setMonth(month === index + 1 ? null : index + 1)}
              >
                {monthShort(index + 1)}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label className="mb-1 block text-sm font-medium">{t("epPeriod")}</label>
              <div className="inline-flex rounded-lg border bg-muted/50 p-1">
                {(["monthly", "cumulative"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      mode === m
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m === "monthly" ? t("epModeMonthly") : t("epModeCumulative")}
                  </button>
                ))}
              </div>
            </div>
            <div className="w-56">
              <label className="mb-1 block text-sm font-medium">{t("group")}</label>
              <SearchableSelect
                value={groupId ? String(groupId) : ""}
                onValueChange={(v) => setGroupId(v ? Number(v) : null)}
                options={groupOptions}
                placeholder={t("epAllGroups")}
                searchPlaceholder={`${t("search")}...`}
              />
            </div>
            <div className="w-44">
              <label className="mb-1 block text-sm font-medium">{t("birthYear")}</label>
              <SearchableSelect
                value={birthYear ? String(birthYear) : ""}
                onValueChange={(v) => setBirthYear(v ? Number(v) : null)}
                options={birthYearOptions}
                placeholder={t("epAllBirthYears")}
                searchPlaceholder={`${t("search")}...`}
              />
            </div>
            <div className="w-44">
              <label className="mb-1 block text-sm font-medium">{t("epTariff")}</label>
              <SearchableSelect
                value={monthlyFee !== null ? String(monthlyFee) : ""}
                onValueChange={(v) => setMonthlyFee(v ? Number(v) : null)}
                options={[
                  { value: "", label: t("epAllFees") },
                  ...TARIFFS.map((tariff) => ({ value: String(tariff.fee), label: fmt(tariff.fee) })),
                ]}
                placeholder={t("epAllFees")}
                searchable={false}
              />
            </div>
            <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
              {isFetching && <Loader2 className="h-4 w-4 animate-spin" />}
              <CalendarRange className="h-4 w-4" />
              <span className="font-medium text-foreground">{periodLabel}</span>
            </div>
          </div>
          {mode === "cumulative" && (
            <p className="text-xs text-muted-foreground">{t("epCumulativeNote")}</p>
          )}
        </CardContent>
      </Card>

      {isError && (
        <Card className="border-destructive/40">
          <CardContent className="p-4 text-sm text-destructive">
            {errorDetail(error) || t("epLoadError")}
          </CardContent>
        </Card>
      )}

      {/* --------------------------------------------------------------- KPIs */}
      <div className={cn("grid gap-4 md:grid-cols-2 xl:grid-cols-4", isFetching && "opacity-70")}>
        <Card tone="blue" lift>
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              {t("epReceived")}
              <Wallet className="h-4 w-4" />
            </div>
            <div className="text-2xl font-bold tabular-nums">{fmt(received)}</div>
            <div className="space-y-1">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <motion.div
                  className="h-full rounded-full"
                  style={{ background: "var(--t-blue)" }}
                  initial={{ width: 0 }}
                  animate={{ width: `${coverage}%` }}
                  transition={{ duration: 0.8 }}
                />
              </div>
              <div className="text-xs text-muted-foreground">
                {coverage}% · {t("epExpected")}: {fmt(expected)}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card tone={difference < 0 ? "red" : "green"} lift>
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              {t("epDifference")}
              {difference < 0 ? (
                <ArrowDownRight className="h-4 w-4 text-red-500" />
              ) : (
                <ArrowUpRight className="h-4 w-4 text-green-500" />
              )}
            </div>
            <div
              className={cn(
                "text-2xl font-bold tabular-nums",
                difference < 0 ? "text-red-600 dark:text-red-400" : "text-green-600 dark:text-green-400",
              )}
            >
              {fmtSigned(difference)}
            </div>
            <div className="text-xs text-muted-foreground">
              {t("epReceived")} − {t("epExpected")}
            </div>
          </CardContent>
        </Card>

        <Card tone="violet" lift>
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              {t("epWaived")}
              <FileHeart className="h-4 w-4" />
            </div>
            <div className="text-2xl font-bold tabular-nums">
              {fmt(totals?.waived_contract_months)}
            </div>
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setTab("spravka")}
                className="rounded-full bg-violet-500/10 px-2 py-0.5 font-medium text-violet-700 hover:bg-violet-500/20 dark:text-violet-300"
              >
                {t("epSpravka")}: {fmt(totals?.spravka_count)}
              </button>
              <button
                type="button"
                onClick={() => setTab("bildirgi")}
                className="rounded-full bg-pink-500/10 px-2 py-0.5 font-medium text-pink-700 hover:bg-pink-500/20 dark:text-pink-300"
              >
                {t("epBildirgi")}: {fmt(totals?.bildirgi_count)}
              </button>
            </div>
          </CardContent>
        </Card>

        <Card tone="amber" lift>
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              {t("epTariff")} · {t("epContractMonths")}
              <Layers className="h-4 w-4" />
            </div>
            <div className="flex h-3 overflow-hidden rounded-full bg-muted">
              {[...TARIFFS.map((x) => ({ n: totals?.[x.count] ?? 0, color: x.color })), {
                n: totals?.other_fee_count ?? 0,
                color: "var(--t-neutral)",
              }].map((seg, i) => (
                <motion.div
                  key={i}
                  style={{ background: seg.color }}
                  initial={{ width: 0 }}
                  animate={{ width: tariffTotal ? `${(seg.n / tariffTotal) * 100}%` : 0 }}
                  transition={{ duration: 0.8, delay: i * 0.08 }}
                />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              {TARIFFS.map((tariff) => (
                <button
                  key={tariff.fee}
                  type="button"
                  onClick={() => setTab(tariff.table)}
                  className="flex items-center gap-1.5 text-left hover:underline"
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: tariff.color }} />
                  {thousands(tariff.fee)}:{" "}
                  <b className="tabular-nums">{fmt(totals?.[tariff.count])}</b>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTab("other_fees")}
                className="flex items-center gap-1.5 text-left hover:underline"
              >
                <span className="h-2 w-2 rounded-full" style={{ background: "var(--t-neutral)" }} />
                {t("spravkaKindOther")}: <b className="tabular-nums">{fmt(totals?.other_fee_count)}</b>
              </button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ------------------------------------------------------ summary table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <CalendarRange className="h-5 w-5" />
            {t("epSummary")} —{" "}
            {mode === "cumulative" ? t("epModeCumulative") : t("epModeMonthly")}
          </CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table
            isLoading={isLoading}
            className="text-sm [&_td]:px-2.5 [&_th]:px-2.5 [&_td]:py-2.5"
          >
            <TableHeader>
              <TableRow>
                <TableHead>{t("month")}</TableHead>
                <TableHead className={numHead}>{t("epStarted")}</TableHead>
                <TableHead className={numHead}>{t("epTerminated")}</TableHead>
                <TableHead className={numHead}>{t("epContractMonths")}</TableHead>
                <TableHead className={numHead}>{t("epSpravka")}</TableHead>
                <TableHead className={numHead}>{t("epBildirgi")}</TableHead>
                {TARIFFS.map((tariff) => (
                  <TableHead key={tariff.fee} className={numHead}>
                    {thousands(tariff.fee)}
                  </TableHead>
                ))}
                <TableHead className={numHead}>{t("epOtherFees")}</TableHead>
                <TableHead className={numHead}>{t("epExpected")}</TableHead>
                <TableHead className={numHead}>{t("epReceived")}</TableHead>
                <TableHead className={numHead}>{t("epDifference")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(report?.rows || []).map((row) => {
                const m = metricsOf(row);
                return (
                  <TableRow
                    key={row.month}
                    className={cn(
                      "cursor-pointer",
                      month === row.month && "bg-primary/10",
                    )}
                    onClick={() => setMonth(month === row.month ? null : row.month)}
                  >
                    <TableCell className="font-medium">{monthName(row.month)}</TableCell>
                    <TableCell className={numCell}>{fmt(m.contracts_started)}</TableCell>
                    <TableCell className={numCell}>{fmt(m.contracts_terminated)}</TableCell>
                    <TableCell className={numCell}>{fmt(m.contract_months)}</TableCell>
                    <TableCell className={numCell}>{fmt(m.spravka_count)}</TableCell>
                    <TableCell className={numCell}>{fmt(m.bildirgi_count)}</TableCell>
                    {TARIFFS.map((tariff) => (
                      <TableCell key={tariff.fee} className={numCell}>
                        {fmt(m[tariff.count])}
                      </TableCell>
                    ))}
                    <TableCell className={numCell}>{fmt(m.other_fee_count)}</TableCell>
                    <TableCell className={numCell}>{fmt(m.expected_amount)}</TableCell>
                    <TableCell className={numCell}>{fmt(m.received_amount)}</TableCell>
                    <TableCell
                      className={cn(numCell, m.difference < 0 && "text-red-600 dark:text-red-400")}
                    >
                      {fmtSigned(m.difference)}
                    </TableCell>
                  </TableRow>
                );
              })}
              {totals && (
                <TableRow className="bg-muted/40 font-semibold">
                  <TableCell>{t("total")}</TableCell>
                  <TableCell className={numCell}>{fmt(totals.contracts_started)}</TableCell>
                  <TableCell className={numCell}>{fmt(totals.contracts_terminated)}</TableCell>
                  <TableCell className={numCell}>{fmt(totals.contract_months)}</TableCell>
                  <TableCell className={numCell}>{fmt(totals.spravka_count)}</TableCell>
                  <TableCell className={numCell}>{fmt(totals.bildirgi_count)}</TableCell>
                  {TARIFFS.map((tariff) => (
                    <TableCell key={tariff.fee} className={numCell}>
                      {fmt(totals[tariff.count])}
                    </TableCell>
                  ))}
                  <TableCell className={numCell}>{fmt(totals.other_fee_count)}</TableCell>
                  <TableCell className={numCell}>{fmt(totals.expected_amount)}</TableCell>
                  <TableCell className={numCell}>{fmt(totals.received_amount)}</TableCell>
                  <TableCell
                    className={cn(numCell, totals.difference < 0 && "text-red-600 dark:text-red-400")}
                  >
                    {fmtSigned(totals.difference)}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* ------------------------------------------------------ detail tables */}
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {tabDefs.map((def) => {
              const Icon = def.icon;
              const count = ((tables as any)?.[def.id] || []).length;
              const active = tab === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => setTab(def.id)}
                  className={cn(
                    "group flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-all",
                    active
                      ? "border-transparent text-white shadow-md"
                      : "bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground",
                  )}
                  style={active ? { background: def.color } : undefined}
                >
                  <Icon className="h-4 w-4" />
                  {def.label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs tabular-nums",
                      active ? "bg-white/25" : "bg-muted",
                    )}
                  >
                    {report ? count : "…"}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`${t("search")}...`}
                className="pl-10"
              />
            </div>
            <Badge variant="secondary">{filteredRows.length}</Badge>
            <span className="text-sm text-muted-foreground">{periodLabel}</span>
          </div>
        </CardHeader>

        <div className="overflow-x-auto">
          {isDocTab ? (
            <Table isLoading={isLoading}>
              <TableHeader>
                <TableRow>
                  <TableHead>№</TableHead>
                  <TableHead>{t("fullName")}</TableHead>
                  <TableHead>{t("contractNumber")}</TableHead>
                  <TableHead>{t("group")}</TableHead>
                  <TableHead>{t("phone")}</TableHead>
                  <TableHead>{t("epCoveredMonths")}</TableHead>
                  <TableHead className={numHead}>{t("monthlyFee")}</TableHead>
                  <TableHead className={numHead}>{t("epWaivedAmount")}</TableHead>
                  <TableHead>{t("epDocument")}</TableHead>
                  {canReclassify && <TableHead />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.length > 0 ? (
                  (pageRows as EnrollmentWaiverRow[]).map((row, i) => {
                    const target: WaiverKind = row.waiver_kind === "bildirgi" ? "spravka" : "bildirgi";
                    const busy =
                      reclassify.isPending && reclassify.variables?.id === row.transaction_id;
                    return (
                      <TableRow key={`${row.transaction_id}`} tone={tab === "bildirgi" ? "pink" : "violet"}>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {(page - 1) * PAGE_SIZE + i + 1}
                        </TableCell>
                        <TableCell className="font-medium">
                          {formatFullName(row.student_name || "") || "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{row.contract_number}</TableCell>
                        <TableCell>{row.group_name || "—"}</TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums">{row.phone || "—"}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {[...row.payment_months].sort((a, b) => a - b).map((m) => (
                              <Badge key={m} variant="outline" className="font-normal">
                                {monthShort(m)}
                              </Badge>
                            ))}
                            {row.payment_year !== year && (
                              <span className="text-xs text-muted-foreground">({row.payment_year})</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className={numCell}>{fmt(row.monthly_fee)}</TableCell>
                        <TableCell className={cn(numCell, "font-semibold")}>
                          {fmt(row.waived_amount)}
                        </TableCell>
                        <TableCell>
                          {row.document_url ? (
                            <a
                              href={row.document_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                              title={row.comment || undefined}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              {t("epOpenDocument")}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        {canReclassify && (
                          <TableCell>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="gap-1.5 whitespace-nowrap"
                              disabled={reclassify.isPending}
                              onClick={() =>
                                reclassify.mutate({ id: row.transaction_id, kind: target })
                              }
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Repeat className="h-3.5 w-3.5" />
                              )}
                              {target === "bildirgi" ? t("epMoveToBildirgi") : t("epMoveToSpravka")}
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                ) : isLoading ? null : (
                  <TableEmpty title={t("epEmpty")} description={periodLabel} />
                )}
              </TableBody>
            </Table>
          ) : (
            <Table isLoading={isLoading}>
              <TableHeader>
                <TableRow>
                  <TableHead>№</TableHead>
                  <TableHead>{t("fullName")}</TableHead>
                  <TableHead>{t("contractNumber")}</TableHead>
                  <TableHead>{t("group")}</TableHead>
                  <TableHead>{t("birthYear")}</TableHead>
                  <TableHead>{t("phone")}</TableHead>
                  <TableHead>{t("status")}</TableHead>
                  {tab === "other_fees" && (
                    <TableHead className={numHead}>{t("monthlyFee")}</TableHead>
                  )}
                  <TableHead>{t("epMonths")}</TableHead>
                  <TableHead className={numHead}>{t("epExpected")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.length > 0 ? (
                  (pageRows as EnrollmentFeeRow[]).map((row, i) => {
                    const waived = new Set(row.waived_months);
                    return (
                      <TableRow key={row.contract_id}>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {(page - 1) * PAGE_SIZE + i + 1}
                        </TableCell>
                        <TableCell className="font-medium">
                          {formatFullName(row.student_name || "") || "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{row.contract_number}</TableCell>
                        <TableCell>{row.group_name || "—"}</TableCell>
                        <TableCell>{row.birth_year ?? "—"}</TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums">{row.phone || "—"}</TableCell>
                        <TableCell>
                          <Badge variant={row.status === "active" ? "secondary" : "outline"}>
                            {statusLabel(row.status)}
                          </Badge>
                        </TableCell>
                        {tab === "other_fees" && (
                          <TableCell className={numCell}>{fmt(row.monthly_fee)}</TableCell>
                        )}
                        <TableCell>
                          <div
                            className="flex flex-wrap gap-1"
                            title={`${t("epBillableMonths")}: ${monthList(row.billable_months)}\n${t("epExemptMonths")}: ${monthList(row.waived_months)}`}
                          >
                            {[...row.months].sort((a, b) => a - b).map((m) => (
                              <span
                                key={m}
                                className={cn(
                                  "rounded px-1.5 py-0.5 text-xs",
                                  waived.has(m)
                                    ? "bg-violet-500/15 text-violet-700 line-through decoration-violet-400/60 dark:text-violet-300"
                                    : "bg-muted",
                                )}
                              >
                                {monthShort(m)}
                              </span>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className={cn(numCell, "font-semibold")}>
                          {fmt(row.expected_amount)}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : isLoading ? null : (
                  <TableEmpty title={t("epEmpty")} description={periodLabel} />
                )}
              </TableBody>
            </Table>
          )}
        </div>
        {!isDocTab && (
          <div className="flex flex-wrap items-center gap-4 border-t px-6 py-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="rounded bg-muted px-1.5 py-0.5">{monthShort(1)}</span>
              {t("epBillableMonths")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-700 line-through dark:text-violet-300">
                {monthShort(1)}
              </span>
              {t("epExemptMonths")} ({t("epSpravka")} / {t("epBildirgi")})
            </span>
          </div>
        )}
        {filteredRows.length > PAGE_SIZE && (
          <TablePagination
            currentPage={page}
            totalPages={totalPages}
            totalItems={filteredRows.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        )}
      </Card>
    </motion.div>
  );
}
