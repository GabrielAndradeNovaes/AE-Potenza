-- Sprint 4: Snapshots de percentuais, consolidacao por vendedor, estorno auditavel e bloqueio de duplicidade de O.S. em lotes de comissao

-- 1. Snapshots e escopo de bandeira no fechamento (lote)
ALTER TABLE "commission_closings"
  ADD COLUMN "brand_id" UUID,
  ADD COLUMN "ac_rate_percent_snapshot" DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  ADD COLUMN "veic_rate_percent_snapshot" DECIMAL(5,2) NOT NULL DEFAULT 2.00;

CREATE INDEX "commission_closings_brand_id_period_start_period_end_idx"
  ON "commission_closings"("brand_id", "period_start", "period_end");

ALTER TABLE "commission_closings"
  ADD CONSTRAINT "commission_closings_brand_id_fkey"
    FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Consolidacao por vendedor + rastreabilidade de estorno em commission_entries (Zero Hard Delete)
DROP INDEX IF EXISTS "commission_entries_order_id_vendor_id_vendor_role_key";

ALTER TABLE "commission_entries"
  ALTER COLUMN "order_id" DROP NOT NULL,
  ALTER COLUMN "store_id" DROP NOT NULL,
  ADD COLUMN "roles_summary" VARCHAR(32) NOT NULL DEFAULT 'AC',
  ADD COLUMN "orders_count" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "gross_base_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN "ac_rate_percent_snapshot" DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  ADD COLUMN "veic_rate_percent_snapshot" DECIMAL(5,2) NOT NULL DEFAULT 2.00,
  ADD COLUMN "reversed_at" TIMESTAMPTZ(3),
  ADD COLUMN "reversed_by_id" UUID,
  ADD COLUMN "reversed_reason" TEXT;

CREATE UNIQUE INDEX "commission_entries_closing_id_vendor_id_pix_key_snapshot_key"
  ON "commission_entries"("closing_id", "vendor_id", "pix_key_snapshot");

ALTER TABLE "commission_entries"
  ADD CONSTRAINT "commission_entries_reversed_by_id_fkey"
    FOREIGN KEY ("reversed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3. Vinculo imutavel entre lancamento consolidado e cada O.S. elegivel (garantia de banco contra pagamento duplicado)
CREATE TABLE "commission_entry_orders" (
  "id" UUID NOT NULL,
  "entry_id" UUID NOT NULL,
  "closing_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "vendor_role" "CommissionVendorRole" NOT NULL,
  "order_gross_amount" DECIMAL(12,2) NOT NULL,
  "rate_percent_snapshot" DECIMAL(5,2) NOT NULL,
  "commission_amount" DECIMAL(12,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "commission_entry_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_commission_entry_orders_non_negative"
    CHECK ("order_gross_amount" >= 0 AND "commission_amount" >= 0 AND "rate_percent_snapshot" >= 0 AND "rate_percent_snapshot" <= 100)
);

CREATE UNIQUE INDEX "commission_entry_orders_order_id_vendor_id_vendor_role_key"
  ON "commission_entry_orders"("order_id", "vendor_id", "vendor_role");

CREATE INDEX "commission_entry_orders_entry_id_idx" ON "commission_entry_orders"("entry_id");
CREATE INDEX "commission_entry_orders_closing_id_idx" ON "commission_entry_orders"("closing_id");
CREATE INDEX "commission_entry_orders_store_id_idx" ON "commission_entry_orders"("store_id");

ALTER TABLE "commission_entry_orders"
  ADD CONSTRAINT "commission_entry_orders_entry_id_fkey"
    FOREIGN KEY ("entry_id") REFERENCES "commission_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "commission_entry_orders_closing_id_fkey"
    FOREIGN KEY ("closing_id") REFERENCES "commission_closings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "commission_entry_orders_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "service_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "commission_entry_orders_store_id_fkey"
    FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "commission_entry_orders_vendor_id_fkey"
    FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
