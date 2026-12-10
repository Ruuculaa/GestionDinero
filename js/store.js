// Capa de datos: dos implementaciones con la misma interfaz.
//   LocalStore    → guarda en localStorage (solo este navegador)
//   SupabaseStore → guarda en la base de datos gratuita de Supabase (PostgreSQL)

const LS_KEY = "gestiondinero.movimientos.v1";
const CAMPOS = ["tipo", "importe", "categoria", "descripcion", "fecha"];

function limpiar(m) {
  const out = {};
  for (const k of CAMPOS) if (m[k] !== undefined) out[k] = m[k];
  return out;
}

export class LocalStore {
  mode = "local";

  async init() {
    return { needsLogin: false };
  }

  _read() {
    try {
      return JSON.parse(localStorage.getItem(LS_KEY)) || [];
    } catch {
      return [];
    }
  }

  _write(items) {
    localStorage.setItem(LS_KEY, JSON.stringify(items));
  }

  async list() {
    return this._read();
  }

  async add(m) {
    const items = this._read();
    const item = { ...limpiar(m), id: crypto.randomUUID(), creado_en: new Date().toISOString() };
    items.push(item);
    this._write(items);
    return item;
  }

  async bulkAdd(list) {
    const items = this._read();
    for (const m of list) {
      items.push({ ...limpiar(m), id: crypto.randomUUID(), creado_en: new Date().toISOString() });
    }
    this._write(items);
  }

  async update(id, m) {
    const items = this._read();
    const i = items.findIndex((x) => x.id === id);
    if (i < 0) throw new Error("Movimiento no encontrado");
    items[i] = { ...items[i], ...limpiar(m) };
    this._write(items);
    return items[i];
  }

  async remove(id) {
    this._write(this._read().filter((x) => x.id !== id));
  }
}

export class SupabaseStore {
  mode = "supabase";

  constructor(url, key) {
    this.url = url;
    this.key = key;
  }

  async init() {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    this.client = createClient(this.url, this.key);
    const { data } = await this.client.auth.getSession();
    this.user = data.session?.user ?? null;
    return { needsLogin: !this.user };
  }

  async login(email, password) {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    this.user = data.user;
  }

  async logout() {
    await this.client.auth.signOut();
    this.user = null;
  }

  async list() {
    // Supabase devuelve como máximo 1000 filas por petición: paginamos.
    const PAGE = 1000;
    let all = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from("movimientos")
        .select("*")
        .order("fecha", { ascending: false })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      all = all.concat(data);
      if (data.length < PAGE) break;
    }
    return all.map((r) => ({ ...r, importe: Number(r.importe) }));
  }

  async add(m) {
    const { data, error } = await this.client.from("movimientos").insert(limpiar(m)).select().single();
    if (error) throw error;
    return { ...data, importe: Number(data.importe) };
  }

  async bulkAdd(list) {
    const { error } = await this.client.from("movimientos").insert(list.map(limpiar));
    if (error) throw error;
  }

  async update(id, m) {
    const { data, error } = await this.client
      .from("movimientos")
      .update(limpiar(m))
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return { ...data, importe: Number(data.importe) };
  }

  async remove(id) {
    const { error } = await this.client.from("movimientos").delete().eq("id", id);
    if (error) throw error;
  }
}

export function crearStore(config) {
  if (config.SUPABASE_URL && config.SUPABASE_ANON_KEY) {
    return new SupabaseStore(config.SUPABASE_URL, config.SUPABASE_ANON_KEY);
  }
  return new LocalStore();
}
