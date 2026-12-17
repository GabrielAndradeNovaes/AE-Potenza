-- Production Readiness: Indices adicionais para consultas quentes (solicitante, comissoes por periodo e retencao de notificacoes)

CREATE INDEX IF NOT EXISTS "service_orders_created_by_id_idx"
  ON "service_orders"("created_by_id");

CREATE INDEX IF NOT EXISTS "service_orders_status_order_type_completed_at_idx"
  ON "service_orders"("status", "order_type", "completed_at");

CREATE INDEX IF NOT EXISTS "notification_deliveries_created_at_idx"
  ON "notification_deliveries"("created_at");
