export interface SyncSnapshot {
  foods: any[];
  recipes: any[];
  dailyLogs: any[];
  userProfile: any | null;
  mealPlan: any | null;
  deletedIds: string[];
  updatedAt: string;
}

export const emptySnapshot = (): SyncSnapshot => ({
  foods: [],
  recipes: [],
  dailyLogs: [],
  userProfile: null,
  mealPlan: null,
  deletedIds: [],
  updatedAt: new Date(0).toISOString(),
});

const time = (v: any): number => (v ? new Date(v).getTime() || 0 : 0);

// Newest updatedAt wins; items without timestamps prefer the remote copy.
function mergeById(local: any[], remote: any[], deleted: Set<string>): any[] {
  const byId = new Map<string, any>();
  for (const item of remote) {
    if (!deleted.has(item.id)) byId.set(item.id, item);
  }
  for (const item of local) {
    if (deleted.has(item.id)) continue;
    const existing = byId.get(item.id);
    if (!existing || time(item.updatedAt) > time(existing.updatedAt)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
}

function totalOf(entries: any[]) {
  const total = { calories: 0, protein: 0, carbs: 0, fat: 0 } as Record<string, number>;
  for (const e of entries) {
    const n = e.food?.nutritionPerServing || {};
    const q = e.quantity ?? 1;
    for (const k of Object.keys(total)) total[k] += (n[k] || 0) * q;
  }
  return total;
}

function mergeDailyLogs(local: any[], remote: any[], deleted: Set<string>): any[] {
  const byDate = new Map<string, any>();
  for (const log of [...remote, ...local]) {
    const prev = byDate.get(log.date);
    const entries = new Map<string, any>();
    for (const e of [...(prev?.entries || []), ...(log.entries || [])]) {
      if (!deleted.has(e.id)) entries.set(e.id, e);
    }
    const merged = {
      ...prev,
      ...log,
      entries: Array.from(entries.values()).sort((a, b) => time(a.loggedAt) - time(b.loggedAt)),
    };
    merged.totalNutrition = totalOf(merged.entries);
    byDate.set(log.date, merged);
  }
  return Array.from(byDate.values());
}

export function mergeSnapshots(local: SyncSnapshot, remote: SyncSnapshot): SyncSnapshot {
  const deletedIds = Array.from(new Set([...(local.deletedIds || []), ...(remote.deletedIds || [])]));
  const deleted = new Set(deletedIds);
  const profile =
    time(local.userProfile?.updatedAt) >= time(remote.userProfile?.updatedAt)
      ? local.userProfile || remote.userProfile
      : remote.userProfile;
  const mealPlan =
    time(local.mealPlan?.updatedAt) >= time(remote.mealPlan?.updatedAt)
      ? local.mealPlan || remote.mealPlan
      : remote.mealPlan;
  return {
    foods: mergeById(local.foods || [], remote.foods || [], deleted),
    recipes: mergeById(local.recipes || [], remote.recipes || [], deleted),
    dailyLogs: mergeDailyLogs(local.dailyLogs || [], remote.dailyLogs || [], deleted),
    userProfile: profile ?? null,
    mealPlan: mealPlan ?? null,
    deletedIds,
    updatedAt: new Date().toISOString(),
  };
}
