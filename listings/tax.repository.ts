import { prisma } from "@/lib/prisma";

export const taxRepository = {
  getIncomeOperationsWithClient(userId: string, from: Date, to: Date) {
    return prisma.operation.findMany({
      where: {
        userId,
        type: "income",
        isAdjustment: false,
        date: { gte: from, lt: to },
      },
      select: {
        id: true,
        amount: true,
        date: true,
        client: { select: { type: true } },
      },
      orderBy: { date: "asc" },
    });
  },

  getYearIncomeTotal(userId: string, from: Date, to: Date) {
    return prisma.operation.aggregate({
      where: {
        userId,
        type: "income",
        isAdjustment: false,
        date: { gte: from, lt: to },
      },
      _sum: { amount: true },
    });
  },

  getAllIncomeOperationsWithClient(userId: string) {
    return prisma.operation.findMany({
      where: { userId, type: "income", isAdjustment: false },
      select: {
        id: true,
        amount: true,
        date: true,
        client: { select: { type: true } },
      },
      orderBy: { date: "asc" },
    });
  },

  getTaxPayments(userId: string) {
    return prisma.taxPayment.findMany({
      where: { userId },
      orderBy: { month: "desc" },
    });
  },

  findTaxPayment(userId: string, id: string) {
    return prisma.taxPayment.findFirst({ where: { id, userId } });
  },

  createTaxPayment(userId: string, month: string, amount: string, note?: string) {
    return prisma.taxPayment.create({
      data: { userId, month, amount, note: note ?? null },
    });
  },

  deleteTaxPayment(id: string, userId: string) {
    return prisma.taxPayment.delete({ where: { id, userId } });
  },
};
