import {
  CommissionPayoutStatus,
  POTENZA_TIMEZONE,
  formatCentsToBrl,
  formatCnpj,
  parseDecimalToCents,
} from '@potenza/shared';
import PDFDocument from 'pdfkit';
import type { PdfFiscalStoreInfo } from '../orders/orders-pdf.util';

export interface CommissionPdfSummaryEntry {
  vendorName: string;
  rolesSummary: string;
  storesSummary: string;
  ordersCount: number;
  rcReferencesSummary: string;
  ruleLabel: string;
  pixKeyType: string;
  pixKey: string;
  grossBaseAmount: string;
  commissionAmount: string;
  payoutStatus: CommissionPayoutStatus;
  paymentReference: string | null;
}

export interface CommissionPdfAnalyticalRow {
  orderNumber: number;
  rcReference: string | null;
  storeName: string;
  storeCode: string;
  brandName: string;
  storeCnpj: string | null;
  completedDateBr: string;
  vehicleModel: string;
  vehicleRef: string | null;
  servicesSummary: string;
  vendorName: string;
  vendorRole: string;
  pixKey: string;
  orderGrossAmount: string;
  orderRcAmount: string;
  ruleLabel: string;
  commissionAmount: string;
}

export interface CommissionBatchPdfInput {
  referenceCode: string;
  periodStart: string;
  periodEnd: string;
  closedByName: string;
  actorName: string;
  acRatePercentSnapshot: string;
  veicRatePercentSnapshot: string;
  totalAmount: string;
  paidAmount: string;
  pendingAmount: string;
  vendorsCount: number;
  eligibleOrdersCount: number;
  fiscalStores: PdfFiscalStoreInfo[];
  entries: CommissionPdfSummaryEntry[];
  analyticalRows: CommissionPdfAnalyticalRow[];
}

interface PdfColumn<TRow> {
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  value: (row: TRow) => string;
}

function formatDateBr(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function formatMoneyBr(decimal: string): string {
  return formatCentsToBrl(parseDecimalToCents(decimal));
}

const SUMMARY_COLUMNS: PdfColumn<CommissionPdfSummaryEntry>[] = [
  { label: 'Vendedor', width: 100, value: (e) => e.vendorName },
  { label: 'Papel', width: 46, value: (e) => e.rolesSummary },
  { label: 'Loja(s) & CNPJ', width: 104, value: (e) => e.storesSummary },
  {
    label: 'O.S. / RCs',
    width: 76,
    value: (e) => `${e.ordersCount} O.S.\n${e.rcReferencesSummary}`,
  },
  { label: 'Regra Aplicada', width: 82, value: (e) => e.ruleLabel },
  {
    label: 'Chave Pix (Snapshot)',
    width: 138,
    value: (e) => `${e.pixKeyType}: ${e.pixKey}`,
  },
  {
    label: 'Volume Base',
    width: 74,
    align: 'right',
    value: (e) => formatMoneyBr(e.grossBaseAmount),
  },
  {
    label: 'Comissao',
    width: 72,
    align: 'right',
    value: (e) => formatMoneyBr(e.commissionAmount),
  },
  {
    label: 'Status / Ref.',
    width: 96,
    value: (e) => {
      if (e.payoutStatus === CommissionPayoutStatus.PAGO) {
        return e.paymentReference ? `PAGO\nRef: ${e.paymentReference}` : 'PAGO';
      }
      return 'PENDENTE';
    },
  },
];

const ANALYTICAL_COLUMNS: PdfColumn<CommissionPdfAnalyticalRow>[] = [
  {
    label: 'O.S. / RC',
    width: 54,
    value: (r) => `#${r.orderNumber}\nRC: ${r.rcReference?.trim() || '-'}`,
  },
  {
    label: 'Loja / CNPJ',
    width: 84,
    value: (r) => `${r.storeName}\n${r.storeCnpj ? formatCnpj(r.storeCnpj) : 'CNPJ: -'}`,
  },
  { label: 'Conclusao', width: 52, value: (r) => r.completedDateBr },
  {
    label: 'Veiculo / Placa',
    width: 78,
    value: (r) => (r.vehicleRef ? `${r.vehicleModel}\n${r.vehicleRef}` : r.vehicleModel),
  },
  { label: 'Servico(s)', width: 88, value: (r) => r.servicesSummary || '-' },
  {
    label: 'Vendedor (Papel)',
    width: 88,
    value: (r) => `${r.vendorName}\n(${r.vendorRole})`,
  },
  { label: 'Chave Pix', width: 102, value: (r) => r.pixKey },
  {
    label: 'Valor Venda',
    width: 58,
    align: 'right',
    value: (r) => formatMoneyBr(r.orderGrossAmount),
  },
  {
    label: 'Valor RC',
    width: 56,
    align: 'right',
    value: (r) => formatMoneyBr(r.orderRcAmount),
  },
  { label: 'Regra Aplicada', width: 70, value: (r) => r.ruleLabel },
  {
    label: 'Comissao',
    width: 58,
    align: 'right',
    value: (r) => formatMoneyBr(r.commissionAmount),
  },
];

/**
 * Gera o Relatorio Oficial de Comissoes & Repasse Pix em PDF A4 Paisagem (exclusivo GESTOR),
 * com cabecalho fiscal, KPIs, Bloco 1 (Consolidado por Vendedor), Bloco 2 (Memoria Analitica por O.S.),
 * bloco de conferencia/assinaturas e paginacao em todas as paginas.
 */
export async function generateCommissionBatchPdf(input: CommissionBatchPdfInput): Promise<Buffer> {
  const totalBaseCents = input.entries.reduce(
    (acc, e) => acc + parseDecimalToCents(e.grossBaseAmount),
    0,
  );
  const totalCommissionCents = input.entries.reduce(
    (acc, e) => acc + parseDecimalToCents(e.commissionAmount),
    0,
  );
  const analyticalGrossCents = input.analyticalRows.reduce(
    (acc, r) => acc + parseDecimalToCents(r.orderGrossAmount),
    0,
  );
  const analyticalRcCents = input.analyticalRows.reduce(
    (acc, r) => acc + parseDecimalToCents(r.orderRcAmount),
    0,
  );
  const analyticalCommissionCents = input.analyticalRows.reduce(
    (acc, r) => acc + parseDecimalToCents(r.commissionAmount),
    0,
  );

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margins: { top: 32, bottom: 36, left: 26, right: 26 },
      bufferPages: true,
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - doc.page.margins.left - doc.page.margins.right;
    const generatedAt = new Intl.DateTimeFormat('pt-BR', {
      timeZone: POTENZA_TIMEZONE,
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date());

    const drawHeader = (includeFiscalAndKpis: boolean) => {
      doc.save();
      doc.rect(0, 0, pageWidth, 50).fill('#020617');
      doc.rect(0, 50, pageWidth, 3).fill('#EA580C');
      doc
        .fillColor('#F8FAFC')
        .font('Helvetica-Bold')
        .fontSize(12.2)
        .text(
          `AE POTENZA — RELATORIO OFICIAL DE COMISSOES & REPASSE PIX (${input.referenceCode})`,
          26,
          12,
        );
      doc
        .fillColor('#CBD5E1')
        .font('Helvetica')
        .fontSize(7.8)
        .text(
          `Periodo: ${formatDateBr(input.periodStart)} a ${formatDateBr(input.periodEnd)}  ·  Gerado por: ${input.closedByName}  ·  Emitido por: ${input.actorName} em ${generatedAt} (America/Sao_Paulo)  ·  Parametros: AC ${input.acRatePercentSnapshot}% | Veic ${input.veicRatePercentSnapshot}% | Cortesia: 0%`,
          26,
          31,
          { width: contentWidth, ellipsis: true, lineBreak: false },
        );
      doc.restore();

      let nextY = 59;

      if (includeFiscalAndKpis) {
        if (input.fiscalStores.length === 1) {
          const st = input.fiscalStores[0]!;
          const cnpjText = st.cnpj ? formatCnpj(st.cnpj) : 'Nao informado';
          const ieText = st.stateRegistration || 'Nao informada';
          const managerText = st.managerName || 'Nao informado';
          const phoneText = st.phone || 'Nao informado';
          const addressText = st.address || 'Endereco nao informado';

          doc.save();
          doc.rect(26, nextY, contentWidth, 40).fillAndStroke('#F8FAFC', '#CBD5E1');
          doc
            .fillColor('#0F172A')
            .font('Helvetica-Bold')
            .fontSize(8)
            .text(
              `${st.legalName || st.name}  —  Unidade: ${st.name} (${st.code} / ${st.brandName})`,
              34,
              nextY + 5,
              { width: contentWidth - 16, ellipsis: true, lineBreak: false },
            );
          doc
            .fillColor('#334155')
            .font('Helvetica')
            .fontSize(7.3)
            .text(
              `CNPJ: ${cnpjText}  |  IE: ${ieText}  |  Gerente: ${managerText}  |  Telefone: ${phoneText}`,
              34,
              nextY + 16,
              { width: contentWidth - 16, ellipsis: true, lineBreak: false },
            );
          doc.text(`Endereco: ${addressText}`, 34, nextY + 27, {
            width: contentWidth - 16,
            ellipsis: true,
            lineBreak: false,
          });
          doc.restore();
          nextY += 46;
        } else {
          const unitsText =
            input.fiscalStores.length > 0
              ? input.fiscalStores
                  .map((s) => `${s.name}${s.cnpj ? ` (${formatCnpj(s.cnpj)})` : ''}`)
                  .join(' · ')
              : 'Lote consolidado multi-loja';

          doc.save();
          doc.rect(26, nextY, contentWidth, 30).fillAndStroke('#F8FAFC', '#CBD5E1');
          doc
            .fillColor('#0F172A')
            .font('Helvetica-Bold')
            .fontSize(8)
            .text(
              `GRUPO AE POTENZA — CONSOLIDADO MULTI-LOJA (${input.fiscalStores.length || 'Todas as'} unidade(s))`,
              34,
              nextY + 5,
              { width: contentWidth - 16, ellipsis: true, lineBreak: false },
            );
          doc
            .fillColor('#334155')
            .font('Helvetica')
            .fontSize(7.1)
            .text(`Unidades / CNPJs: ${unitsText}`, 34, nextY + 17, {
              width: contentWidth - 16,
              ellipsis: true,
              lineBreak: false,
            });
          doc.restore();
          nextY += 36;
        }

        // Faixa de KPIs Consolidados (5 blocos)
        const kpiCards = [
          { label: 'TOTAL DO LOTE', value: formatMoneyBr(input.totalAmount), accent: '#0F172A' },
          { label: 'TOTAL PAGO', value: formatMoneyBr(input.paidAmount), accent: '#15803D' },
          {
            label: 'TOTAL PENDENTE',
            value: formatMoneyBr(input.pendingAmount),
            accent: '#C2410C',
          },
          { label: 'VENDEDORES', value: String(input.vendorsCount), accent: '#0F172A' },
          {
            label: 'O.S. ELEGIVEIS',
            value: String(input.eligibleOrdersCount),
            accent: '#0F172A',
          },
        ];
        const gap = 8;
        const cardW = (contentWidth - gap * (kpiCards.length - 1)) / kpiCards.length;
        const cardH = 34;

        for (let i = 0; i < kpiCards.length; i += 1) {
          const card = kpiCards[i]!;
          const cx = 26 + i * (cardW + gap);
          doc.save();
          doc.rect(cx, nextY, cardW, cardH).fillAndStroke('#FFFFFF', '#CBD5E1');
          doc.rect(cx, nextY, cardW, 3).fill(card.accent);
          doc
            .fillColor('#475569')
            .font('Helvetica-Bold')
            .fontSize(6.5)
            .text(card.label, cx + 8, nextY + 7, { width: cardW - 16, lineBreak: false });
          doc
            .fillColor(card.accent)
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .text(card.value, cx + 8, nextY + 17, { width: cardW - 16, lineBreak: false });
          doc.restore();
        }
        nextY += cardH + 10;
      }

      doc.y = nextY;
    };

    const drawTableHeader = <TRow>(columns: PdfColumn<TRow>[]) => {
      const startY = doc.y;
      doc.save();
      doc.rect(26, startY, contentWidth, 18).fill('#F1F5F9');
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(6.8);
      let x = 28;
      for (const col of columns) {
        doc.text(col.label, x, startY + 5, {
          width: col.width - 4,
          align: col.align ?? 'left',
          ellipsis: true,
          lineBreak: false,
        });
        x += col.width;
      }
      doc.restore();
      doc.y = startY + 20;
    };

    const drawBanner = (title: string, bg: string, fg: string) => {
      if (doc.y > doc.page.height - 120) {
        doc.addPage();
        drawHeader(false);
      }
      const secY = doc.y;
      doc.save();
      doc.rect(26, secY, contentWidth, 18).fill(bg);
      doc
        .fillColor(fg)
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .text(title, 34, secY + 5, { width: contentWidth - 16, lineBreak: false });
      doc.restore();
      doc.y = secY + 20;
    };

    const drawRows = <TRow>(
      columns: PdfColumn<TRow>[],
      rows: TRow[],
      rowHeight: number,
      fontSize: number,
    ) => {
      if (rows.length === 0) {
        doc
          .fillColor('#64748B')
          .font('Helvetica')
          .fontSize(7.8)
          .text('Nenhum lancamento encontrado neste bloco.', 34, doc.y + 4);
        doc.y += 22;
        return;
      }

      drawTableHeader(columns);
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i]!;
        if (doc.y > doc.page.height - 84) {
          doc.addPage();
          drawHeader(false);
          drawTableHeader(columns);
        }

        const rowY = doc.y;
        if (i % 2 === 1) {
          doc.save();
          doc.rect(26, rowY - 1, contentWidth, rowHeight).fill('#F8FAFC');
          doc.restore();
        }

        doc.fillColor('#0F172A').font('Helvetica').fontSize(fontSize);
        let x = 28;
        for (const col of columns) {
          doc.text(col.value(row), x, rowY + 3, {
            width: col.width - 4,
            height: rowHeight - 4,
            align: col.align ?? 'left',
            ellipsis: true,
            lineGap: 1.4,
          });
          x += col.width;
        }
        doc.save();
        doc
          .moveTo(26, rowY + rowHeight - 1)
          .lineTo(26 + contentWidth, rowY + rowHeight - 1)
          .lineWidth(0.4)
          .strokeColor('#E2E8F0')
          .stroke();
        doc.restore();
        doc.y = rowY + rowHeight;
      }
    };

    const drawTotalBar = (text: string, bg: string, fg: string) => {
      if (doc.y > doc.page.height - 64) {
        doc.addPage();
        drawHeader(false);
      }
      const barY = doc.y + 2;
      doc.save();
      doc.rect(26, barY, contentWidth, 21).fill(bg);
      doc
        .fillColor(fg)
        .font('Helvetica-Bold')
        .fontSize(7.7)
        .text(text, 34, barY + 6, { width: contentWidth - 16, lineBreak: false, ellipsis: true });
      doc.restore();
      doc.y = barY + 29;
    };

    // Inicio do Documento
    drawHeader(true);

    // BLOCO 1 — CONSOLIDADO DE REPASSES POR VENDEDOR
    drawBanner(
      `BLOCO 1 — CONSOLIDADO DE REPASSES POR VENDEDOR (${input.entries.length} vendedor(es))`,
      '#0F172A',
      '#F8FAFC',
    );
    drawRows(SUMMARY_COLUMNS, input.entries, 28, 6.7);
    drawTotalBar(
      `TOTAL GERAL — Vendedores: ${input.entries.length}   |   O.S. Elegiveis: ${input.eligibleOrdersCount}   |   Volume Base: ${formatCentsToBrl(totalBaseCents)}   |   Comissao Total: ${formatCentsToBrl(totalCommissionCents)}   |   Pago: ${formatMoneyBr(input.paidAmount)}   |   Pendente: ${formatMoneyBr(input.pendingAmount)}`,
      '#E2E8F0',
      '#0F172A',
    );

    // BLOCO 2 — MEMORIA DE CALCULO ANALITICA POR O.S.
    drawBanner(
      `BLOCO 2 — MEMORIA DE CALCULO ANALITICA POR O.S. (${input.analyticalRows.length} alocacao(oes))`,
      '#C2410C',
      '#FFFFFF',
    );
    drawRows(ANALYTICAL_COLUMNS, input.analyticalRows, 28, 6.3);
    drawTotalBar(
      `SUBTOTAL ANALITICO — Lancamentos: ${input.analyticalRows.length}   |   Base Venda Somada: ${formatCentsToBrl(analyticalGrossCents)}   |   Valor RC Somado: ${formatCentsToBrl(analyticalRcCents)}   |   Comissao Total Conferida: ${formatCentsToBrl(analyticalCommissionCents)}`,
      '#020617',
      '#F8FAFC',
    );

    // BLOCO DE CONFERENCIA E ASSINATURAS
    if (doc.y > doc.page.height - 115) {
      doc.addPage();
      drawHeader(false);
    }

    const sigY = doc.y + 8;
    doc.save();
    doc.rect(26, sigY, contentWidth, 74).fillAndStroke('#F8FAFC', '#CBD5E1');
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .text('CONFERENCIA FINANCEIRA E AUTORIZACAO DE REPASSE PIX', 36, sigY + 7);

    const halfWidth = (contentWidth - 52) / 2;
    const leftX = 36;
    const rightX = 36 + halfWidth + 32;
    const lineY = sigY + 46;

    doc.strokeColor('#475569').lineWidth(0.8);
    doc
      .moveTo(leftX, lineY)
      .lineTo(leftX + halfWidth, lineY)
      .stroke();
    doc
      .moveTo(rightX, lineY)
      .lineTo(rightX + halfWidth, lineY)
      .stroke();

    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(7.4)
      .text('Responsavel Financeiro', leftX, lineY + 4, { width: halfWidth, align: 'center' })
      .text('Diretoria / Gestor Responsavel', rightX, lineY + 4, {
        width: halfWidth,
        align: 'center',
      });

    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(6.9)
      .text('Conferencia & Baixa Pix   ·   Data: ____/____/______', leftX, lineY + 15, {
        width: halfWidth,
        align: 'center',
      })
      .text('Aprovacao & Ciencia   ·   Data: ____/____/______', rightX, lineY + 15, {
        width: halfWidth,
        align: 'center',
      });
    doc.restore();

    // Rodape paginado em todas as paginas
    const range = doc.bufferedPageRange();
    for (let p = 0; p < range.count; p += 1) {
      doc.switchToPage(p);
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(7.4)
        .text(
          `Gestao de Servicos AE Potenza · Relatorio Oficial de Comissoes & Pix (${input.referenceCode}) · Emitido em ${generatedAt} · Pagina ${p + 1} de ${range.count}`,
          26,
          doc.page.height - 24,
          { width: contentWidth, align: 'right' },
        );
    }

    doc.end();
  });
}
