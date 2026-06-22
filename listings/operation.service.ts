import { prisma } from "@/lib/prisma";
import type { OperationFormValues } from "@/lib/validation/operation";
import { categoryRepository } from "@/server/repositories/category.repository";
import { clientRepository } from "@/server/repositories/client.repository";
import { operationRepository } from "@/server/repositories/operation.repository";
import { userRepository } from "@/server/repositories/user.repository";
import { todayUtc } from "@/lib/date-utils";

interface OperationFilters {
  month?: string;
  categoryId?: string;
  clientId?: string;
}

function getMonthRange(month?: string) {
  if (!month) return {};
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber) return {};
  return {
    dateFrom: new Date(Date.UTC(year, monthNumber - 1, 1)),
    dateTo: new Date(Date.UTC(year, monthNumber, 1)),
  };
}

async function validateReferences(userId: string, data: OperationFormValues) {
  const [category, client] = await Promise.all([
    categoryRepository.findById(data.categoryId, userId),
    data.clientId ? clientRepository.findById(data.clientId, userId) : Promise.resolve(null),
  ]);
  if (!category) throw new Error("Категория не найдена.");
  if (category.type !== data.type) throw new Error("Тип категории должен совпадать с типом операции.");
  if (data.clientId && !client) throw new Error("Клиент не найден.");
}

function withPlanned<T extends { date: Date }>(op: T, today: Date): T & { isPlanned: boolean } {
  return { ...op, isPlanned: op.date > today };
}

async function computeOverLimitIds(userId: string, yearlyLimit: number): Promise<Set<string>> {
  if (yearlyLimit <= 0) return new Set();
  const currentYear = new Date().getUTCFullYear();
  const yearFrom = new Date(Date.UTC(currentYear, 0, 1));
  const yearTo = new Date(Date.UTC(currentYear + 1, 0, 1));

  const yearOps = await operationRepository.listYearIncomeForLimit(userId, yearFrom, yearTo);
  const overLimitIds = new Set<string>();
  let running = 0;
  for (const op of yearOps) {
    running += Number(op.amount);
    if (running > yearlyLimit) {
      overLimitIds.add(op.id);
    }
  }
  return overLimitIds;
}

export const operationService = {
  async list(userId: string, filters: OperationFilters) {
    const [operations, user] = await Promise.all([
      operationRepository.listByUser(userId, {
        ...getMonthRange(filters.month),
        categoryId: filters.categoryId || undefined,
        clientId: filters.clientId || undefined,
      }),
      userRepository.findById(userId),
    ]);

    const today = todayUtc();
    const yearlyLimit = user ? Number(user.yearlyLimit) : 2400000;
    const overLimitIds = await computeOverLimitIds(userId, yearlyLimit);

    return operations.map((op) => ({
      ...withPlanned(op, today),
      isOverYearlyLimit: overLimitIds.has(op.id),
    }));
  },

  async create(userId: string, data: OperationFormValues) {
    await validateReferences(userId, data);
    const op = await operationRepository.create({
      userId,
      type: data.type,
      amount: data.amount,
      date: new Date(`${data.date}T00:00:00.000Z`),
      categoryId: data.categoryId,
      clientId: data.clientId || null,
      description: data.description || null,
    });
    const today = todayUtc();
    return { ...withPlanned(op, today), isOverYearlyLimit: false };
  },

  async update(id: string, userId: string, data: OperationFormValues) {
    await validateReferences(userId, data);
    const op = await operationRepository.update(id, userId, {
      type: data.type,
      amount: data.amount,
      date: new Date(`${data.date}T00:00:00.000Z`),
      categoryId: data.categoryId,
      clientId: data.clientId || null,
      description: data.description || null,
    });
    if (!op) return op;
    const today = todayUtc();
    return { ...withPlanned(op, today), isOverYearlyLimit: false };
  },

  async delete(id: string, userId: string) {
    // If deleting a tax-payment-linked operation, also remove the TaxPayment record
    const op = await operationRepository.findById(id, userId);
    if (op?.taxPaymentId) {
      await prisma.$transaction(async (tx) => {
        await tx.operation.deleteMany({ where: { id, userId } });
        await tx.taxPayment.deleteMany({ where: { id: op.taxPaymentId!, userId } });
      });
    } else {
      await operationRepository.delete(id, userId);
    }
  },

  async activateNow(id: string, userId: string) {
    const op = await operationRepository.activateNow(id, userId, todayUtc());
    if (!op) return op;
    const today = todayUtc();
    return { ...withPlanned(op, today), isOverYearlyLimit: false };
  },
};
