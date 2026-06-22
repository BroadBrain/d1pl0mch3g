import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

const operationInclude = {
  category: true,
  client: true,
} satisfies Prisma.OperationInclude;

export const operationRepository = {
  listByUser(
    userId: string,
    filters?: {
      dateFrom?: Date;
      dateTo?: Date;
      categoryId?: string;
      clientId?: string;
    },
  ) {
    return prisma.operation.findMany({
      where: {
        userId,
        categoryId: filters?.categoryId,
        clientId: filters?.clientId,
        date:
          filters?.dateFrom || filters?.dateTo
            ? {
                gte: filters?.dateFrom,
                lt: filters?.dateTo,
              }
            : undefined,
      },
      include: operationInclude,
      orderBy: [{ date: "desc" }, { updatedAt: "desc" }],
    });
  },

  findById(id: string, userId: string) {
    return prisma.operation.findFirst({
      where: { id, userId },
      include: operationInclude,
    });
  },

  create(data: Prisma.OperationUncheckedCreateInput) {
    return prisma.operation.create({
      data,
      include: operationInclude,
    });
  },

  update(id: string, userId: string, data: Prisma.OperationUncheckedUpdateInput) {
    return prisma.$transaction(async (tx) => {
      await tx.operation.updateMany({ where: { id, userId }, data });
      return tx.operation.findFirst({ where: { id, userId }, include: operationInclude });
    });
  },

  delete(id: string, userId: string) {
    return prisma.operation.deleteMany({ where: { id, userId } });
  },

  activateNow(id: string, userId: string, date: Date) {
    return prisma.$transaction(async (tx) => {
      await tx.operation.updateMany({ where: { id, userId }, data: { date } });
      return tx.operation.findFirst({ where: { id, userId }, include: operationInclude });
    });
  },

  listYearIncomeForLimit(userId: string, from: Date, to: Date) {
    return prisma.operation.findMany({
      where: {
        userId,
        type: "income",
        isAdjustment: false,
        date: { gte: from, lt: to },
      },
      select: { id: true, amount: true, date: true },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    });
  },

  sumByType(userId: string) {
    return prisma.operation.groupBy({
      by: ["type"],
      where: { userId },
      _sum: { amount: true },
    });
  },
};
