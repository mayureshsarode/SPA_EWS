import { httpError } from "../lib/http-error";
import { getDepartmentScope } from "./access.service";
import prisma from "../config/prisma";
import type { Thresholds } from "../lib/risk";
import { markPredictionsStale } from "./prediction-cache.service";

const DEFAULT_THRESHOLDS: Thresholds = { attendance_threshold: 75, marks_threshold: 60 };

/** The warning limits set by the admin. Used for every risk decision. */
export async function getThresholds(): Promise<Thresholds> {
  const configs = await prisma.systemConfig.findMany({
    where: { key: { in: Object.keys(DEFAULT_THRESHOLDS) } },
  });
  const thresholds = { ...DEFAULT_THRESHOLDS };
  for (const c of configs) {
    const value = Number(c.value);
    if (c.value !== "" && value >= 0 && value <= 100) thresholds[c.key as keyof Thresholds] = value;
  }
  return thresholds;
}

/**
 * Get all system config as a key-value map.
 */
export async function getConfig(): Promise<Record<string, string>> {
  const configs = await prisma.systemConfig.findMany();
  return Object.fromEntries(configs.map((c) => [c.key, c.value]));
}

/**
 * Upsert a single config key-value pair.
 */
export async function setConfigValue(key: string, value: string) {
  return prisma.systemConfig.upsert({
    where: { key },
    update: { value },
    create: { key, value },
  });
}

/**
 * Bulk-update multiple config keys.
 */
export async function setConfigBulk(
  entries: Record<string, string>,
  userId: string
) {
  if ((await getDepartmentScope(userId)) !== null) throw httpError(403, "Only a super admin can change college settings");
  const updates = Object.entries(entries).map(([key, value]) =>
    prisma.systemConfig.upsert({
      where: { key },
      update: { value: String(value) },
      create: { key, value: String(value) },
    })
  );

  await Promise.all(updates);
  await markPredictionsStale({}); // the limits decide the minimum risk level

  // Audit log
  await prisma.auditLog.create({
    data: {
      action: "CONFIG_UPDATED",
      entityType: "SystemConfig",
      entityId: "bulk",
      userId,
      details: JSON.stringify(entries),
    },
  });

  return { message: "Configuration updated successfully" };
}
