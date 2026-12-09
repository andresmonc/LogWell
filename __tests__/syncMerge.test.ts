import { mergeSnapshots, emptySnapshot } from '../src/utils/syncMerge';

const entry = (id: string, calories: number, loggedAt = '2026-12-07T08:00:00Z') => ({
  id,
  quantity: 1,
  loggedAt,
  food: { id: `f_${id}`, nutritionPerServing: { calories, protein: 10, carbs: 0, fat: 0 } },
});

describe('mergeSnapshots', () => {
  it('unions entries added on both sides and recomputes totals', () => {
    const local = { ...emptySnapshot(), dailyLogs: [{ id: 'l', date: '2026-12-07', entries: [entry('a', 100)] }] };
    const remote = { ...emptySnapshot(), dailyLogs: [{ id: 'l', date: '2026-12-07', entries: [entry('b', 200)] }] };
    const merged = mergeSnapshots(local, remote);
    expect(merged.dailyLogs).toHaveLength(1);
    expect(merged.dailyLogs[0].entries.map((e: any) => e.id).sort()).toEqual(['a', 'b']);
    expect(merged.dailyLogs[0].totalNutrition.calories).toBe(300);
    expect(merged.dailyLogs[0].totalNutrition.protein).toBe(20);
  });

  it('drops tombstoned entries from either side', () => {
    const local = { ...emptySnapshot(), deletedIds: ['b'], dailyLogs: [{ id: 'l', date: '2026-12-07', entries: [entry('a', 100)] }] };
    const remote = { ...emptySnapshot(), dailyLogs: [{ id: 'l', date: '2026-12-07', entries: [entry('a', 100), entry('b', 200)] }] };
    const merged = mergeSnapshots(local, remote);
    expect(merged.dailyLogs[0].entries.map((e: any) => e.id)).toEqual(['a']);
    expect(merged.deletedIds).toContain('b');
  });

  it('prefers the newer food and the newer profile', () => {
    const local = {
      ...emptySnapshot(),
      foods: [{ id: 'x', name: 'old', updatedAt: '2026-12-01T00:00:00Z' }],
      userProfile: { id: 'p', updatedAt: '2026-12-01T00:00:00Z', name: 'old' },
    };
    const remote = {
      ...emptySnapshot(),
      foods: [{ id: 'x', name: 'new', updatedAt: '2026-12-05T00:00:00Z' }],
      userProfile: { id: 'p', updatedAt: '2026-12-05T00:00:00Z', name: 'new' },
    };
    const merged = mergeSnapshots(local, remote);
    expect(merged.foods[0].name).toBe('new');
    expect(merged.userProfile.name).toBe('new');
  });

  it('works when remote is empty', () => {
    const local = { ...emptySnapshot(), foods: [{ id: 'x', name: 'a' }] };
    expect(mergeSnapshots(local, emptySnapshot()).foods).toHaveLength(1);
  });

  it('keeps the newer meal plan', () => {
    const local = { ...emptySnapshot(), mealPlan: { id: 'm', updatedAt: '2026-12-01T00:00:00Z', items: [] } };
    const remote = { ...emptySnapshot(), mealPlan: { id: 'm', updatedAt: '2026-12-08T00:00:00Z', items: [{ id: 'i' }] } };
    expect(mergeSnapshots(local, remote).mealPlan.items).toHaveLength(1);
    expect(mergeSnapshots(remote, local).mealPlan.items).toHaveLength(1);
  });
});
