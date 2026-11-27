/** 页面 6:订单(配方 → 车间 → 成品验收对比 → 导出) */
import {
  db, stores, ClientRecord, RecipeRecord, OrderRecord, PigmentRecord, PhotoRecord,
} from '../data/db';
import { state } from '../state';
import { el, fmt, fmtLab, swatch, deltaEBadge } from '../ui/ui';
import { srgb255ToLab, rgbToCss, Lab } from '../color/convert';
import { deltaE2000, deltaEGrade } from '../color/deltaE';
import { sampleAt } from '../photo/calibrate';

const STATUS: OrderRecord['status'][] = ['待配色', '已配色', '制作中', '待验收', '已完成'];

export async function pageOrders(root: HTMLElement) {
  root.replaceChildren();
  root.append(el('h2', {}, ['订单']));

  const clients = await db.all<ClientRecord>(stores.clients);
  const recipes = await db.all<RecipeRecord>(stores.recipes);
  const orders = (await db.all<OrderRecord>(stores.orders)).sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
  const pigments = await db.all<PigmentRecord>(stores.pigments);
  const photos = await db.all<PhotoRecord>(stores.photos);

  // ---- 新建订单 ----
  const clientSel = el('select', {}, clients.map((c) =>
    el('option', { value: String(c.id) }, [`${c.name}(${c.side})`])
  ));
  if (state.clientId) clientSel.value = String(state.clientId);
  const recipeSel = el('select');
  function refreshRecipeOptions() {
    const cid = Number(clientSel.value);
    const rs = recipes.filter((r) => r.clientId === cid);
    recipeSel.replaceChildren(...(rs.length
      ? rs.map((r) => el('option', { value: String(r.id) }, [`#${r.id} ${r.name}(ΔE ${fmt(r.d65DeltaE, 2)})`]))
      : [el('option', { value: '' }, ['该客户还没有配方'])]));
    if (rs.some((r) => r.id === state.recipeId)) recipeSel.value = String(state.recipeId);
  }
  clientSel.onchange = refreshRecipeOptions;
  refreshRecipeOptions();

  const noteIn = el('input', { placeholder: '订单备注(部位、数量、交期…)', style: 'width:240px' });
  const createBtn = el('button', { class: 'primary' }, ['开订单']);
  createBtn.onclick = async () => {
    if (!recipeSel.value) return alert('该客户还没有配方,先去「色浆配方」页求解。');
    const orderNo = 'SO-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') +
      '-' + String(orders.length + 1).padStart(3, '0');
    await db.put(stores.orders, {
      orderNo, clientId: Number(clientSel.value), recipeId: Number(recipeSel.value),
      status: '已配色', note: noteIn.value.trim(), createdAt: new Date().toISOString(),
    });
    pageOrders(root);
  };
  root.append(el('div', { class: 'card row' }, [
    el('label', {}, ['客户']), clientSel, el('label', {}, ['配方']), recipeSel, noteIn, createBtn,
  ]));

  // ---- 订单列表 ----
  for (const o of orders) {
    const client = clients.find((c) => c.id === o.clientId);
    const recipe = recipes.find((r) => r.id === o.recipeId);
    if (!recipe) continue;

    const statusSel = el('select', {}, STATUS.map((s) =>
      el('option', { value: s, selected: s === o.status ? '' : undefined as any }, [s])
    ));
    statusSel.value = o.status;
    statusSel.onchange = async () => {
      o.status = statusSel.value as OrderRecord['status'];
      await db.put(stores.orders, o);
    };

    // 配方明细
    const gramsLines = recipe.gramsPer100g.map((g) => {
      const p = pigments.find((pp) => pp.id === g.id);
      return `${p?.code ?? g.id} ${p?.name ?? ''}: ${fmt(g.grams, 3)} g`;
    });

    // 成品验收
    const verifyWrap = el('div');
    const fileIn = el('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    const uploadBtn = el('button', {}, [o.productPhotoUrl ? '重传成品照片' : '上传成品照片']);
    uploadBtn.onclick = () => fileIn.click();
    fileIn.onchange = async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      o.productPhotoUrl = await new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.readAsDataURL(f);
      });
      await db.put(stores.orders, o);
      pageOrders(root);
    };

    if (o.productPhotoUrl) {
      const pCanvas = el('canvas', { class: 'photo-canvas', style: 'max-width:340px' });
      const hint = el('div', { class: 'hint' }, ['点击成品照片上的皮肤区域,实测 Lab 并与目标对比。']);
      const resultLine = el('div');
      const img = new Image();
      img.onload = () => {
        pCanvas.width = img.naturalWidth;
        pCanvas.height = img.naturalHeight;
        const ctx = pCanvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, pCanvas.width, pCanvas.height);
        pCanvas.onclick = (ev) => {
          const rect = pCanvas.getBoundingClientRect();
          const nx = (ev.clientX - rect.left) / rect.width;
          const ny = (ev.clientY - rect.top) / rect.height;
          const rgb = sampleAt(data, nx, ny);
          const lab: Lab = srgb255ToLab(rgb[0], rgb[1], rgb[2]);
          const de = deltaE2000(lab, recipe.targetLab);
          o.productLab = lab;
          o.productDeltaE = de;
          db.put(stores.orders, o);
          ctx.drawImage(img, 0, 0);
          ctx.strokeStyle = '#0ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(nx * pCanvas.width, ny * pCanvas.height, 10, 0, Math.PI * 2);
          ctx.stroke();
          resultLine.replaceChildren(
            swatch(rgbToCss([rgb[0] / 255, rgb[1] / 255, rgb[2] / 255]), '成品实测', 40),
            el('span', {}, [` ${fmtLab(lab)}  `]),
            deltaEBadge(de),
            el('span', { class: 'hint' }, [` ${deltaEGrade(de)}`]),
          );
        };
      };
      img.src = o.productPhotoUrl;
      verifyWrap.append(pCanvas, hint, el('div', { class: 'row' }, [resultLine]));
      if (o.productLab && o.productDeltaE !== undefined) {
        resultLine.replaceChildren(
          el('span', {}, [`成品实测 ${fmtLab(o.productLab)}  `]),
          deltaEBadge(o.productDeltaE),
          el('span', { class: 'hint' }, [` ${deltaEGrade(o.productDeltaE)}`]),
        );
      }
    }

    // 导出车间单
    const exportBtn = el('button', {}, ['导出车间单 (JSON)']);
    exportBtn.onclick = () => {
      const refPhotos = photos.filter((p) => p.clientId === o.clientId);
      const sheet = {
        订单号: o.orderNo,
        客户: client?.name, 侧别: client?.side,
        状态: o.status, 备注: o.note,
        目标Lab_D65: recipe.targetLab,
        配方: {
          色浆总量占基胶百分比: recipe.totalPigmentPct,
          每100g基胶: recipe.gramsPer100g.map((g) => ({
            代号: pigments.find((p) => p.id === g.id)?.code,
            名称: pigments.find((p) => p.id === g.id)?.name,
            克数: Number(g.grams.toFixed(3)),
          })),
        },
        分层方案: recipe.stack ?? null,
        色差报告: {
          D65_ΔE00: Number(recipe.d65DeltaE.toFixed(2)),
          各光源: recipe.perIlluminant,
          同色异谱指数: Number(recipe.metamerismIndex.toFixed(2)),
          成品实测: o.productLab ? { lab: o.productLab, ΔE00: Number(o.productDeltaE!.toFixed(2)) } : null,
        },
        参考照片: refPhotos.map((p) => ({ 名称: p.name, dataUrl: p.dataUrl })),
        成品照片: o.productPhotoUrl ?? null,
        开立时间: o.createdAt,
      };
      const blob = new Blob([JSON.stringify(sheet, null, 2)], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: `${o.orderNo}.json` });
      a.click();
      URL.revokeObjectURL(a.href);
    };

    const delBtn = el('button', { class: 'danger' }, ['删除']);
    delBtn.onclick = async () => {
      if (!confirm(`删除订单 ${o.orderNo}?`)) return;
      await db.del(stores.orders, o.id!);
      pageOrders(root);
    };

    root.append(el('div', { class: 'card' }, [
      el('div', { class: 'row' }, [
        el('strong', {}, [`${o.orderNo}`]),
        el('span', {}, [`${client?.name ?? '?'} · ${client?.side ?? ''}`]),
        el('span', { class: 'hint' }, [o.note]),
        statusSel, exportBtn, delBtn,
      ]),
      el('div', { class: 'row' }, [
        el('div', {}, [
          el('div', {}, [`目标:${fmtLab(recipe.targetLab)}`]),
          el('div', {}, [`D65 配方:${fmtLab(recipe.d65Lab)} `]),
          deltaEBadge(recipe.d65DeltaE),
        ]),
        el('div', { class: 'hint' }, gramsLines.map((line) => el('div', {}, [line]))),
      ]),
      el('div', { class: 'row' }, [uploadBtn, fileIn]),
      verifyWrap,
    ]));
  }

  if (orders.length === 0) {
    root.append(el('p', { class: 'hint' }, ['还没有订单。选好客户和配方后点「开订单」。']));
  }
}
