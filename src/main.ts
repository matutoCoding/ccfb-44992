/** 入口:初始化 DB、灌测试数据、hash 路由 */
import { seedIfEmpty } from './data/seed';
import { pageClients } from './pages/clients';
import { pageSampling } from './pages/sampling';
import { pagePigments } from './pages/pigments';
import { pageLayers } from './pages/layers';
import { pageLights } from './pages/lights';
import { pageOrders } from './pages/orders';

const PAGES: { hash: string; name: string; render: (root: HTMLElement) => Promise<void> }[] = [
  { hash: 'clients', name: '客户档案', render: pageClients },
  { hash: 'sampling', name: '肤色采样', render: pageSampling },
  { hash: 'pigments', name: '色浆配方', render: pagePigments },
  { hash: 'layers', name: '分层上色', render: pageLayers },
  { hash: 'lights', name: '光源对比', render: pageLights },
  { hash: 'orders', name: '订单', render: pageOrders },
];

async function route() {
  const hash = location.hash.replace('#/', '') || 'clients';
  const page = PAGES.find((p) => p.hash === hash) ?? PAGES[0];
  document.querySelectorAll('nav a').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('href') === `#/${page.hash}`);
  });
  const root = document.getElementById('app')!;
  try {
    await page.render(root);
  } catch (e) {
    root.replaceChildren();
    const pre = document.createElement('pre');
    pre.className = 'bad-text';
    pre.textContent = String(e instanceof Error ? e.stack : e);
    root.append(pre);
  }
}

async function main() {
  const nav = document.getElementById('nav')!;
  for (const p of PAGES) {
    const a = document.createElement('a');
    a.href = `#/${p.hash}`;
    a.textContent = p.name;
    nav.append(a);
  }
  const seeded = await seedIfEmpty();
  if (seeded) {
    const tip = document.createElement('div');
    tip.className = 'seed-tip';
    tip.textContent = '已生成演示数据:3 位客户(浅/中/深肤色)、带色卡手部照片、8 种色浆、预采样肤色点。';
    document.getElementById('app')!.before(tip);
    setTimeout(() => tip.remove(), 8000);
  }
  window.addEventListener('hashchange', route);
  await route();
}

main();
