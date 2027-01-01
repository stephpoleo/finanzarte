-- Tablas de tasas: viven en Supabase, pero schema.sql no las crea.
create table public.cetes (id serial primary key, plazo int, tasa numeric, fecha_subasta date, fecha_vencimiento date);
create table public.sofipos (id serial primary key, nombre text, gat_nominal numeric, gat_real numeric, fecha_actualizacion date);
create table public.sofipo_plazos (id serial primary key, sofipo_id int references public.sofipos(id), plazo int, tasa numeric);
create table public.fondos_etfs (id serial primary key, ticker text, tipo text, nombre text, rendimiento_anual numeric);
