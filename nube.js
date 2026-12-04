// Conexión con Supabase. Si config.js está vacío, la tienda funciona en modo local.
if (SUPABASE_URL && SUPABASE_KEY) {
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
let admin = false;
const ok = r => { if (r.error) { toast('Error: ' + r.error.message); throw r.error; } return r.data; };
async function subir(bucket, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const path = crypto.randomUUID() + '.' + blob.type.split('/')[1];
  ok(await sb.storage.from(bucket).upload(path, blob, { contentType: blob.type }));
  return bucket === 'catalogo' ? sb.storage.from(bucket).getPublicUrl(path).data.publicUrl : path;
}
async function traer() {
  const { mockups, ...cfg } = ok(await sb.from('config').select().single());
  S.cfg = cfg; S.mockups = mockups;
  S.products = ok(await sb.from('productos').select().order('creado', { ascending: false }));
  S.designs = ok(await sb.from('disenos').select().order('creado'));
  S.cart = S.cart.filter(i => i.art || S.products.some(p => p.id === i.pid));
  admin = ok(await sb.rpc('es_admin')); S.orders = [];
  if (!admin) return;
  const l = ok(await sb.from('pedidos').select('*, items_pedido(*)').order('id', { ascending: false }));
  const firmar = async p => p ? (await sb.storage.from('pedidos').createSignedUrl(p, 3600)).data?.signedUrl : '';
  S.orders = await Promise.all(l.map(async o => ({ id: o.id, date: new Date(o.creado).toLocaleString('es-AR'), n: o.nombre, t: o.telefono, e: o.entrega, a: o.aclaraciones, total: o.total, st: o.estado,
    items: await Promise.all(o.items_pedido.map(async i => ({ name: i.nombre, det: i.detalle, price: i.precio, q: i.cantidad, img: await firmar(i.vista), art: await firmar(i.arte) }))) })));
}
const refrescar = async () => { await traer(); save(); render(); };
const local = load;
load = async () => { await local(); try { await traer(); } catch (e) { console.error(e); toast('No se pudo conectar con la base de datos'); } };

let enviando = false;
order = async e => {
  e.preventDefault(); if (enviando) return; enviando = true;
  try {
    const f = Object.fromEntries(new FormData(e.target));
    const items = [];
    for (const i of S.cart) items.push(i.art
      ? { q: i.q, detalle: i.det, vista: await subir('pedidos', i.img), arte: await subir('pedidos', i.art) }
      : { q: i.q, detalle: i.det, producto_id: i.pid });
    const id = ok(await sb.rpc('crear_pedido', { p_nombre: f.n, p_telefono: f.t, p_entrega: f.e, p_aclaraciones: f.a, p_items: items }));
    wa = `https://wa.me/${S.cfg.wa.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola, hice el pedido #${id} a nombre de ${f.n}`)}`;
    S.cart = []; await refrescar();
  } finally { enviando = false; }
};

const panelBase = panel;
panel = () => {
  if (!admin) { $('#app').innerHTML = '<form class="card" onsubmit="entrar(event)"><h2>Ingreso al panel</h2>Email<input name="email" type="email" required>Contraseña<input name="password" type="password" required><button class="p">Ingresar</button></form>'; return; }
  panelBase();
  $('#bk')?.parentElement.remove();
  $('#app').insertAdjacentHTML('beforeend', '<p><button onclick="refrescar()">Actualizar</button> <button onclick="salir()">Cerrar sesión</button></p>');
};
window.entrar = async e => { e.preventDefault(); ok(await sb.auth.signInWithPassword(Object.fromEntries(new FormData(e.target)))); await refrescar(); if (!admin) toast('Este usuario no es administrador'); };
window.salir = async () => { await sb.auth.signOut(); await refrescar(); };
window.refrescar = refrescar;

saveProd = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  const p = { name: f.get('name'), cat: f.get('cat'), price: +f.get('price'), desc: f.get('desc') };
  if (f.get('file').size) { const d = await readImg(f.get('file')); if (d) p.img = await subir('catalogo', d); }
  ok(await (edit ? sb.from('productos').update(p).eq('id', edit) : sb.from('productos').insert(p)));
  edit = null; await refrescar(); toast('Producto guardado');
};
addDesigns = async l => { for (const f of l) { const d = await readImg(f); if (d) ok(await sb.from('disenos').insert({ name: f.name.replace(/\.\w+$/, ''), img: await subir('catalogo', d) })); } await refrescar(); };
del = async (b, k, id) => { if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = '¿Seguro?'; return; } ok(await sb.from(k === 'products' ? 'productos' : 'disenos').delete().eq('id', id)); await refrescar(); };
saveCfg = async e => { e.preventDefault(); const c = Object.fromEntries(new FormData(e.target)); c.base = +c.base; ok(await sb.from('config').update(c).eq('id', 1)); await refrescar(); toast('Ajustes guardados'); };
setMockup = async (color, file) => { const d = await readImg(file); if (!d) return; ok(await sb.from('config').update({ mockups: { ...S.mockups, [color]: await subir('catalogo', d) } }).eq('id', 1)); await refrescar(); };
setStatus = async (n, st) => { ok(await sb.from('pedidos').update({ estado: st }).eq('id', S.orders[n].id)); await refrescar(); };
}
