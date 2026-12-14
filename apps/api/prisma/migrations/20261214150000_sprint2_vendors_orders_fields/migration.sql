-- Sprint 2: Vendor.all_stores + ServiceOrder.external_order_ref / rc_reference / optional customer_name
ALTER TABLE "vendors"
  ADD COLUMN "all_stores" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "service_orders"
  ADD COLUMN "external_order_ref" VARCHAR(64),
  ADD COLUMN "rc_reference" VARCHAR(64),
  ALTER COLUMN "customer_name" DROP NOT NULL;

CREATE INDEX "service_orders_external_order_ref_idx" ON "service_orders"("external_order_ref");
CREATE INDEX "service_orders_rc_reference_idx" ON "service_orders"("rc_reference");
