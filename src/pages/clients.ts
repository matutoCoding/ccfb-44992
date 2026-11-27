/** 页面 1:客户档案 */
import { db, stores, ClientRecord, PhotoRecord, SampleRecord } from '../data/db';
import { state, saveState } from '../state';
import { el } from '../ui/ui';

export async function pageClients(root: HTMLElement) {
  root.replaceChildren();
  root.append(el('h2', {}, ['客户档案']));

  const clients = await db.all<ClientRecord>(stores.clients);
  const photos = await db.all<PhotoRecord>(stores.photos);
  const samples = await db.all<SampleRecord>(stores.samples);

  // 新增表单
  const nameIn = el('input', { placeholder: '客户姓名', required: '' });
  const sideSel = el('select', {}, [
    el('option', { value: '右手' }, ['右手']),
    el('option', { value: '左手' }, ['左手']),
  ]);
  const noteIn = el('input', { placeholder: '备注(缺如部位、修复方式…)', style: 'width:260px' });
  const addBtn = el('button', { class: 'primary' }, ['新增客户']);
  addBtn.onclick = async () => {
    if (!nameIn.value.trim()) return alert('请填姓名');
    await db.put(stores.clients, {
      name: nameIn.value.trim(),
      side: sideSel.value as '左手' | '右手',
      note: noteIn.value.trim(),
      createdAt: new Date().toISOString(),
    });
    pageClients(root);
  };
  root.append(el('div', { class: 'card row' }, [nameIn, sideSel, noteIn, addBtn]));

  // 列表
  const table = el('table', { class: 'grid' });
  table.append(el('tr', {}, [
    el('th', {}, ['']), el('th', {}, ['姓名']), el('th', {}, ['侧别']),
    el('th', {}, ['备注']), el('th', {}, ['照片']), el('th', {}, ['采样点']),
    el('th', {}, ['建档时间']), el('th', {}, ['操作']),
  ]));
  for (const c of clients.sort((a, b) => (b.id ?? 0) - (a.id ?? 0))) {
    const nPhotos = photos.filter((p) => p.clientId === c.id).length;
    const nSamples = samples.filter((s) => s.clientId === c.id).length;
    const isCur = state.clientId === c.id;
    const pick = el('button', {}, [isCur ? '✓ 当前客户' : '设为当前']);
    pick.onclick = () => { state.clientId = c.id!; saveState(); pageClients(root); };
    const del = el('button', { class: 'danger' }, ['删除']);
    del.onclick = async () => {
      if (!confirm(`删除客户 ${c.name} 及其照片/采样?`)) return;
      for (const p of photos.filter((p) => p.clientId === c.id)) await db.del(stores.photos, p.id!);
      for (const s of samples.filter((s) => s.clientId === c.id)) await db.del(stores.samples, s.id!);
      await db.del(stores.clients, c.id!);
      if (state.clientId === c.id) { state.clientId = null; saveState(); }
      pageClients(root);
    };
    table.append(el('tr', { class: isCur ? 'current' : '' }, [
      el('td', {}, [pick]),
      el('td', {}, [c.name]),
      el('td', {}, [c.side]),
      el('td', {}, [c.note]),
      el('td', {}, [String(nPhotos)]),
      el('td', {}, [String(nSamples)]),
      el('td', {}, [new Date(c.createdAt).toLocaleDateString()]),
      el('td', {}, [del]),
    ]));
  }
  root.append(el('div', { class: 'card' }, [table]));
  root.append(el('p', { class: 'hint' }, [
    '提示:客户照片、肤色采样、配方和订单都挂在"当前客户"下。先到「肤色采样」页导入健侧手照片。',
  ]));
}
