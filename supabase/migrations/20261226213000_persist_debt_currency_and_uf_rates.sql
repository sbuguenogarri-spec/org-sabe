ALTER TABLE public.debts
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'CLP',
  ADD COLUMN IF NOT EXISTS currency_amount numeric,
  ADD COLUMN IF NOT EXISTS amount_type text NOT NULL DEFAULT 'total',
  ADD COLUMN IF NOT EXISTS exchange_rate numeric;

ALTER TABLE public.installments
  ADD COLUMN IF NOT EXISTS amount_uf numeric,
  ADD COLUMN IF NOT EXISTS uf_value numeric,
  ADD COLUMN IF NOT EXISTS uf_is_estimate boolean NOT NULL DEFAULT false;
