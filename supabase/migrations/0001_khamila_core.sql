-- KHAMILA POS — Supabase/PostgreSQL initial migration (Phase 1)
-- Multi-tenant: every operational table carries organization_id + RLS.
-- Apply in Supabase SQL editor / migrations. Review before production use.
create extension if not exists pgcrypto;

create type order_status as enum ('new','awaiting_approval','awaiting_fabric','ready','cutting','sewing','finishing','ironing','quality_check','ready_for_delivery','delivered','cancelled');
create type order_type as enum ('tailoring','alteration','wholesale','designer_brand','other');
create type payment_method as enum ('cash','card','transfer','mixed','partial');
create type inventory_scope as enum ('workshop','designer','finished_goods');

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null, trade_name text, phone text, logo_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  plan text not null, status text not null default 'active',
  starts_at timestamptz not null default now(), ends_at timestamptz,
  storage_limit_mb bigint, created_at timestamptz not null default now()
);
create table roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id), -- null = system role
  name text not null, created_at timestamptz not null default now(),
  unique (organization_id, name)
);
create table permissions (
  id uuid primary key default gen_random_uuid(),
  code text unique not null, description text
);
create table role_permissions (
  role_id uuid not null references roles(id) on delete cascade,
  permission_id uuid not null references permissions(id) on delete cascade,
  primary key (role_id, permission_id)
);
-- App profile linked to Supabase Auth user
create table users (
  id uuid primary key, -- auth.users.id
  organization_id uuid not null references organizations(id),
  role_id uuid references roles(id),
  full_name text not null, phone text, is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index users_org_idx on users(organization_id);

create table organization_settings (
  organization_id uuid primary key references organizations(id),
  currency text not null default 'SAR', tax_rate numeric(6,3) not null default 0,
  invoice_policy text, settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  code text not null, name text not null, phone text, city text, notes text,
  created_at timestamptz not null default now(), deleted_at timestamptz,
  unique (organization_id, code)
);
create index customers_org_name_idx on customers(organization_id, name);
create index customers_org_phone_idx on customers(organization_id, phone);

create table customer_measurements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  customer_id uuid not null references customers(id),
  label text not null default 'المقاسات الأساسية',
  length numeric, width numeric, shoulder numeric, armpit numeric,
  sleeve_opening numeric, sleeve_length numeric, klosh numeric, size text,
  extra jsonb not null default '{}'::jsonb, notes text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index measurements_customer_idx on customer_measurements(customer_id);

create table design_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  category text not null, -- cut/collar/sleeve/opening/finishing/button/design
  name text not null, image_url text, description text,
  specs jsonb not null default '{}'::jsonb, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table fabric_catalog (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null, color text, supplier text, unit text not null default 'meter',
  cost_per_unit numeric(12,2), created_at timestamptz not null default now()
);

create table employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  user_id uuid references users(id), code text not null, name text not null,
  job_title text, department text, is_active boolean not null default true,
  created_at timestamptz not null default now(), unique (organization_id, code)
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  number text not null, customer_id uuid references customers(id),
  type order_type not null default 'tailoring',
  status order_status not null default 'new',
  measurement_id uuid references customer_measurements(id),
  template_id uuid references design_templates(id),
  fabric_id uuid references fabric_catalog(id),
  design_details jsonb not null default '{}'::jsonb, -- color, cut, sleeves, collar, openings, finishing
  quantity int not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null default 0,
  total numeric(12,2) generated always as (quantity * unit_price) stored,
  responsible_employee_id uuid references employees(id),
  tailor_employee_id uuid references employees(id),
  ordered_at timestamptz not null default now(), delivery_due_at timestamptz,
  notes text, created_by uuid references users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  deleted_at timestamptz, unique (organization_id, number)
);
create index orders_org_status_idx on orders(organization_id, status);
create index orders_org_due_idx on orders(organization_id, delivery_due_at);
create index orders_customer_idx on orders(customer_id);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  order_id uuid not null references orders(id) on delete cascade,
  description text not null, quantity numeric not null default 1,
  unit_price numeric(12,2) not null default 0
);
create table order_images (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  order_id uuid not null references orders(id) on delete cascade,
  storage_path text not null, created_at timestamptz not null default now()
);
create table order_status_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  order_id uuid not null references orders(id) on delete cascade,
  from_status order_status, to_status order_status not null,
  changed_by uuid references users(id), note text,
  created_at timestamptz not null default now()
);
create table production_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  order_id uuid not null references orders(id),
  employee_id uuid references employees(id), stage text not null,
  status text not null default 'pending',
  started_at timestamptz, finished_at timestamptz, pieces_done int not null default 0,
  created_at timestamptz not null default now()
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null, phone text, notes text,
  created_at timestamptz not null default now()
);
create table inventory (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  scope inventory_scope not null default 'workshop',
  name text not null, category text, barcode text unique,
  unit text not null default 'piece', quantity numeric not null default 0,
  purchase_cost numeric(12,2), supplier_id uuid references suppliers(id),
  reorder_level numeric, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inventory_org_scope_idx on inventory(organization_id, scope);
create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  inventory_id uuid not null references inventory(id),
  order_id uuid references orders(id),
  movement_type text not null, -- in/out/adjustment/return
  quantity numeric not null, reason text,
  created_by uuid references users(id),
  idempotency_key text unique,
  created_at timestamptz not null default now()
);
create table purchases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  supplier_id uuid references suppliers(id), total numeric(12,2) not null default 0,
  purchased_at timestamptz not null default now(), notes text,
  created_by uuid references users(id)
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  number text not null, customer_id uuid references customers(id),
  order_id uuid references orders(id),
  subtotal numeric(12,2) not null default 0, discount numeric(12,2) not null default 0,
  tax numeric(12,2) not null default 0, total numeric(12,2) not null default 0,
  status text not null default 'issued', -- issued/partially_paid/paid/cancelled
  delivery_due_at timestamptz, idempotency_key text unique,
  created_by uuid references users(id),
  issued_at timestamptz not null default now(), deleted_at timestamptz,
  unique (organization_id, number)
);
create index invoices_org_status_idx on invoices(organization_id, status);
create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  invoice_id uuid not null references invoices(id) on delete cascade,
  description text not null, quantity numeric not null default 1,
  unit_price numeric(12,2) not null default 0
);
create table payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  invoice_id uuid references invoices(id), customer_id uuid references customers(id),
  amount numeric(12,2) not null check (amount > 0),
  method payment_method not null, idempotency_key text unique,
  received_by uuid references users(id),
  paid_at timestamptz not null default now(), notes text
);
create index payments_invoice_idx on payments(invoice_id);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  category text not null, amount numeric(12,2) not null check (amount > 0),
  method payment_method, supplier_id uuid references suppliers(id),
  attachment_path text, notes text, created_by uuid references users(id),
  spent_at timestamptz not null default now(), deleted_at timestamptz
);

create table cash_registers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null, is_active boolean not null default true
);
create table cash_shifts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  register_id uuid not null references cash_registers(id),
  opened_by uuid references users(id), closed_by uuid references users(id),
  opening_balance numeric(12,2) not null default 0,
  expected_cash numeric(12,2), counted_cash numeric(12,2),
  difference numeric(12,2), exception_reason text,
  opened_at timestamptz not null default now(), closed_at timestamptz,
  check (closed_at is null or counted_cash is not null or exception_reason is not null)
);
create table cash_transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  shift_id uuid references cash_shifts(id),
  type text not null, -- sale/expense/withdrawal/deposit/refund
  amount numeric(12,2) not null, method payment_method,
  reference_id uuid, idempotency_key text unique,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  user_id uuid references users(id), type text not null,
  title text not null, body text, is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id),
  actor_id uuid, action text not null, entity text, entity_id uuid,
  before jsonb, after jsonb, created_at timestamptz not null default now()
);
create index audit_org_time_idx on audit_logs(organization_id, created_at desc);

-- ===== Row Level Security: tenant isolation =====
create or replace function public.current_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select organization_id from public.users where id = auth.uid()
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'subscriptions','users','organization_settings','customers','customer_measurements',
    'design_templates','fabric_catalog','employees','orders','order_items','order_images',
    'order_status_history','production_tasks','suppliers','inventory','inventory_movements',
    'purchases','invoices','invoice_items','payments','expenses','cash_registers',
    'cash_shifts','cash_transactions','notifications'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy tenant_isolation on public.%I for all to authenticated '
      'using (organization_id = public.current_org_id()) '
      'with check (organization_id = public.current_org_id())', t);
  end loop;
end $$;

alter table organizations enable row level security;
create policy org_self on organizations for all to authenticated
  using (id = public.current_org_id()) with check (id = public.current_org_id());
alter table audit_logs enable row level security;
create policy audit_tenant_read on audit_logs for select to authenticated
  using (organization_id = public.current_org_id());
-- Fine-grained role/permission checks are enforced in Edge Functions / RPCs
-- on top of tenant isolation; service_role key never reaches the client.
