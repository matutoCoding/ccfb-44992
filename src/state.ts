/** 跨页面共享的当前选择(客户/配方等),localStorage 持久化 */
const KEY = 'skin-app-state';

export interface AppState {
  clientId: number | null;
  recipeId: number | null;
}

export const state: AppState = load();

function load(): AppState {
  try {
    return { clientId: null, recipeId: null, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { clientId: null, recipeId: null };
  }
}

export function saveState() {
  localStorage.setItem(KEY, JSON.stringify(state));
}
