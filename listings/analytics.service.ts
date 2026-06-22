import { Prisma } from "@/generated/prisma/client";
import { analyticsRepository } from "@/server/repositories/analytics.repository";
import type {
  AnalyticsAveragesDto,
  AnalyticsClientItem,
  AnalyticsComparisonDto,
  AnalyticsDto,
  AnalyticsExpenseItem,
  ClientMatrixDto,
} from "@/types/domain";
import { buildMonthRange, buildMatrixFromRows } from "@/lib/matrix-utils";

function getMonthRange(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);

  if (!year || !monthNumber || monthNumber < 1 || monthNumber > 12) {
    throw new Error("Некорректный формат месяца.");
  }

  return {
    from: new Date(Date.UTC(year, monthNumber - 1, 1)),
    to: new Date(Date.UTC(year, monthNumber, 1)),
  };
}

function getPrevMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  if (monthNumber === 1) return `${year - 1}-12`;
  return `${year}-${String(monthNumber - 1).padStart(2, "0")}`;
}

function toD(value: Prisma.Decimal | number | string | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) return new Prisma.Decimal(0);
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

function str(value: Prisma.Decimal): string {
  return value.toFixed(2);
}

function growthPercent(current: Prisma.Decimal, prev: Prisma.Decimal): string | null {
  if (prev.eq(0)) return null;
  return current.minus(prev).div(prev).times(100).toFixed(1);
}

function vsAvgPercent(current: Prisma.Decimal, avg: Prisma.Decimal): string | null {
  if (avg.eq(0)) return null;
  return current.minus(avg).div(avg).times(100).toFixed(1);
}

function sharePercent(part: Prisma.Decimal, total: Prisma.Decimal): string {
  if (total.eq(0)) return "0.0";
  return part.div(total).times(100).toFixed(1);
}

export const analyticsService = {
  async getAnalytics(
    userId: string,
    month: string,
    options?: { avgFrom?: string; avgTo?: string },
  ): Promise<AnalyticsDto> {
    const range = getMonthRange(month);
    const prevMonth = getPrevMonth(month);

    const [allRows, clientRows, expenseRows, priorClientIds] = await Promise.all([
      analyticsRepository.monthlyFlow(userId),
      analyticsRepository.clientIncomeBreakdown(userId, range),
      analyticsRepository.categoryExpenseBreakdown(userId, range),
      analyticsRepository.incomeClientIdsBefore(userId, range.from),
    ]);

    // Build monthly map
    const monthlyMap = new Map<string, { income: Prisma.Decimal; expense: Prisma.Decimal }>();

    for (const row of allRows) {
      const key = row.date.toISOString().slice(0, 7);
      const entry = monthlyMap.get(key) ?? {
        income: new Prisma.Decimal(0),
        expense: new Prisma.Decimal(0),
      };
      const value = toD(row.amount);

      if (row.type === "income") entry.income = entry.income.plus(value);
      else entry.expense = entry.expense.plus(value);

      monthlyMap.set(key, entry);
    }

    const getMonth = (m: string) =>
      monthlyMap.get(m) ?? { income: new Prisma.Decimal(0), expense: new Prisma.Decimal(0) };

    const curr = getMonth(month);
    const prev = getMonth(prevMonth);

    function marginPercent(income: Prisma.Decimal, expense: Prisma.Decimal): string | null {
      if (income.eq(0)) return null;
      return income.minus(expense).div(income).times(100).toFixed(1);
    }

    // avgCheck helpers — use allRows data, positive income ops only
    function avgCheckForMonth(m: string): string | null {
      const rows = allRows.filter(
        (r) => r.date.toISOString().slice(0, 7) === m && r.type === "income" && toD(r.amount).gt(0),
      );
      if (rows.length === 0) return null;
      const sum = rows.reduce((s, r) => s.plus(toD(r.amount)), new Prisma.Decimal(0));
      return sum.div(rows.length).toFixed(0);
    }

    // Comparison
    const comparison: AnalyticsComparisonDto = {
      currentMonth: month,
      prevMonth,
      currentIncome: str(curr.income),
      currentExpense: str(curr.expense),
      prevIncome: str(prev.income),
      prevExpense: str(prev.expense),
      netCurrent: str(curr.income.minus(curr.expense)),
      netPrev: str(prev.income.minus(prev.expense)),
      marginCurrent: marginPercent(curr.income, curr.expense),
      marginPrev: marginPercent(prev.income, prev.expense),
      incomeGrowthPercent: growthPercent(curr.income, prev.income),
      expenseGrowthPercent: growthPercent(curr.expense, prev.expense),
      avgCheckCurrent: avgCheckForMonth(month),
      avgCheckPrev: avgCheckForMonth(prevMonth),
    };

    // Averages — filtered by optional avgFrom/avgTo range
    const avgEntries = Array.from(monthlyMap.entries()).filter(([m]) => {
      if (options?.avgFrom && m < options.avgFrom) return false;
      if (options?.avgTo && m > options.avgTo) return false;
      return true;
    });
    const avgMonths = avgEntries.map(([, v]) => v);
    const avgKeys = avgEntries.map(([m]) => m).sort();
    const n = avgMonths.length;
    const sumIncome = avgMonths.reduce((s, m) => s.plus(m.income), new Prisma.Decimal(0));
    const sumExpense = avgMonths.reduce((s, m) => s.plus(m.expense), new Prisma.Decimal(0));
    const avgIncome = n > 0 ? sumIncome.div(n) : new Prisma.Decimal(0);
    const avgExpense = n > 0 ? sumExpense.div(n) : new Prisma.Decimal(0);

    const averages: AnalyticsAveragesDto = {
      avgMonthlyIncome: str(avgIncome),
      avgMonthlyExpense: str(avgExpense),
      incomeVsAvgPercent: vsAvgPercent(curr.income, avgIncome),
      expenseVsAvgPercent: vsAvgPercent(curr.expense, avgExpense),
      monthsAnalyzed: n,
      avgPeriodFrom: avgKeys[0] ?? null,
      avgPeriodTo: avgKeys[avgKeys.length - 1] ?? null,
    };

    // Expense structure — base percentages on sum of positive-net categories only
    // (negative net = expense returns exceeded expenses for that category)
    const positiveExpenseTotal = expenseRows
      .filter((r) => toD(r.total).gt(0))
      .reduce((s, r) => s.plus(toD(r.total)), new Prisma.Decimal(0));
    const expenseStructure: AnalyticsExpenseItem[] = expenseRows.map((r) => ({
      categoryId: r.categoryId,
      name: r.name,
      amount: str(toD(r.total)),
      sharePercent: sharePercent(toD(r.total), positiveExpenseTotal),
    }));

    // Client concentration — same: base on positive-net clients only
    const positiveClientTotal = clientRows
      .filter((r) => toD(r.total).gt(0))
      .reduce((s, r) => s.plus(toD(r.total)), new Prisma.Decimal(0));
    const clientConcentration: AnalyticsClientItem[] = clientRows.map((r) => ({
      clientId: r.clientId,
      name: r.name,
      amount: str(toD(r.total)),
      sharePercent: sharePercent(toD(r.total), positiveClientTotal),
    }));

    // avgIncomePerClient — only income from operations that have a client assigned.
    // totalIncome (from clientRows) already sums amounts per client, so it excludes
    // income without a client and correctly nets out returns that specify a client.
    const totalClientsInMonth = clientRows.length;
    const incomeFromClients = clientRows.reduce(
      (s, r) => s.plus(toD(r.total)),
      new Prisma.Decimal(0),
    );
    const avgIncomePerClient =
      totalClientsInMonth > 0 && incomeFromClients.gt(0)
        ? incomeFromClients.div(totalClientsInMonth).toFixed(0)
        : null;

    // New clients: clients in current month not seen before range.from
    const priorSet = new Set(priorClientIds);
    const currentClientIds = clientRows.map((r) => r.clientId).filter((id): id is string => id !== null);
    const newClientsInMonth = currentClientIds.filter((id) => !priorSet.has(id)).length;
    const newClientSharePercent =
      totalClientsInMonth > 0
        ? ((newClientsInMonth / totalClientsInMonth) * 100).toFixed(1)
        : null;

    return {
      month,
      comparison,
      averages,
      expenseStructure,
      clientConcentration,
      avgIncomePerClient,
      newClientSharePercent,
      totalClientsInMonth,
      newClientsInMonth,
    };
  },

  async getClientMatrix(userId: string, month: string, numMonths = 6): Promise<ClientMatrixDto> {
    const months = buildMonthRange(month, numMonths);
    const fromDate = getMonthRange(months[0]).from;
    const toDate = getMonthRange(month).to;

    const [ormRows, oldClientIds] = await Promise.all([
      analyticsRepository.clientIncomeInRange(userId, fromDate, toDate),
      analyticsRepository.incomeClientIdsBefore(userId, fromDate),
    ]);

    // Extract month in JS the same way monthlyFlow does — avoids SQLite date format ambiguity
    const flatRows = ormRows.map((r) => ({
      clientId: r.clientId!,
      name: r.client!.name,
      month: r.date.toISOString().slice(0, 7),
      amount: toD(r.amount),
    }));

    return buildMatrixFromRows(months, flatRows, oldClientIds);
  },
};

