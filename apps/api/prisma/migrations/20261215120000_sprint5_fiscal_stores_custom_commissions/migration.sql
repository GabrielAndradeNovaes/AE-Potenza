-- Sprint 5: Dados fiscais nas concessionarias (stores) e comissoes personalizadas por vendedor (vendors + snapshots)

-- 1. Enum de modelo de comissao personalizada por vendedor
CREATE TYPE "VendorCommissionMode" AS ENUM ('DEFAULT', 'PERCENT', 'FIXED_PER_ORDER');

-- 2. Campos fiscais nas concessionarias (stores)
ALTER TABLE "stores"
  ADD COLUMN "legal_name" VARCHAR(180),
  ADD COLUMN "cnpj" VARCHAR(14),
  ADD COLUMN "state_registration" VARCHAR(40),
  ADD COLUMN "address" VARCHAR(255),
  ADD COLUMN "phone" VARCHAR(32),
  ADD COLUMN "manager_name" VARCHAR(120);

CREATE UNIQUE INDEX "stores_cnpj_key" ON "stores"("cnpj");

ALTER TABLE "stores"
  ADD CONSTRAINT "chk_stores_cnpj_digits"
    CHECK ("cnpj" IS NULL OR "cnpj" ~ '^[0-9]{14}$');

-- 3. Comissao personalizada por vendedor (vendors)
ALTER TABLE "vendors"
  ADD COLUMN "commission_mode" "VendorCommissionMode" NOT NULL DEFAULT 'DEFAULT',
  ADD COLUMN "commission_rate_pct" DECIMAL(5,2),
  ADD COLUMN "commission_fixed_amount" DECIMAL(12,2);

ALTER TABLE "vendors"
  ADD CONSTRAINT "chk_vendors_commission_rate_pct"
    CHECK ("commission_rate_pct" IS NULL OR ("commission_rate_pct" >= 0 AND "commission_rate_pct" <= 100)),
  ADD CONSTRAINT "chk_vendors_commission_fixed_amount"
    CHECK ("commission_fixed_amount" IS NULL OR "commission_fixed_amount" >= 0);

-- 4. Snapshots imutaveis do modelo e valor/taxa aplicados em lotes de comissao
ALTER TABLE "commission_entries"
  ADD COLUMN "commission_mode_snapshot" "VendorCommissionMode" NOT NULL DEFAULT 'DEFAULT',
  ADD COLUMN "commission_rate_snapshot" DECIMAL(5,2),
  ADD COLUMN "commission_fixed_amount_snapshot" DECIMAL(12,2),
  ADD COLUMN "rule_label_snapshot" VARCHAR(80) NOT NULL DEFAULT 'Padrao';

ALTER TABLE "commission_entry_orders"
  ADD COLUMN "commission_mode_snapshot" "VendorCommissionMode" NOT NULL DEFAULT 'DEFAULT',
  ADD COLUMN "commission_rate_snapshot" DECIMAL(5,2),
  ADD COLUMN "commission_fixed_amount_snapshot" DECIMAL(12,2),
  ADD COLUMN "rule_label_snapshot" VARCHAR(80) NOT NULL DEFAULT 'Padrao';
