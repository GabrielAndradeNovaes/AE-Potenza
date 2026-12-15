import './load-env';
import { PrismaClient, ServiceCategory } from '@prisma/client';

const prisma = new PrismaClient();

interface BrandSeed {
  code: string;
  name: string;
  stores: Array<{ code: string; name: string }>;
}

interface ServiceSeed {
  code: string;
  name: string;
  category: ServiceCategory;
  defaultPrice: string;
  estimatedMinutes: number;
}

/**
 * 7 Bandeiras e 16 Concessionarias oficiais do Grupo AE Potenza.
 */
const BRANDS_AND_STORES: BrandSeed[] = [
  {
    code: 'FIAT',
    name: 'FIAT',
    stores: [
      { code: 'FIAT_NP', name: 'FIAT NP' },
      { code: 'FIAT_SG', name: 'FIAT SG' },
      { code: 'FIAT_NC', name: 'FIAT NC' },
      { code: 'FIAT_DC', name: 'FIAT DC' },
      { code: 'FIAT_VR', name: 'FIAT VR' },
    ],
  },
  {
    code: 'JEEP',
    name: 'JEEP',
    stores: [
      { code: 'JEEP_SG', name: 'JEEP SG' },
      { code: 'JEEP_CG', name: 'JEEP CG' },
      { code: 'JEEP_VR', name: 'JEEP VR' },
    ],
  },
  {
    code: 'RAM',
    name: 'RAM',
    stores: [{ code: 'RAM_VR', name: 'RAM VR' }],
  },
  {
    code: 'LEAP',
    name: 'LEAP',
    stores: [
      { code: 'LEAP_NC', name: 'LEAP NC' },
      { code: 'LEAP_BT', name: 'LEAP BT' },
    ],
  },
  {
    code: 'OMODA',
    name: 'OMODA',
    stores: [
      { code: 'OMODA_NI', name: 'OMODA NI' },
      { code: 'OMODA_VR', name: 'OMODA VR' },
      { code: 'OMODA_CF', name: 'OMODA CF' },
    ],
  },
  {
    code: 'MG',
    name: 'MG',
    stores: [{ code: 'MG_RC', name: 'MG RC' }],
  },
  {
    code: 'KIA',
    name: 'KIA',
    stores: [{ code: 'KIA_NI', name: 'KIA NI' }],
  },
];

/**
 * Catalogo oficial exato da AE Potenza: 27 servicos (22 GERAL + 5 INSULFILM).
 * Precos-base iniciais configuraveis pelo GESTOR na Sprint 2.
 */
const OFFICIAL_SERVICES: ServiceSeed[] = [
  // --- CATEGORIA GERAL (22 servicos) ---
  {
    code: 'GER-01',
    name: 'LAVAGEM ( LAVAGEM + SECAGEM + ASPIRAÇÃO )',
    category: ServiceCategory.GERAL,
    defaultPrice: '120.00',
    estimatedMinutes: 45,
  },
  {
    code: 'GER-02',
    name: 'LAVAGEM GERAL (LAVAGEM + SECAGEM + ASPIRAÇÃO + MOTOR)',
    category: ServiceCategory.GERAL,
    defaultPrice: '220.00',
    estimatedMinutes: 90,
  },
  {
    code: 'GER-03',
    name: 'ENCERAMENTO + LAVAGEM GERAL',
    category: ServiceCategory.GERAL,
    defaultPrice: '320.00',
    estimatedMinutes: 120,
  },
  {
    code: 'GER-04',
    name: 'ESPELHAMENTO DA PINTURA + LAVAGEM GERAL',
    category: ServiceCategory.GERAL,
    defaultPrice: '850.00',
    estimatedMinutes: 240,
  },
  {
    code: 'GER-05',
    name: 'POLIMENTO + LAVAGEM GERAL',
    category: ServiceCategory.GERAL,
    defaultPrice: '650.00',
    estimatedMinutes: 180,
  },
  {
    code: 'GER-06',
    name: 'POLIMENTO COM CRISTALIZAÇÃO + LAVAGEM GERAL',
    category: ServiceCategory.GERAL,
    defaultPrice: '790.00',
    estimatedMinutes: 240,
  },
  {
    code: 'GER-07',
    name: 'POLIMENTO DE FAROIS DIANTEIROS',
    category: ServiceCategory.GERAL,
    defaultPrice: '240.00',
    estimatedMinutes: 60,
  },
  {
    code: 'GER-08',
    name: 'VITRIFICACAO + LAVAGEM GERAL',
    category: ServiceCategory.GERAL,
    defaultPrice: '1490.00',
    estimatedMinutes: 360,
  },
  {
    code: 'GER-09',
    name: 'MANUTENÇÃO VITRIFICAÇÃO',
    category: ServiceCategory.GERAL,
    defaultPrice: '450.00',
    estimatedMinutes: 120,
  },
  {
    code: 'GER-10',
    name: 'VITRIFICACAO - VIDRO',
    category: ServiceCategory.GERAL,
    defaultPrice: '290.00',
    estimatedMinutes: 60,
  },
  {
    code: 'GER-11',
    name: 'VITRIFICAÇÃO BANCO DE COURO + HIGIENIZAÇÃO DOS BANCOS',
    category: ServiceCategory.GERAL,
    defaultPrice: '680.00',
    estimatedMinutes: 180,
  },
  {
    code: 'GER-12',
    name: 'VITRIFICAÇÃO FARÓIS E LANTERNAS',
    category: ServiceCategory.GERAL,
    defaultPrice: '320.00',
    estimatedMinutes: 90,
  },
  {
    code: 'GER-13',
    name: 'POLIMENTO DE FAROIS + CRISTALIZAÇÃO DE PARABRISAS',
    category: ServiceCategory.GERAL,
    defaultPrice: '380.00',
    estimatedMinutes: 90,
  },
  {
    code: 'GER-14',
    name: 'POLIMENTO DE FAROIS + CRISTALIZAÇÃO DOS VIDROS LATERAIS',
    category: ServiceCategory.GERAL,
    defaultPrice: '420.00',
    estimatedMinutes: 90,
  },
  {
    code: 'GER-15',
    name: 'REMOÇÃO DE CHUVA ÁCIDA',
    category: ServiceCategory.GERAL,
    defaultPrice: '260.00',
    estimatedMinutes: 60,
  },
  {
    code: 'GER-16',
    name: 'REMOÇÃO DE CHUVA ÁCIDA + CRISTALIZAÇÃO',
    category: ServiceCategory.GERAL,
    defaultPrice: '390.00',
    estimatedMinutes: 90,
  },
  {
    code: 'GER-17',
    name: 'DESCONTAMINAÇÃO DE PINTURA',
    category: ServiceCategory.GERAL,
    defaultPrice: '340.00',
    estimatedMinutes: 90,
  },
  {
    code: 'GER-18',
    name: 'HIGIENIZAÇÃO DE INTERIOR',
    category: ServiceCategory.GERAL,
    defaultPrice: '520.00',
    estimatedMinutes: 180,
  },
  {
    code: 'GER-19',
    name: 'HIDRATACAO DE BANCOS DE COURO',
    category: ServiceCategory.GERAL,
    defaultPrice: '360.00',
    estimatedMinutes: 90,
  },
  {
    code: 'GER-20',
    name: 'IMPERMEABILIZAÇÃO DOS BANCOS (TECIDO)',
    category: ServiceCategory.GERAL,
    defaultPrice: '480.00',
    estimatedMinutes: 120,
  },
  {
    code: 'GER-21',
    name: 'SUPER PROT. DE COURO + HIDRATAÇÃO + HIG. INTERIOR + BIOHIGIENIZAÇÃO',
    category: ServiceCategory.GERAL,
    defaultPrice: '980.00',
    estimatedMinutes: 240,
  },
  {
    code: 'GER-22',
    name: 'HIGIENIZAÇÃO DE INTERIOR COM LIMPEZA DE CARPETE',
    category: ServiceCategory.GERAL,
    defaultPrice: '640.00',
    estimatedMinutes: 240,
  },

  // --- CATEGORIA INSULFILM (5 servicos) ---
  {
    code: 'INS-01',
    name: 'INSULFILM POLIÉSTER TRAS E LATERAIS',
    category: ServiceCategory.INSULFILM,
    defaultPrice: '450.00',
    estimatedMinutes: 90,
  },
  {
    code: 'INS-02',
    name: 'INSULFILM NANO CERÂMICA PARABRISA',
    category: ServiceCategory.INSULFILM,
    defaultPrice: '650.00',
    estimatedMinutes: 60,
  },
  {
    code: 'INS-03',
    name: 'INSULFILM POLIESTER PARA BRISA',
    category: ServiceCategory.INSULFILM,
    defaultPrice: '280.00',
    estimatedMinutes: 45,
  },
  {
    code: 'INS-04',
    name: 'INSULFILM NANO CERÂMICA TRAS E LATERAIS',
    category: ServiceCategory.INSULFILM,
    defaultPrice: '1100.00',
    estimatedMinutes: 120,
  },
  {
    code: 'INS-05',
    name: 'RETIRADA DE INSULFILM',
    category: ServiceCategory.INSULFILM,
    defaultPrice: '180.00',
    estimatedMinutes: 60,
  },
];

async function main(): Promise<void> {
  let brandCount = 0;
  let storeCount = 0;

  for (const brandSeed of BRANDS_AND_STORES) {
    const brand = await prisma.brand.upsert({
      where: { code: brandSeed.code },
      update: { name: brandSeed.name, isActive: true },
      create: { code: brandSeed.code, name: brandSeed.name, isActive: true },
    });
    brandCount += 1;

    for (const storeSeed of brandSeed.stores) {
      await prisma.store.upsert({
        where: { code: storeSeed.code },
        update: {
          brandId: brand.id,
          name: storeSeed.name,
          timezone: 'America/Sao_Paulo',
          isActive: true,
        },
        create: {
          brandId: brand.id,
          code: storeSeed.code,
          name: storeSeed.name,
          timezone: 'America/Sao_Paulo',
          isActive: true,
        },
      });
      storeCount += 1;
    }
  }

  let serviceCount = 0;
  for (const serviceSeed of OFFICIAL_SERVICES) {
    await prisma.serviceCatalog.upsert({
      where: { code: serviceSeed.code },
      update: {
        name: serviceSeed.name,
        category: serviceSeed.category,
        estimatedMinutes: serviceSeed.estimatedMinutes,
      },
      create: {
        code: serviceSeed.code,
        name: serviceSeed.name,
        category: serviceSeed.category,
        defaultPrice: serviceSeed.defaultPrice,
        estimatedMinutes: serviceSeed.estimatedMinutes,
        isActive: true,
      },
    });
    serviceCount += 1;
  }

  await prisma.commissionSetting.upsert({
    where: { scopeKey: 'DEFAULT' },
    update: {},
    create: {
      scopeKey: 'DEFAULT',
      acRatePercent: '5.00',
      veicRatePercent: '2.00',
      courtesyAppliesCommission: false,
    },
  });

  console.warn(
    `[seed] Concluido com sucesso: ${brandCount} bandeiras, ${storeCount} lojas, ${serviceCount} servicos (22 GERAL + 5 INSULFILM) e configuracao padrao de comissoes.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('[seed] Falha ao executar seed oficial:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
