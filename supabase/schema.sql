-- Ejecuta este script en Supabase: SQL Editor → New query → Run

create table if not exists public.movimientos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tipo        text not null check (tipo in ('gasto', 'ingreso')),
  importe     numeric(12, 2) not null check (importe > 0),
  categoria   text not null,
  descripcion text,
  fecha       date not null default current_date,
  creado_en   timestamptz not null default now()
);

create index if not exists movimientos_user_fecha_idx
  on public.movimientos (user_id, fecha desc);

-- Seguridad: cada usuario solo puede ver y modificar sus propios movimientos.
alter table public.movimientos enable row level security;

drop policy if exists "Movimientos propios" on public.movimientos;
create policy "Movimientos propios" on public.movimientos
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
