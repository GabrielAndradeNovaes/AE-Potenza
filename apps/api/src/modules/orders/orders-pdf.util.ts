import {
  type OrderDto,
  POTENZA_TIMEZONE,
  UserRole,
  formatCentsToBrl,
  parseDecimalToCents,
} from '@potenza/shared';
import PDFDocument from 'pdfkit';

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

function buildColumnsForRole(role: UserRole): PdfColumn[] {
  const isGestor = role === UserRole.GESTOR;
  const canSeeGross = role === UserRole.GESTOR || role === UserRole.VENDEDOR;

  const base: PdfColumn[] = [
    { label: 'O.S.', width: 46, value: (r) => `#${r.orderNumber}` },
    { label: 'Loja', width: 72, value: (r) => r.storeName },
    { label: 'Fila', width: 58, value: (r) => r.serviceCategory },
    {
      label: 'Veiculo / Ref',
      width: isGestor ? 112 : canSeeGross ? 148 : 180,
      value: (r) => {
        const ref = r.vehiclePlate || r.vehicleChassis || r.externalOrderRef || '';
        return ref ? `${r.vehicleModel} (${ref})` : r.vehicleModel;
      },
    },
    {
      label: 'Servicos',
      width: isGestor ? 144 : canSeeGross ? 186 : 218,
      value: (r) => r.items.map((i) => i.serviceName).join(', '),
    },
    {
      label: 'Entrega',
      width: 78,
      value: (r) => `${formatDateBr(r.deliveryDate)} ${r.deliveryTime}`,
    },
    { label: 'Tipo', width: 54, value: (r) => r.orderType },
    { label: 'Status', width: 74, value: (r) => r.status },
  ];

  if (canSeeGross) {
    base.push({
      label: 'Valor',
      width: 68,
      align: 'right',
      value: (r) => formatMoneyBr(r.grossAmount),
    });
  }

  if (isGestor) {
    base.push(
      {
        label: 'Valor RC',
        width: 68,
        align: 'right',
        value: (r) => formatMoneyBr(r.rcAmount),
      },
      {
        label: 'Lucro Liq.',
        width: 68,
        align: 'right',
        value: (r) => formatMoneyBr(r.netProfit),
      },
    );
  }

  return base;
}

/**
 * Gera relatorio PDF institucional A4 Paisagem respeitando rigorosamente o Payload Stripping por perfil.
 */
export async function generateOrdersLandscapePdf(params: {
  orders: OrderDto[];
  actorRole: UserRole;
  actorName: string;
  filterSummary: string;
}): Promise<Buffer> {
  const { orders, actorRole, actorName, filterSummary } = params;
  const columns = buildColumnsForRole(actorRole);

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

    const drawHeader = () => {
      doc.save();
      doc.rect(0, 0, pageWidth, 54).fill('#020617');
      doc.rect(0, 54, pageWidth, 3).fill('#EA580C');
      doc
        .fillColor('#F8FAFC')
        .font('Helvetica-Bold')
        .fontSize(13)
        .text('AE POTENZA — RELATORIO DE ORDENS DE SERVICO', 26, 14);
      doc
        .fillColor('#CBD5E1')
        .font('Helvetica')
        .fontSize(8.5)
        .text(
          `Emitido em ${generatedAt} (America/Sao_Paulo) · Por: ${actorName} (${actorRole})`,
          26,
          33,
        );
      doc.restore();

      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(8)
        .text(`Filtros: ${filterSummary}`, 26, 65, { width: contentWidth });
      doc.y = 82;
    };

    const drawTableHeader = () => {
      const startY = doc.y;
      doc.save();
      doc.rect(26, startY, contentWidth, 18).fill('#F1F5F9');
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(7.5);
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

    drawHeader();
    drawTableHeader();

    let grossTotalCents = 0;
    let rcTotalCents = 0;
    let profitTotalCents = 0;

    for (let i = 0; i < orders.length; i += 1) {
      const row = orders[i]!;
      if (row.grossAmount) grossTotalCents += parseDecimalToCents(row.grossAmount);
      if (row.rcAmount) rcTotalCents += parseDecimalToCents(row.rcAmount);
      if (row.netProfit) profitTotalCents += parseDecimalToCents(row.netProfit);

      if (doc.y > doc.page.height - 76) {
        doc.addPage();
        drawHeader();
        drawTableHeader();
      }

      const rowY = doc.y;
      const rowHeight = 20;
      if (i % 2 === 1) {
        doc.save();
        doc.rect(26, rowY - 1, contentWidth, rowHeight).fill('#F8FAFC');
        doc.restore();
      }

      doc.fillColor('#0F172A').font('Helvetica').fontSize(7.2);
      let x = 28;
      for (const col of columns) {
        doc.text(col.value(row), x, rowY + 4, {
          width: col.width - 4,
          height: rowHeight - 4,
          align: col.align ?? 'left',
          ellipsis: true,
        });
        x += col.width;
      }

      doc.y = rowY + rowHeight;
    }

    // Barra de totais (estritamente filtrada pelo perfil!)
    if (doc.y > doc.page.height - 68) {
      doc.addPage();
      drawHeader();
    }

    const totalY = doc.y + 8;
    doc.save();
    doc.rect(26, totalY, contentWidth, 24).fill('#0F172A');
    doc.fillColor('#F8FAFC').font('Helvetica-Bold').fontSize(8.5);
    const totalParts = [`Total de O.S.: ${orders.length}`];
    if (actorRole === UserRole.GESTOR || actorRole === UserRole.VENDEDOR) {
      totalParts.push(`Valor Bruto: ${formatCentsToBrl(grossTotalCents)}`);
    }
    if (actorRole === UserRole.GESTOR) {
      totalParts.push(`Valor RC: ${formatCentsToBrl(rcTotalCents)}`);
      totalParts.push(`Lucro Liquido: ${formatCentsToBrl(profitTotalCents)}`);
    }
    doc.text(totalParts.join('   |   '), 34, totalY + 7, { width: contentWidth - 16 });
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
          `Gestao de Servicos AE Potenza · Documento Interno · Pagina ${p + 1} de ${range.count}`,
          26,
          doc.page.height - 24,
          { width: contentWidth, align: 'right' },
        );
    }

    doc.end();
  });
}
