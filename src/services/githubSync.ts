import AsyncStorage from '@react-native-async-storage/async-storage';
import { STORAGE_KEYS } from '../utils/constants';
import { SyncSnapshot, emptySnapshot, mergeSnapshots } from '../utils/syncMerge';

export interface SyncConfig {
  repo: string; // owner/name of the private data repo
  token: string; // fine-grained token, contents read/write on that repo only
  path?: string;
}

const DEFAULT_PATH = 'logwell.json';
const PUSH_DEBOUNCE_MS = 2000;
const PULL_THROTTLE_MS = 15000;

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let syncing: Promise<boolean> | null = null;
let lastSyncAt = 0;

const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach(b => (bin += String.fromCharCode(b)));
  return btoa(bin);
};

const fromBase64 = (b64: string) => {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

export async function getSyncConfig(): Promise<SyncConfig | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.SYNC_CONFIG);
  return raw ? JSON.parse(raw) : null;
}

export async function saveSyncConfig(config: SyncConfig | null): Promise<void> {
  if (!config) {
    await AsyncStorage.removeItem(STORAGE_KEYS.SYNC_CONFIG);
    return;
  }
  await AsyncStorage.setItem(STORAGE_KEYS.SYNC_CONFIG, JSON.stringify(config));
}

export async function recordDeletedId(id: string): Promise<void> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.DELETED_IDS);
  const ids: string[] = raw ? JSON.parse(raw) : [];
  if (!ids.includes(id)) {
    ids.push(id);
    await AsyncStorage.setItem(STORAGE_KEYS.DELETED_IDS, JSON.stringify(ids));
  }
}

async function readLocal(): Promise<SyncSnapshot> {
  const [foods, recipes, logs, profile, deleted, plan] = await Promise.all([
    AsyncStorage.getItem(STORAGE_KEYS.FOODS),
    AsyncStorage.getItem(STORAGE_KEYS.RECIPES),
    AsyncStorage.getItem(STORAGE_KEYS.DAILY_LOGS),
    AsyncStorage.getItem(STORAGE_KEYS.USER_PROFILE),
    AsyncStorage.getItem(STORAGE_KEYS.DELETED_IDS),
    AsyncStorage.getItem(STORAGE_KEYS.MEAL_PLAN),
  ]);
  return {
    foods: foods ? JSON.parse(foods) : [],
    recipes: recipes ? JSON.parse(recipes) : [],
    dailyLogs: logs ? JSON.parse(logs) : [],
    userProfile: profile ? JSON.parse(profile) : null,
    mealPlan: plan ? JSON.parse(plan) : null,
    deletedIds: deleted ? JSON.parse(deleted) : [],
    updatedAt: new Date().toISOString(),
  };
}

async function writeLocal(s: SyncSnapshot): Promise<void> {
  await Promise.all([
    AsyncStorage.setItem(STORAGE_KEYS.FOODS, JSON.stringify(s.foods)),
    AsyncStorage.setItem(STORAGE_KEYS.RECIPES, JSON.stringify(s.recipes)),
    AsyncStorage.setItem(STORAGE_KEYS.DAILY_LOGS, JSON.stringify(s.dailyLogs)),
    AsyncStorage.setItem(STORAGE_KEYS.DELETED_IDS, JSON.stringify(s.deletedIds)),
    s.userProfile
      ? AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(s.userProfile))
      : Promise.resolve(),
    s.mealPlan
      ? AsyncStorage.setItem(STORAGE_KEYS.MEAL_PLAN, JSON.stringify(s.mealPlan))
      : Promise.resolve(),
  ]);
}

const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
});

const url = (c: SyncConfig) =>
  `https://api.github.com/repos/${c.repo}/contents/${c.path || DEFAULT_PATH}`;

async function fetchRemote(c: SyncConfig): Promise<{ snapshot: SyncSnapshot; sha?: string }> {
  const res = await fetch(url(c), { headers: headers(c.token), cache: 'no-store' });
  if (res.status === 404) return { snapshot: emptySnapshot() };
  if (!res.ok) throw new Error(`GitHub read failed (${res.status})`);
  const body = await res.json();
  return { snapshot: { ...emptySnapshot(), ...JSON.parse(fromBase64(body.content)) }, sha: body.sha };
}

async function putRemote(c: SyncConfig, snapshot: SyncSnapshot, sha?: string): Promise<boolean> {
  const res = await fetch(url(c), {
    method: 'PUT',
    headers: { ...headers(c.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'logwell sync',
      content: toBase64(JSON.stringify(snapshot, null, 1)),
      ...(sha ? { sha } : {}),
    }),
  });
  if (res.status === 409 || res.status === 422) return false; // someone else wrote first
  if (!res.ok) throw new Error(`GitHub write failed (${res.status})`);
  return true;
}

// Pull, merge with local, save locally, and push when the merge changed anything.
async function runSync(): Promise<boolean> {
  const config = await getSyncConfig();
  if (!config?.repo || !config.token) return false;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { snapshot: remote, sha } = await fetchRemote(config);
    const merged = mergeSnapshots(await readLocal(), remote);
    await writeLocal(merged);
    const same = JSON.stringify({ ...merged, updatedAt: '' }) === JSON.stringify({ ...remote, updatedAt: '' });
    if (same || (await putRemote(config, merged, sha))) {
      lastSyncAt = Date.now();
      return true;
    }
  }
  throw new Error('GitHub sync kept conflicting; try again');
}

export function syncNow(force = true): Promise<boolean> {
  if (!force && Date.now() - lastSyncAt < PULL_THROTTLE_MS) return Promise.resolve(false);
  if (!syncing) {
    syncing = runSync().finally(() => {
      syncing = null;
    });
  }
  return syncing;
}

export function scheduleSync(): void {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    syncNow().catch(e => console.warn('LogWell sync failed:', e?.message));
  }, PUSH_DEBOUNCE_MS);
}
