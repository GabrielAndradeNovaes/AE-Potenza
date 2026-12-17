import {
  type OrderDto,
  OrderStatus,
  OrderType,
  type OrderVendorSnapshotDto,
  POTENZA_TIMEZONE,
  UserRole,
  calculateRatioPercent,
  formatCentsToBrl,
  formatCnpj,
  maskPixKey,
  parseDecimalToCents,
} from '@potenza/shared';
import PDFDocument from 'pdfkit';

export interface PdfFiscalStoreInfo {
  id: string;
  code: string;
  name: string;
  brandName: string;
  legalName: string | null;
  cnpj: string | null;
  stateRegistration: string | null;
  address: string | null;
  phone: string | null;
  managerName: string | null;
}

interface PdfColumn {
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  value: (row: OrderDto) => string;
}

function formatDateBr(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function formatMoneyBr(decimal: string | undefined): string {
  if (!decimal) return '-';
  return formatCentsToBrl(parseDecimalToCents(decimal));
}

function formatVendorLineForRole(
  prefix: 'AC' | 'Veic',
  vendor: OrderVendorSnapshotDto | null,
  role: UserRole,
): string | null {
  if (!vendor?.name) return null;

  if (role === UserRole.GESTOR) {
    const rawPix = vendor.pixKey?.trim();
    return rawPix ? `${prefix}: ${vendor.name} (${rawPix})` : `${prefix}: ${vendor.name} (s/ Pix)`;
  }

  // Defesa em profundidade LGPD: fora de GESTOR, NUNCA expor pixKey em texto puro
  const masked =
    vendor.pixMasked?.trim() ||
    (vendor.pixKey && vendor.pixKeyType ? maskPixKey(vendor.pixKey, vendor.pixKeyType) : null);
  if (masked) {
    return `${prefix}: ${vendor.name} (${masked})`;
  }
  return vendor.hasPix ? `${prefix}: ${vendor.name} (Pix cadastrado)` : `${prefix}: ${vendor.name}`;
}

function formatVendorsCell(row: OrderDto, role: UserRole): string {
  const lines = [
    formatVendorLineForRole('AC', row.vendorAc, role),
    formatVendorLineForRole('Veic', row.vendorVeic, role),
  ].filter((line): line is string => Boolean(line));
  return lines.length > 0 ? lines.join('\n') : '-';
}

function buildColumnsForRole(
  role: UserRole,
  storeCnpjMap: Map<string, string | null>,
): PdfColumn[] {
  const isGestor = role === UserRole.GESTOR;
  const canSeeGross = role === UserRole.GESTOR || role === UserRole.VENDEDOR;

  const base: PdfColumn[] = [
    {
      label: 'O.S. / RC',
      width: isGestor ? 56 : 60,
      value: (r) => `#${r.orderNumber}\nRC: ${r.rcReference?.trim() || '-'}`,
    },
    {
      label: 'Unidade / CNPJ',
      width: isGestor ? 96 : 104,
      value: (r) => {
        const rawCnpj = storeCnpjMap.get(r.storeId) ?? null;
        const cnpjFormatted = rawCnpj ? formatCnpj(rawCnpj) : 'CNPJ: -';
        return `${r.storeName} (${r.brandName})\n${cnpjFormatted}`;
      },
    },
    {
      label: 'Fila',
      width: isGestor ? 48 : 54,
      value: (r) => r.serviceCategory,
    },
    {
      label: 'Veiculo / Ref',
      width: isGestor ? 98 : 116,
      value: (r) => {
        const ref = r.vehiclePlate || r.vehicleChassis || r.externalOrderRef || '';
        return ref ? `${r.vehicleModel}\n${ref}` : r.vehicleModel;
      },
    },
    {
      label: 'Servicos',
      width: isGestor ? 118 : 152,
      value: (r) => r.items.map((i) => i.serviceName).join(', '),
    },
    {
      label: isGestor ? 'Vendedores & Pix' : 'Vendedores (Pix Masc.)',
      width: isGestor ? 130 : 148,
      value: (r) => formatVendorsCell(r, role),
    },
    {
      label: 'Entrega / Status',
      width: isGestor ? 80 : 88,
      value: (r) => `${formatDateBr(r.deliveryDate)} ${r.deliveryTime}\n${r.status}`,
    },
  ];

  if (canSeeGross) {
    base.push({
      label: 'Valor',
      width: isGestor ? 54 : 66,
      align: 'right',
      value: (r) => formatMoneyBr(r.grossAmount),
    });
  }

  if (isGestor) {
    base.push(
      {
        label: 'Valor RC',
        width: 54,
        align: 'right',
        value: (r) => formatMoneyBr(r.rcAmount),
      },
      {
        label: 'Lucro Liq.',
        width: 54,
        align: 'right',
        value: (r) => formatMoneyBr(r.netProfit),
      },
    );
  }

  return base;
}

interface BlockTotals {
  totalCount: number;
  activeCount: number;
  canceledCount: number;
  grossCents: number;
  rcCents: number;
  profitCents: number;
}

function accumulateBlockTotals(rows: OrderDto[]): BlockTotals {
  const totals: BlockTotals = {
    totalCount: rows.length,
    activeCount: 0,
    canceledCount: 0,
    grossCents: 0,
    rcCents: 0,
    profitCents: 0,
  };

  for (const row of rows) {
    if (row.status === OrderStatus.CANCELADO) {
      totals.canceledCount += 1;
      continue;
    }
    totals.activeCount += 1;
    if (row.grossAmount) totals.grossCents += parseDecimalToCents(row.grossAmount);
    if (row.rcAmount) totals.rcCents += parseDecimalToCents(row.rcAmount);
    if (row.netProfit) totals.profitCents += parseDecimalToCents(row.netProfit);
  }

  return totals;
}

/**
 * Gera relatorio oficial PDF A4 Paisagem com cabecalho fiscal da concessionaria/grupo,
 * RC, CNPJ por unidade, Vendedores & Pix (mascarado fora de GESTOR),
 * separacao explicita em 2 blocos (VENDA vs. CORTESIA) e Payload Stripping rigoroso por perfil.
 */
export async function generateOrdersLandscapePdf(params: {
  orders: OrderDto[];
  actorRole: UserRole;
  actorName: string;
  filterSummary: string;
  fiscalStores?: PdfFiscalStoreInfo[];
}): Promise<Buffer> {
  const { orders, actorRole, actorName, filterSummary, fiscalStores = [] } = params;
  const storeCnpjMap = new Map<string, string | null>(
    fiscalStores.map((st) => [st.id, st.cnpj ?? null]),
  );
  const columns = buildColumnsForRole(actorRole, storeCnpjMap);
  const isGestor = actorRole === UserRole.GESTOR;
  const canSeeGross = actorRole === UserRole.GESTOR || actorRole === UserRole.VENDEDOR;

  const saleOrders = orders.filter((o) => o.orderType === OrderType.VENDA);
  const courtesyOrders = orders.filter((o) => o.orderType === OrderType.CORTESIA);
  const salesTotals = accumulateBlockTotals(saleOrders);
  const courtesyTotals = accumulateBlockTotals(courtesyOrders);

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

    const drawHeader = (includeFiscalBox: boolean) => {
      doc.save();
      doc.rect(0, 0, pageWidth, 50).fill('#020617');
      doc.rect(0, 50, pageWidth, 3).fill('#EA580C');
      doc
        .fillColor('#F8FAFC')
        .font('Helvetica-Bold')
        .fontSize(12.5)
        .text('AE POTENZA — RELATORIO OFICIAL DE ORDENS DE SERVICO', 26, 13);
      doc
        .fillColor('#CBD5E1')
        .font('Helvetica')
        .fontSize(8)
        .text(
          `Emitido em ${generatedAt} (America/Sao_Paulo) · Por: ${actorName} (${actorRole})`,
          26,
          31,
        );
      doc.restore();

      let nextY = 60;

      if (includeFiscalBox) {
        if (fiscalStores.length === 1) {
          const st = fiscalStores[0]!;
          const cnpjText = st.cnpj ? formatCnpj(st.cnpj) : 'Nao informado';
          const ieText = st.stateRegistration || 'Nao informada';
          const managerText = st.managerName || 'Nao informado';
          const phoneText = st.phone || 'Nao informado';
          const addressText = st.address || 'Endereco nao informado';

          doc.save();
          doc.rect(26, nextY, contentWidth, 42).fillAndStroke('#F8FAFC', '#CBD5E1');
          doc
            .fillColor('#0F172A')
            .font('Helvetica-Bold')
            .fontSize(8.2)
            .text(
              `${st.legalName || st.name}  —  Unidade: ${st.name} (${st.code})`,
              34,
              nextY + 5,
              { width: contentWidth - 16, ellipsis: true, lineBreak: false },
            );
          doc
            .fillColor('#334155')
            .font('Helvetica')
            .fontSize(7.5)
            .text(
              `CNPJ: ${cnpjText}  |  IE: ${ieText}  |  Gerente: ${managerText}  |  Telefone: ${phoneText}`,
              34,
              nextY + 17,
              { width: contentWidth - 16, ellipsis: true, lineBreak: false },
            );
          doc.text(`Endereco: ${addressText}`, 34, nextY + 28, {
            width: contentWidth - 16,
            ellipsis: true,
            lineBreak: false,
          });
          doc.restore();
          nextY += 48;
        } else {
          const unitSummary =
            fiscalStores.length > 0
              ? fiscalStores
                  .map((s) => `${s.name}${s.cnpj ? ` (${formatCnpj(s.cnpj)})` : ''}`)
                  .join(' · ')
              : 'Consolidado conforme escopo autorizado';

          doc.save();
          doc.rect(26, nextY, contentWidth, 32).fillAndStroke('#F8FAFC', '#CBD5E1');
          doc
            .fillColor('#0F172A')
            .font('Helvetica-Bold')
            .fontSize(8.2)
            .text(
              `GRUPO AE POTENZA — CONSOLIDADO MULTI-LOJA (${fiscalStores.length || 'Todas as'} unidade(s))`,
              34,
              nextY + 5,
              { width: contentWidth - 16, ellipsis: true, lineBreak: false },
            );
          doc
            .fillColor('#334155')
            .font('Helvetica')
            .fontSize(7.2)
            .text(`Unidades / CNPJs: ${unitSummary}`, 34, nextY + 18, {
              width: contentWidth - 16,
              ellipsis: true,
              lineBreak: false,
            });
          doc.restore();
          nextY += 38;
        }
      }

      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(7.5)
        .text(`Filtros aplicados: ${filterSummary}`, 26, nextY, {
          width: contentWidth,
          ellipsis: true,
          lineBreak: false,
        });
      doc.y = nextY + 14;
    };

    const drawTableHeader = () => {
      const startY = doc.y;
      doc.save();
      doc.rect(26, startY, contentWidth, 18).fill('#F1F5F9');
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(6.9);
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

    const drawSectionBlock = (opts: {
      title: string;
      bannerBg: string;
      bannerFg: string;
      rows: OrderDto[];
      subtotalText: string;
    }) => {
      if (doc.y > doc.page.height - 120) {
        doc.addPage();
        drawHeader(false);
      }

      const secY = doc.y;
      doc.save();
      doc.rect(26, secY, contentWidth, 18).fill(opts.bannerBg);
      doc
        .fillColor(opts.bannerFg)
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .text(opts.title, 34, secY + 5, { width: contentWidth - 16, lineBreak: false });
      doc.restore();
      doc.y = secY + 20;

      if (opts.rows.length === 0) {
        doc
          .fillColor('#64748B')
          .font('Helvetica')
          .fontSize(7.8)
          .text(
            'Nenhuma Ordem de Servico encontrada neste bloco para o filtro aplicado.',
            34,
            doc.y + 4,
          );
        doc.y += 22;
      } else {
        drawTableHeader();
        const rowHeight = 28;
        for (let i = 0; i < opts.rows.length; i += 1) {
          const row = opts.rows[i]!;
          if (doc.y > doc.page.height - 84) {
            doc.addPage();
            drawHeader(false);
            drawTableHeader();
          }

          const rowY = doc.y;
          const isCanceled = row.status === OrderStatus.CANCELADO;
          if (i % 2 === 1) {
            doc.save();
            doc.rect(26, rowY - 1, contentWidth, rowHeight).fill('#F8FAFC');
            doc.restore();
          }

          doc
            .fillColor(isCanceled ? '#94A3B8' : '#0F172A')
            .font('Helvetica')
            .fontSize(6.6);
          let x = 28;
          for (const col of columns) {
            doc.text(col.value(row), x, rowY + 3, {
              width: col.width - 4,
              height: rowHeight - 4,
              align: col.align ?? 'left',
              ellipsis: true,
              lineGap: 1.5,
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
      }

      // Linha de subtotal do bloco
      if (doc.y > doc.page.height - 62) {
        doc.addPage();
        drawHeader(false);
      }
      const subY = doc.y + 2;
      doc.save();
      doc.rect(26, subY, contentWidth, 20).fill('#E2E8F0');
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(7.6)
        .text(opts.subtotalText, 34, subY + 6, { width: contentWidth - 16, lineBreak: false });
      doc.restore();
      doc.y = subY + 28;
    };

    drawHeader(true);

    // BLOCO 1 — OPERACOES DE VENDA
    const salesSubParts = [
      `SUBTOTAL VENDAS — Ativas: ${salesTotals.activeCount} O.S.${salesTotals.canceledCount > 0 ? ` (${salesTotals.canceledCount} cancelada(s) excluida(s))` : ''}`,
    ];
    if (canSeeGross) {
      salesSubParts.push(`Faturamento: ${formatCentsToBrl(salesTotals.grossCents)}`);
    }
    if (isGestor) {
      salesSubParts.push(`Valor RC (70%): ${formatCentsToBrl(salesTotals.rcCents)}`);
      salesSubParts.push(`Lucro Liquido (30%): ${formatCentsToBrl(salesTotals.profitCents)}`);
    }

    drawSectionBlock({
      title: `BLOCO 1 — OPERACOES DE VENDA (${saleOrders.length} registro(s))`,
      bannerBg: '#0F172A',
      bannerFg: '#F8FAFC',
      rows: saleOrders,
      subtotalText: salesSubParts.join('   |   '),
    });

    // BLOCO 2 — OPERACOES DE CORTESIA
    const courtesySubParts = [
      `SUBTOTAL CORTESIAS — Ativas: ${courtesyTotals.activeCount} O.S.${courtesyTotals.canceledCount > 0 ? ` (${courtesyTotals.canceledCount} cancelada(s) excluida(s))` : ''}`,
    ];
    if (canSeeGross) {
      courtesySubParts.push(`Valor: ${formatCentsToBrl(courtesyTotals.grossCents)}`);
    }
    if (isGestor) {
      courtesySubParts.push(`RC Absorvido (100%): ${formatCentsToBrl(courtesyTotals.rcCents)}`);
      courtesySubParts.push('Margem: 0,0% (R$ 0,00)');
    }

    drawSectionBlock({
      title: `BLOCO 2 — OPERACOES DE CORTESIA (${courtesyOrders.length} registro(s))`,
      bannerBg: '#C2410C',
      bannerFg: '#FFFFFF',
      rows: courtesyOrders,
      subtotalText: courtesySubParts.join('   |   '),
    });

    // QUADRO CONSOLIDADO FINAL (desconsiderando CANCELADO nos totais financeiros)
    if (doc.y > doc.page.height - 68) {
      doc.addPage();
      drawHeader(false);
    }

    const totalActive = salesTotals.activeCount + courtesyTotals.activeCount;
    const totalCanceled = salesTotals.canceledCount + courtesyTotals.canceledCount;
    const totalGrossCents = salesTotals.grossCents + courtesyTotals.grossCents;
    const totalRcCents = salesTotals.rcCents + courtesyTotals.rcCents;
    const totalProfitCents = salesTotals.profitCents; // Cortesia = 0% lucro
    const effectiveMarginPct = calculateRatioPercent(totalProfitCents, totalGrossCents);

    const consY = doc.y + 4;
    doc.save();
    doc.rect(26, consY, contentWidth, 26).fill('#020617');
    doc.fillColor('#F8FAFC').font('Helvetica-Bold').fontSize(8);
    const consolidatedParts = [
      `QUADRO CONSOLIDADO — Vendas: ${salesTotals.activeCount} | Cortesias: ${courtesyTotals.activeCount} | Total Ativas: ${totalActive}${totalCanceled > 0 ? ` (${totalCanceled} cancelada(s) fora dos totais)` : ''}`,
    ];
    if (canSeeGross) {
      consolidatedParts.push(`Total Geral: ${formatCentsToBrl(totalGrossCents)}`);
    }
    if (isGestor) {
      consolidatedParts.push(`RC Total: ${formatCentsToBrl(totalRcCents)}`);
      consolidatedParts.push(
        `Lucro Liquido: ${formatCentsToBrl(totalProfitCents)} (${effectiveMarginPct}%)`,
      );
    }
    doc.text(consolidatedParts.join('   |   '), 34, consY + 8, {
      width: contentWidth - 16,
      lineBreak: false,
      ellipsis: true,
    });
    doc.restore();

    // Rodape paginado
    const range = doc.bufferedPageRange();
    for (let p = 0; p < range.count; p += 1) {
      doc.switchToPage(p);
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(7.5)
        .text(
          `Gestao de Servicos AE Potenza · Relatorio Oficial · Pagina ${p + 1} de ${range.count}`,
          26,
          doc.page.height - 24,
          { width: contentWidth, align: 'right' },
        );
    }

    doc.end();
  });
}
