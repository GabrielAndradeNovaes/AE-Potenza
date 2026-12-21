import './load-env';
import {
  AuditAction,
  POTENZA_TIMEZONE,
  calculateOrderFinancials,
  formatCnpj,
  formatCpf,
  getTodayInSaoPaulo,
  isValidCnpj,
  isValidCpf,
  parseDecimalToCents,
} from '@potenza/shared';
import {
  ApprovalStatus,
  OrderStatus,
  OrderType,
  PixKeyType,
  PrismaClient,
  ServiceCategory,
  UserRole,
  VendorCommissionMode,
  VendorRoleType,
} from '@prisma/client';
import * as argon2 from 'argon2';

/**
 * Trava obrigatoria de seguranca: impede execucao acidental do seed de demonstracao em producao.
 * Em ambientes de homologacao/demo containerizados (onde NODE_ENV=production vem da imagem),
 * exige confirmacao explicita via ALLOW_DEMO_SEED=true ou execucao com NODE_ENV=development.
 */
export function assertNotProductionEnv(
  nodeEnv: string | undefined = process.env.NODE_ENV,
  allowDemoSeed: string | undefined = process.env.ALLOW_DEMO_SEED,
): void {
  const isProduction = nodeEnv?.trim().toLowerCase() === 'production';
  const explicitlyAllowed = allowDemoSeed?.trim().toLowerCase() === 'true';
  if (isProduction && !explicitlyAllowed) {
    throw new Error(
      '[seed:demo] BLOQUEADO POR SEGURANCA: prisma:seed:demo jamais pode ser executado em NODE_ENV=production sem confirmacao explicita (use NODE_ENV=development ou ALLOW_DEMO_SEED=true apenas em homologacao/demo).',
    );
  }
}

function buildValidCnpj(base12: string): string {
  const digits = base12.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(digits[i]) * w1[i]!;
  const d1 = sum % 11 < 2 ? 0 : 11 - (sum % 11);

  const base13 = `${digits}${d1}`;
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  sum = 0;
  for (let i = 0; i < 13; i += 1) sum += Number(base13[i]) * w2[i]!;
  const d2 = sum % 11 < 2 ? 0 : 11 - (sum % 11);

  const full = `${base13}${d2}`;
  if (!isValidCnpj(full)) {
    throw new Error(`Falha ao gerar CNPJ valido para base ${base12}`);
  }
  return full;
}

function buildValidCpf(base9: string): string {
  const digits = base9.replace(/\D/g, '').padStart(9, '0').slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i);
  let d1 = (sum * 10) % 11;
  if (d1 === 10) d1 = 0;

  const base10 = `${digits}${d1}`;
  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(base10[i]) * (11 - i);
  let d2 = (sum * 10) % 11;
  if (d2 === 10) d2 = 0;

  const full = `${base10}${d2}`;
  if (!isValidCpf(full)) {
    throw new Error(`Falha ao gerar CPF valido para base ${base9}`);
  }
  return full;
}

function getSaoPauloNowParts(now: Date = new Date()): {
  dateIso: string;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: POTENZA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const pick = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '00';
  return {
    dateIso: `${pick('year')}-${pick('month')}-${pick('day')}`,
    hour: Number(pick('hour')),
    minute: Number(pick('minute')),
  };
}

function shiftIsoDate(baseIso: string, daysDelta: number): string {
  const d = new Date(`${baseIso}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + daysDelta);
  return d.toISOString().slice(0, 10);
}

function clampToCurrentMonthDate(todayIso: string, daysBack: number): string {
  const monthStart = `${todayIso.slice(0, 7)}-01`;
  const candidate = shiftIsoDate(todayIso, -daysBack);
  return candidate < monthStart ? monthStart : candidate;
}

function isoDateToUtc(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function computeCriticalSlaTime(nowSp: { hour: number; minute: number }): string {
  const targetMinutes = nowSp.hour * 60 + nowSp.minute + 70; // ~1h10 a frente (< 2h => SLA CRITICO)
  if (targetMinutes >= 8 * 60 && targetMinutes <= 23 * 60 + 30) {
    const hh = String(Math.floor(targetMinutes / 60)).padStart(2, '0');
    const mm = String(targetMinutes % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  // Fora do horario comercial: agenda 08:30 de hoje (ja atrasada ou < 2h -> SLA CRITICO garantido)
  return '08:30';
}

interface DemoStoreFiscal {
  brandCode: string;
  brandName: string;
  code: string;
  name: string;
  legalName: string;
  cnpjBase12: string;
  stateRegistration: string;
  address: string;
  phone: string;
  managerName: string;
}

const DEMO_STORES: DemoStoreFiscal[] = [
  {
    brandCode: 'FIAT',
    brandName: 'FIAT',
    code: 'FIAT_NP',
    name: 'FIAT NP',
    legalName: 'Potenza Automoveis Nilo Pecanha Ltda.',
    cnpjBase12: '341205010001',
    stateRegistration: '79.104.210',
    address: 'Av. Nilo Pecanha, 1450 - Centro, Nova Iguacu - RJ, 26215-510',
    phone: '(21) 3779-4100',
    managerName: 'Ricardo Mendes',
  },
  {
    brandCode: 'FIAT',
    brandName: 'FIAT',
    code: 'FIAT_SG',
    name: 'FIAT SG',
    legalName: 'Potenza Automoveis Sao Goncalo Ltda.',
    cnpjBase12: '341205010002',
    stateRegistration: '79.104.228',
    address: 'Rod. Amaral Peixoto, Km 7 - Alcantara, Sao Goncalo - RJ, 24710-500',
    phone: '(21) 3715-4200',
    managerName: 'Fernanda Albuquerque',
  },
  {
    brandCode: 'FIAT',
    brandName: 'FIAT',
    code: 'FIAT_NC',
    name: 'FIAT NC',
    legalName: 'Potenza Automoveis Niteroi Centro Ltda.',
    cnpjBase12: '341205010003',
    stateRegistration: '79.104.236',
    address: 'Av. Feliciano Sodre, 420 - Centro, Niteroi - RJ, 24030-012',
    phone: '(21) 3619-4300',
    managerName: 'Eduardo Vasconcelos',
  },
  {
    brandCode: 'FIAT',
    brandName: 'FIAT',
    code: 'FIAT_DC',
    name: 'FIAT DC',
    legalName: 'Potenza Automoveis Duque de Caxias Ltda.',
    cnpjBase12: '341205010004',
    stateRegistration: '79.104.244',
    address: 'Av. Presidente Kennedy, 2890 - Jardim Primavera, Duque de Caxias - RJ, 25215-260',
    phone: '(21) 3652-4400',
    managerName: 'Aline Costa',
  },
  {
    brandCode: 'FIAT',
    brandName: 'FIAT',
    code: 'FIAT_VR',
    name: 'FIAT VR',
    legalName: 'Potenza Automoveis Volta Redonda Ltda.',
    cnpjBase12: '341205010005',
    stateRegistration: '79.104.252',
    address: 'Av. Amaral Peixoto, 980 - Centro, Volta Redonda - RJ, 27253-220',
    phone: '(24) 3348-4500',
    managerName: 'Marcelo Tavares',
  },
  {
    brandCode: 'JEEP',
    brandName: 'JEEP',
    code: 'JEEP_SG',
    name: 'JEEP SG',
    legalName: 'Potenza Off-Road Sao Goncalo Ltda.',
    cnpjBase12: '412809020001',
    stateRegistration: '81.209.110',
    address: 'Av. Presidente Kennedy, 710 - Estrela do Norte, Sao Goncalo - RJ, 24445-000',
    phone: '(21) 3704-5100',
    managerName: 'Gustavo Nogueira',
  },
  {
    brandCode: 'JEEP',
    brandName: 'JEEP',
    code: 'JEEP_CG',
    name: 'JEEP CG',
    legalName: 'Potenza Off-Road Campo Grande Ltda.',
    cnpjBase12: '412809020002',
    stateRegistration: '81.209.129',
    address: 'Estrada do Mendanha, 1620 - Campo Grande, Rio de Janeiro - RJ, 23087-285',
    phone: '(21) 3402-5200',
    managerName: 'Patricia Farias',
  },
  {
    brandCode: 'JEEP',
    brandName: 'JEEP',
    code: 'JEEP_VR',
    name: 'JEEP VR',
    legalName: 'Potenza Off-Road Volta Redonda Ltda.',
    cnpjBase12: '412809020003',
    stateRegistration: '81.209.137',
    address: 'Rod. Lucio Meira, 3100 - Agua Limpa, Volta Redonda - RJ, 27250-001',
    phone: '(24) 3342-5300',
    managerName: 'Thiago Rezende',
  },
  {
    brandCode: 'RAM',
    brandName: 'RAM',
    code: 'RAM_VR',
    name: 'RAM VR',
    legalName: 'Potenza Heavy Duty Volta Redonda Ltda.',
    cnpjBase12: '458903100001',
    stateRegistration: '82.411.300',
    address: 'Rod. Lucio Meira, 3120 - Agua Limpa, Volta Redonda - RJ, 27250-001',
    phone: '(24) 3342-5400',
    managerName: 'Thiago Rezende',
  },
  {
    brandCode: 'LEAP',
    brandName: 'LEAP',
    code: 'LEAP_NC',
    name: 'LEAP NC',
    legalName: 'Potenza Mobilidade Eletrica Niteroi Ltda.',
    cnpjBase12: '519041200001',
    stateRegistration: '84.512.010',
    address: 'Av. Quintino Bocaiuva, 610 - Sao Francisco, Niteroi - RJ, 24360-022',
    phone: '(21) 3611-6100',
    managerName: 'Camila Duarte',
  },
  {
    brandCode: 'LEAP',
    brandName: 'LEAP',
    code: 'LEAP_BT',
    name: 'LEAP BT',
    legalName: 'Potenza Mobilidade Eletrica Barra Ltda.',
    cnpjBase12: '519041200002',
    stateRegistration: '84.512.029',
    address: 'Av. das Americas, 4820 - Barra da Tijuca, Rio de Janeiro - RJ, 22640-102',
    phone: '(21) 3385-6200',
    managerName: 'Lucas Peixoto',
  },
  {
    brandCode: 'OMODA',
    brandName: 'OMODA',
    code: 'OMODA_NI',
    name: 'OMODA NI',
    legalName: 'Potenza Omoda Jaecoo Nova Iguacu Ltda.',
    cnpjBase12: '534107800001',
    stateRegistration: '85.310.105',
    address: 'Av. Governador Roberto Silveira, 1280 - Centro, Nova Iguacu - RJ, 26210-210',
    phone: '(21) 3773-7100',
    managerName: 'Bruno Lacerda',
  },
  {
    brandCode: 'OMODA',
    brandName: 'OMODA',
    code: 'OMODA_VR',
    name: 'OMODA VR',
    legalName: 'Potenza Omoda Jaecoo Volta Redonda Ltda.',
    cnpjBase12: '534107800002',
    stateRegistration: '85.310.113',
    address: 'Av. dos Trabalhadores, 1540 - Vila Santa Cecilia, Volta Redonda - RJ, 27255-125',
    phone: '(24) 3345-7200',
    managerName: 'Daniela Silveira',
  },
  {
    brandCode: 'OMODA',
    brandName: 'OMODA',
    code: 'OMODA_CF',
    name: 'OMODA CF',
    legalName: 'Potenza Omoda Jaecoo Cabo Frio Ltda.',
    cnpjBase12: '534107800003',
    stateRegistration: '85.310.121',
    address: 'Av. Joaquim Nogueira, 880 - Sao Cristovao, Cabo Frio - RJ, 28909-490',
    phone: '(22) 2645-7300',
    managerName: 'Rodrigo Machado',
  },
  {
    brandCode: 'MG',
    brandName: 'MG',
    code: 'MG_RC',
    name: 'MG RC',
    legalName: 'Potenza MG Motors Recreio Ltda.',
    cnpjBase12: '551204300001',
    stateRegistration: '86.102.440',
    address: 'Av. das Americas, 15900 - Recreio dos Bandeirantes, Rio de Janeiro - RJ, 22790-704',
    phone: '(21) 3418-8100',
    managerName: 'Helena Queiroz',
  },
  {
    brandCode: 'KIA',
    brandName: 'KIA',
    code: 'KIA_NI',
    name: 'KIA NI',
    legalName: 'Potenza Kia Motors Nova Iguacu Ltda.',
    cnpjBase12: '568409100001',
    stateRegistration: '87.405.512',
    address: 'Via Light, 2340 - Centro, Nova Iguacu - RJ, 26215-050',
    phone: '(21) 3776-9100',
    managerName: 'Andreia Pacheco',
  },
];

const OFFICIAL_SERVICES_MIN: Array<{
  code: string;
  name: string;
  category: ServiceCategory;
  defaultPrice: string;
  estimatedMinutes: number;
}> = [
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

const DEMO_PASSWORD = 'Potenza@2026';

const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

async function runSeedDemo(): Promise<void> {
  assertNotProductionEnv(process.env.NODE_ENV, process.env.ALLOW_DEMO_SEED);

  const prisma = new PrismaClient();
  try {
    // 1. Garantir 7 Bandeiras, 16 Lojas com Dados Fiscais Realistas e 27 Servicos
    const storeByCode = new Map<string, { id: string; code: string; name: string }>();

    for (const s of DEMO_STORES) {
      const brand = await prisma.brand.upsert({
        where: { code: s.brandCode },
        update: { name: s.brandName, isActive: true },
        create: { code: s.brandCode, name: s.brandName, isActive: true },
      });

      const validCnpj = buildValidCnpj(s.cnpjBase12);
      const store = await prisma.store.upsert({
        where: { code: s.code },
        update: {
          brandId: brand.id,
          name: s.name,
          legalName: s.legalName,
          cnpj: validCnpj,
          stateRegistration: s.stateRegistration,
          address: s.address,
          phone: s.phone,
          managerName: s.managerName,
          timezone: POTENZA_TIMEZONE,
          isActive: true,
        },
        create: {
          brandId: brand.id,
          code: s.code,
          name: s.name,
          legalName: s.legalName,
          cnpj: validCnpj,
          stateRegistration: s.stateRegistration,
          address: s.address,
          phone: s.phone,
          managerName: s.managerName,
          timezone: POTENZA_TIMEZONE,
          isActive: true,
        },
      });
      storeByCode.set(store.code, { id: store.id, code: store.code, name: store.name });
    }

    const serviceByCode = new Map<
      string,
      { id: string; code: string; name: string; category: ServiceCategory; defaultPrice: string }
    >();
    for (const svc of OFFICIAL_SERVICES_MIN) {
      const saved = await prisma.serviceCatalog.upsert({
        where: { code: svc.code },
        update: {
          name: svc.name,
          category: svc.category,
          estimatedMinutes: svc.estimatedMinutes,
          isActive: true,
        },
        create: {
          code: svc.code,
          name: svc.name,
          category: svc.category,
          defaultPrice: svc.defaultPrice,
          estimatedMinutes: svc.estimatedMinutes,
          isActive: true,
        },
      });
      serviceByCode.set(saved.code, {
        id: saved.id,
        code: saved.code,
        name: saved.name,
        category: saved.category,
        defaultPrice: String(saved.defaultPrice),
      });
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

    // 2. Criar/atualizar 4 usuarios de demonstracao (mustChangePassword = false)
    const passwordHash = await argon2.hash(DEMO_PASSWORD, ARGON2_OPTIONS);

    const demoUsersSpec = [
      {
        fullName: 'Diretor Comercial (Demo)',
        email: 'gestor.demo@aepotenza.com.br',
        cpf: buildValidCpf('529982247'),
        role: UserRole.GESTOR,
        allStores: true,
        storeCodes: [] as string[],
      },
      {
        fullName: 'Juliana Vendas (Demo)',
        email: 'vendedor.demo@aepotenza.com.br',
        cpf: buildValidCpf('111444777'),
        role: UserRole.VENDEDOR,
        allStores: false,
        storeCodes: ['FIAT_NP', 'FIAT_SG'],
      },
      {
        fullName: 'Marcos Oficina (Demo)',
        email: 'instalador.demo@aepotenza.com.br',
        cpf: buildValidCpf('390533447'),
        role: UserRole.INSTALADOR,
        allStores: false,
        storeCodes: ['FIAT_NP'],
      },
      {
        fullName: 'Renata Entrega (Demo)',
        email: 'consultor.demo@aepotenza.com.br',
        cpf: buildValidCpf('714287938'),
        role: UserRole.CONSULTOR,
        allStores: false,
        storeCodes: ['JEEP_VR'],
      },
    ];

    const userByEmail = new Map<string, { id: string; role: UserRole; cpf: string }>();
    for (const u of demoUsersSpec) {
      const existing = await prisma.user.findFirst({
        where: { OR: [{ email: u.email }, { cpf: u.cpf }] },
        select: { id: true },
      });

      const user = existing
        ? await prisma.user.update({
          where: { id: existing.id },
          data: {
            fullName: u.fullName,
            email: u.email,
            passwordHash,
            role: u.role,
            allStores: u.allStores,
            mustChangePassword: false,
            isActive: true,
            failedLoginAttempts: 0,
            lockedUntil: null,
            deletedAt: null,
          },
        })
        : await prisma.user.create({
          data: {
            fullName: u.fullName,
            cpf: u.cpf,
            email: u.email,
            passwordHash,
            role: u.role,
            allStores: u.allStores,
            mustChangePassword: false,
            isActive: true,
          },
        });

      await prisma.userStore.deleteMany({ where: { userId: user.id } });
      if (!u.allStores && u.storeCodes.length > 0) {
        await prisma.userStore.createMany({
          data: u.storeCodes.map((code) => ({
            userId: user.id,
            storeId: storeByCode.get(code)!.id,
          })),
        });
      }

      userByEmail.set(u.email, { id: user.id, role: user.role, cpf: user.cpf });
    }

    const gestorUser = userByEmail.get('gestor.demo@aepotenza.com.br')!;
    const vendedorUser = userByEmail.get('vendedor.demo@aepotenza.com.br')!;
    const instaladorUser = userByEmail.get('instalador.demo@aepotenza.com.br')!;

    // 3. Criar 10 vendedores realistas (cobrindo DEFAULT, PERCENT e FIXED_PER_ORDER)
    const demoVendorsSpec: Array<{
      key: string;
      name: string;
      roleType: VendorRoleType;
      pixKeyType: PixKeyType;
      pixKey: string;
      commissionMode: VendorCommissionMode;
      commissionRatePct: string | null;
      commissionFixedAmount: string | null;
      allStores: boolean;
      storeCodes: string[];
    }> = [
        {
          key: 'carlos_ac',
          name: 'Carlos Henrique AC',
          roleType: VendorRoleType.AC,
          pixKeyType: PixKeyType.EMAIL,
          pixKey: 'carlos.ac@pixdemo.potenza.com.br',
          commissionMode: VendorCommissionMode.PERCENT,
          commissionRatePct: '6.50',
          commissionFixedAmount: null,
          allStores: false,
          storeCodes: ['FIAT_NP', 'FIAT_SG'],
        },
        {
          key: 'marina_veic',
          name: 'Marina Costa Veic',
          roleType: VendorRoleType.VEIC,
          pixKeyType: PixKeyType.PHONE,
          pixKey: '+5521988112201',
          commissionMode: VendorCommissionMode.DEFAULT,
          commissionRatePct: null,
          commissionFixedAmount: null,
          allStores: false,
          storeCodes: ['FIAT_NP', 'FIAT_NC', 'FIAT_DC'],
        },
        {
          key: 'rafael_ac',
          name: 'Rafael Oliveira AC',
          roleType: VendorRoleType.AC,
          pixKeyType: PixKeyType.PHONE,
          pixKey: '+5524999223302',
          commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
          commissionRatePct: null,
          commissionFixedAmount: '120.00',
          allStores: false,
          storeCodes: ['JEEP_VR', 'RAM_VR', 'FIAT_VR'],
        },
        {
          key: 'bianca_ambos',
          name: 'Bianca Nogueira',
          roleType: VendorRoleType.AMBOS,
          pixKeyType: PixKeyType.EMAIL,
          pixKey: 'bianca.nogueira@pixdemo.potenza.com.br',
          commissionMode: VendorCommissionMode.PERCENT,
          commissionRatePct: '7.00',
          commissionFixedAmount: null,
          allStores: false,
          storeCodes: ['JEEP_SG', 'JEEP_CG', 'JEEP_VR'],
        },
        {
          key: 'lucas_veic',
          name: 'Lucas Ferreira Veic',
          roleType: VendorRoleType.VEIC,
          pixKeyType: PixKeyType.PHONE,
          pixKey: '+5521977334403',
          commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
          commissionRatePct: null,
          commissionFixedAmount: '45.00',
          allStores: false,
          storeCodes: ['LEAP_NC', 'LEAP_BT', 'MG_RC'],
        },
        {
          key: 'amanda_ac',
          name: 'Amanda Ribeiro AC',
          roleType: VendorRoleType.AC,
          pixKeyType: PixKeyType.EMAIL,
          pixKey: 'amanda.ribeiro@pixdemo.potenza.com.br',
          commissionMode: VendorCommissionMode.DEFAULT,
          commissionRatePct: null,
          commissionFixedAmount: null,
          allStores: false,
          storeCodes: ['OMODA_NI', 'OMODA_VR', 'OMODA_CF'],
        },
        {
          key: 'diego_ambos',
          name: 'Diego Santoro',
          roleType: VendorRoleType.AMBOS,
          pixKeyType: PixKeyType.EVP,
          pixKey: 'a4b8c2d1-90ef-4123-89ab-0123456789ab',
          commissionMode: VendorCommissionMode.PERCENT,
          commissionRatePct: '5.50',
          commissionFixedAmount: null,
          allStores: true,
          storeCodes: [],
        },
        {
          key: 'patricia_ac',
          name: 'Patricia Lima AC',
          roleType: VendorRoleType.AC,
          pixKeyType: PixKeyType.PHONE,
          pixKey: '+5521985445504',
          commissionMode: VendorCommissionMode.DEFAULT,
          commissionRatePct: null,
          commissionFixedAmount: null,
          allStores: false,
          storeCodes: ['KIA_NI', 'FIAT_NP'],
        },
        {
          key: 'bruno_veic',
          name: 'Bruno Teixeira Veic',
          roleType: VendorRoleType.VEIC,
          pixKeyType: PixKeyType.EMAIL,
          pixKey: 'bruno.teixeira@pixdemo.potenza.com.br',
          commissionMode: VendorCommissionMode.DEFAULT,
          commissionRatePct: null,
          commissionFixedAmount: null,
          allStores: false,
          storeCodes: ['RAM_VR', 'JEEP_VR'],
        },
        {
          key: 'tatiana_ac',
          name: 'Tatiana Moraes AC',
          roleType: VendorRoleType.AC,
          pixKeyType: PixKeyType.PHONE,
          pixKey: '+5522996556605',
          commissionMode: VendorCommissionMode.DEFAULT,
          commissionRatePct: null,
          commissionFixedAmount: null,
          allStores: false,
          storeCodes: ['OMODA_CF', 'MG_RC', 'LEAP_BT'],
        },
      ];

    const vendorByKey = new Map<
      string,
      { id: string; name: string; pixKeyType: PixKeyType; pixKey: string }
    >();

    for (const v of demoVendorsSpec) {
      const existing = await prisma.vendor.findFirst({
        where: { name: { equals: v.name, mode: 'insensitive' } },
        select: { id: true },
      });

      const saved = existing
        ? await prisma.vendor.update({
          where: { id: existing.id },
          data: {
            roleType: v.roleType,
            pixKeyType: v.pixKeyType,
            pixKey: v.pixKey,
            commissionMode: v.commissionMode,
            commissionRatePct: v.commissionRatePct,
            commissionFixedAmount: v.commissionFixedAmount,
            allStores: v.allStores,
            isActive: true,
          },
        })
        : await prisma.vendor.create({
          data: {
            name: v.name,
            roleType: v.roleType,
            pixKeyType: v.pixKeyType,
            pixKey: v.pixKey,
            commissionMode: v.commissionMode,
            commissionRatePct: v.commissionRatePct,
            commissionFixedAmount: v.commissionFixedAmount,
            allStores: v.allStores,
            isActive: true,
          },
        });

      await prisma.vendorStore.deleteMany({ where: { vendorId: saved.id } });
      if (!v.allStores && v.storeCodes.length > 0) {
        await prisma.vendorStore.createMany({
          data: v.storeCodes.map((code) => ({
            vendorId: saved.id,
            storeId: storeByCode.get(code)!.id,
          })),
        });
      }

      vendorByKey.set(v.key, {
        id: saved.id,
        name: saved.name,
        pixKeyType: saved.pixKeyType,
        pixKey: saved.pixKey,
      });
    }

    // 4. Criar 18 Ordens de Servico realistas (idempotentes via externalOrderRef DEMO-2601..DEMO-2618)
    const now = new Date();
    const todayIso = getTodayInSaoPaulo(now);
    const tomorrowIso = shiftIsoDate(todayIso, 1);
    const inTwoDaysIso = shiftIsoDate(todayIso, 2);
    const nowSp = getSaoPauloNowParts(now);
    const criticalTimeToday = computeCriticalSlaTime(nowSp);

    interface DemoOrderSpec {
      ref: string;
      rc: string;
      storeCode: string;
      orderType: OrderType;
      status: OrderStatus;
      vehicleModel: string;
      vehiclePlate: string;
      vehicleColor: string;
      customerName: string;
      serviceDate: string;
      serviceTime: string;
      deliveryDate: string;
      deliveryTime: string;
      isUrgent: boolean;
      urgencyJustification?: string;
      hoursToDelivery?: string;
      serviceCodes: string[];
      vendorAcKey?: string;
      vendorVeicKey?: string;
      createdById: string;
      technicalNotes?: string;
      cancellationReason?: string;
    }

    const demoOrdersSpec: DemoOrderSpec[] = [
      // --- 2 APROVACOES PENDENTES (< 36h) ---
      {
        ref: 'DEMO-2601',
        rc: 'RC-9101',
        storeCode: 'FIAT_NP',
        orderType: OrderType.VENDA,
        status: OrderStatus.AGUARDANDO_APROVACAO,
        vehicleModel: 'Fiat Fastback Impetus T200',
        vehiclePlate: 'RJA4B21',
        vehicleColor: 'Cinza Strato',
        customerName: 'Roberto Campos',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: tomorrowIso,
        deliveryTime: '11:00',
        isUrgent: true,
        urgencyJustification:
          'Cliente viaja amanha as 13h com o carro zero km; faturamento confirmado.',
        hoursToDelivery: '27.00',
        serviceCodes: ['GER-08', 'GER-11'],
        vendorAcKey: 'carlos_ac',
        vendorVeicKey: 'marina_veic',
        createdById: vendedorUser.id,
      },
      {
        ref: 'DEMO-2602',
        rc: 'RC-9102',
        storeCode: 'JEEP_VR',
        orderType: OrderType.VENDA,
        status: OrderStatus.AGUARDANDO_APROVACAO,
        vehicleModel: 'Jeep Compass Longitude TD350',
        vehiclePlate: 'KXZ8F12',
        vehicleColor: 'Preto Carbon',
        customerName: 'Mariana Esteves',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: tomorrowIso,
        deliveryTime: '09:30',
        isUrgent: true,
        urgencyJustification: 'Entrega VIP agendada pela diretoria regional antes das 10h.',
        hoursToDelivery: '25.50',
        serviceCodes: ['INS-04', 'INS-02'],
        vendorAcKey: 'rafael_ac',
        vendorVeicKey: 'bruno_veic',
        createdById: vendedorUser.id,
      },

      // --- 2 VEICULOS EM SLA CRITICO (< 1h30) NO KANBAN (GERAL E INSULFILM) ---
      {
        ref: 'DEMO-2603',
        rc: 'RC-9103',
        storeCode: 'FIAT_NP',
        orderType: OrderType.VENDA,
        status: OrderStatus.EM_EXECUCAO,
        vehicleModel: 'Fiat Toro Ultra 4x4',
        vehiclePlate: 'POT1A03',
        vehicleColor: 'Branco Polar',
        customerName: 'Henrique Salgado',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: todayIso,
        deliveryTime: criticalTimeToday,
        isUrgent: true,
        serviceCodes: ['GER-06'],
        vendorAcKey: 'carlos_ac',
        vendorVeicKey: 'marina_veic',
        createdById: gestorUser.id,
        technicalNotes: 'Etapa de cristalizacao em andamento no box 02.',
      },
      {
        ref: 'DEMO-2604',
        rc: 'RC-9104',
        storeCode: 'FIAT_NP',
        orderType: OrderType.VENDA,
        status: OrderStatus.EM_EXECUCAO,
        vehicleModel: 'Fiat Pulse Abarth',
        vehiclePlate: 'POT2B04',
        vehicleColor: 'Vermelho Montecarlo',
        customerName: 'Carla Nogueira',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: todayIso,
        deliveryTime: criticalTimeToday,
        isUrgent: true,
        serviceCodes: ['INS-04'],
        vendorAcKey: 'patricia_ac',
        createdById: gestorUser.id,
        technicalNotes: 'Pelicula Nano Ceramica aplicada nas laterais; finalizando vigia traseiro.',
      },

      // --- 3 VEICULOS AGENDADOS NO KANBAN ---
      {
        ref: 'DEMO-2605',
        rc: 'RC-9105',
        storeCode: 'FIAT_NP',
        orderType: OrderType.VENDA,
        status: OrderStatus.AGENDADO,
        vehicleModel: 'Fiat Strada Ranch Turbo',
        vehiclePlate: 'POT3C05',
        vehicleColor: 'Prata Bari',
        customerName: 'Sergio Almeida',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: inTwoDaysIso,
        deliveryTime: '15:00',
        isUrgent: false,
        serviceCodes: ['GER-21'],
        vendorAcKey: 'carlos_ac',
        vendorVeicKey: 'marina_veic',
        createdById: vendedorUser.id,
      },
      {
        ref: 'DEMO-2606',
        rc: 'RC-9106',
        storeCode: 'FIAT_SG',
        orderType: OrderType.CORTESIA,
        status: OrderStatus.AGENDADO,
        vehicleModel: 'Fiat Cronos Precision',
        vehiclePlate: 'POT4D06',
        vehicleColor: 'Preto Vulcano',
        customerName: 'Livia Monteiro',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: inTwoDaysIso,
        deliveryTime: '14:00',
        isUrgent: false,
        serviceCodes: ['INS-01'],
        vendorAcKey: 'carlos_ac',
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2607',
        rc: 'RC-9107',
        storeCode: 'JEEP_VR',
        orderType: OrderType.VENDA,
        status: OrderStatus.AGENDADO,
        vehicleModel: 'Jeep Commander Overland',
        vehiclePlate: 'POT5E07',
        vehicleColor: 'Azul Jazz',
        customerName: 'Fabio Rezende',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: inTwoDaysIso,
        deliveryTime: '16:30',
        isUrgent: false,
        serviceCodes: ['GER-08', 'GER-10'],
        vendorAcKey: 'rafael_ac',
        vendorVeicKey: 'bruno_veic',
        createdById: gestorUser.id,
      },

      // --- 9 ORDENS CONCLUIDAS NO MES ATUAL (TODAS AS 7 BANDEIRAS — PRONTAS PARA DASHBOARD + COMISSOES) ---
      {
        ref: 'DEMO-2608',
        rc: 'RC-9108',
        storeCode: 'FIAT_NP',
        orderType: OrderType.VENDA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'Fiat Fastback Limited Edition',
        vehiclePlate: 'POT6F08',
        vehicleColor: 'Branco Banchisa',
        customerName: 'Eduardo Barros',
        serviceDate: clampToCurrentMonthDate(todayIso, 6),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 4),
        deliveryTime: '14:00',
        isUrgent: false,
        serviceCodes: ['GER-08', 'GER-11'],
        vendorAcKey: 'carlos_ac', // PERCENT 6.50%
        vendorVeicKey: 'marina_veic', // DEFAULT 2.00%
        createdById: vendedorUser.id,
        technicalNotes: 'Vitrificacao 9H curada e revisada com lampada de inspecao.',
      },
      {
        ref: 'DEMO-2609',
        rc: 'RC-9109',
        storeCode: 'JEEP_VR',
        orderType: OrderType.VENDA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'Jeep Compass Trailhawk',
        vehiclePlate: 'POT7G09',
        vehicleColor: 'Verde Recon',
        customerName: 'Andre Luiz Siqueira',
        serviceDate: clampToCurrentMonthDate(todayIso, 5),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 3),
        deliveryTime: '16:00',
        isUrgent: false,
        serviceCodes: ['INS-04', 'INS-02'],
        vendorAcKey: 'rafael_ac', // FIXED_PER_ORDER R$ 120.00
        vendorVeicKey: 'bruno_veic', // DEFAULT 2.00%
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2610',
        rc: 'RC-9110',
        storeCode: 'RAM_VR',
        orderType: OrderType.VENDA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'RAM Rampage R/T Hurricane',
        vehiclePlate: 'POT8H10',
        vehicleColor: 'Vermelho Flame',
        customerName: 'Marcio Coutinho',
        serviceDate: clampToCurrentMonthDate(todayIso, 5),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 3),
        deliveryTime: '17:00',
        isUrgent: false,
        serviceCodes: ['GER-08', 'GER-21'],
        vendorAcKey: 'rafael_ac', // FIXED_PER_ORDER R$ 120.00
        vendorVeicKey: 'bruno_veic',
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2611',
        rc: 'RC-9111',
        storeCode: 'LEAP_BT',
        orderType: OrderType.VENDA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'Leapmotor C10 Eletrico',
        vehiclePlate: 'POT9I11',
        vehicleColor: 'Cinza Glacial',
        customerName: 'Fernanda Lemos',
        serviceDate: clampToCurrentMonthDate(todayIso, 4),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 2),
        deliveryTime: '15:00',
        isUrgent: false,
        serviceCodes: ['GER-04', 'GER-10'],
        vendorAcKey: 'diego_ambos', // PERCENT 5.50%
        vendorVeicKey: 'lucas_veic', // FIXED_PER_ORDER R$ 45.00
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2612',
        rc: 'RC-9112',
        storeCode: 'OMODA_NI',
        orderType: OrderType.VENDA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'Omoda E5 EV',
        vehiclePlate: 'POT1J12',
        vehicleColor: 'Azul Pacifico',
        customerName: 'Gabriel Rocha',
        serviceDate: clampToCurrentMonthDate(todayIso, 4),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 2),
        deliveryTime: '13:30',
        isUrgent: false,
        serviceCodes: ['INS-04'],
        vendorAcKey: 'amanda_ac', // DEFAULT 5.00%
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2613',
        rc: 'RC-9113',
        storeCode: 'MG_RC',
        orderType: OrderType.VENDA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'MG4 Electric Luxury',
        vehiclePlate: 'POT2K13',
        vehicleColor: 'Laranja Volcano',
        customerName: 'Renato Magalhaes',
        serviceDate: clampToCurrentMonthDate(todayIso, 3),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 1),
        deliveryTime: '14:30',
        isUrgent: false,
        serviceCodes: ['GER-08'],
        vendorAcKey: 'tatiana_ac', // DEFAULT 5.00%
        vendorVeicKey: 'lucas_veic', // FIXED_PER_ORDER R$ 45.00
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2614',
        rc: 'RC-9114',
        storeCode: 'KIA_NI',
        orderType: OrderType.VENDA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'Kia Sportage EX Prestige',
        vehiclePlate: 'POT3L14',
        vehicleColor: 'Prata Lunar',
        customerName: 'Cristina Medeiros',
        serviceDate: clampToCurrentMonthDate(todayIso, 3),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 1),
        deliveryTime: '16:00',
        isUrgent: false,
        serviceCodes: ['GER-06', 'GER-16'],
        vendorAcKey: 'patricia_ac', // DEFAULT 5.00%
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2615',
        rc: 'RC-9115',
        storeCode: 'JEEP_SG',
        orderType: OrderType.CORTESIA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'Jeep Renegade Altitude',
        vehiclePlate: 'POT4M15',
        vehicleColor: 'Cinza Granite',
        customerName: 'Paulo Cesar Martins',
        serviceDate: clampToCurrentMonthDate(todayIso, 2),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 1),
        deliveryTime: '11:00',
        isUrgent: false,
        serviceCodes: ['INS-01'],
        vendorAcKey: 'bianca_ambos', // PERCENT 7.00% -> 0 em CORTESIA!
        createdById: gestorUser.id,
      },
      {
        ref: 'DEMO-2616',
        rc: 'RC-9116',
        storeCode: 'OMODA_VR',
        orderType: OrderType.CORTESIA,
        status: OrderStatus.CONCLUIDO,
        vehicleModel: 'Jaecoo 7 Prestige',
        vehiclePlate: 'POT5N16',
        vehicleColor: 'Branco Perola',
        customerName: 'Vanessa Moura',
        serviceDate: clampToCurrentMonthDate(todayIso, 2),
        serviceTime: '08:00',
        deliveryDate: clampToCurrentMonthDate(todayIso, 1),
        deliveryTime: '12:00',
        isUrgent: false,
        serviceCodes: ['GER-03'],
        vendorAcKey: 'amanda_ac',
        createdById: gestorUser.id,
      },

      // --- 1 EM_EXECUCAO EXTRA + 1 CANCELADO LOGICO (EXCLUIDO DOS TOTAIS FINANCEIROS) ---
      {
        ref: 'DEMO-2617',
        rc: 'RC-9117',
        storeCode: 'RAM_VR',
        orderType: OrderType.VENDA,
        status: OrderStatus.EM_EXECUCAO,
        vehicleModel: 'RAM 1500 Laramie Night',
        vehiclePlate: 'POT6P17',
        vehicleColor: 'Preto Diamond',
        customerName: 'claudio.agro@empresa.com',
        serviceDate: todayIso,
        serviceTime: '08:00',
        deliveryDate: inTwoDaysIso,
        deliveryTime: '17:00',
        isUrgent: false,
        serviceCodes: ['GER-08', 'GER-12'],
        vendorAcKey: 'rafael_ac',
        vendorVeicKey: 'bruno_veic',
        createdById: gestorUser.id,
        technicalNotes: 'Descontaminacao concluida; iniciando aplicacao de vitrificador.',
      },
      {
        ref: 'DEMO-2618',
        rc: 'RC-9118',
        storeCode: 'FIAT_SG',
        orderType: OrderType.VENDA,
        status: OrderStatus.CANCELADO,
        vehicleModel: 'Fiat Argo Drive 1.0',
        vehiclePlate: 'POT7Q18',
        vehicleColor: 'Branco Banchisa',
        customerName: 'Cliente Desistiu do Pacote',
        serviceDate: clampToCurrentMonthDate(todayIso, 1),
        serviceTime: '08:00',
        deliveryDate: tomorrowIso,
        deliveryTime: '15:00',
        isUrgent: false,
        serviceCodes: ['GER-05'],
        vendorAcKey: 'carlos_ac',
        createdById: vendedorUser.id,
        cancellationReason:
          'Cliente optou por retirar o veiculo sem o pacote de estetica nesta entrega.',
      },
    ];

    let createdOrdersCount = 0;
    for (const spec of demoOrdersSpec) {
      const exists = await prisma.serviceOrder.findFirst({
        where: { externalOrderRef: spec.ref },
        select: { id: true },
      });
      if (exists) {
        continue;
      }

      const store = storeByCode.get(spec.storeCode)!;
      const itemsData = spec.serviceCodes.map((code) => {
        const svc = serviceByCode.get(code)!;
        const unitCents = parseDecimalToCents(svc.defaultPrice);
        return {
          serviceId: svc.id,
          serviceCodeSnapshot: svc.code,
          serviceNameSnapshot: svc.name,
          category: svc.category,
          unitPrice: svc.defaultPrice,
          quantity: 1,
          totalPrice: svc.defaultPrice,
          cents: unitCents,
        };
      });

      const grossCents = itemsData.reduce((acc, i) => acc + i.cents, 0);
      const financials = calculateOrderFinancials(grossCents, spec.orderType);
      const category = itemsData[0]!.category;
      const vAc = spec.vendorAcKey ? (vendorByKey.get(spec.vendorAcKey) ?? null) : null;
      const vVeic = spec.vendorVeicKey ? (vendorByKey.get(spec.vendorVeicKey) ?? null) : null;

      await prisma.$transaction(async (tx) => {
        const order = await tx.serviceOrder.create({
          data: {
            storeId: store.id,
            serviceCategory: category,
            orderType: spec.orderType,
            status: spec.status,
            externalOrderRef: spec.ref,
            rcReference: spec.rc,
            vehicleModel: spec.vehicleModel,
            vehiclePlate: spec.vehiclePlate,
            vehicleColor: spec.vehicleColor,
            customerName: spec.customerName,
            serviceDate: isoDateToUtc(spec.serviceDate),
            serviceTime: spec.serviceTime,
            deliveryDate: isoDateToUtc(spec.deliveryDate),
            deliveryTime: spec.deliveryTime,
            isUrgent: spec.isUrgent,
            urgencyJustification: spec.urgencyJustification ?? null,
            grossAmount: financials.grossAmount,
            rcAmount: financials.rcAmount,
            marginAmount: financials.marginAmount,
            vendorAcId: vAc?.id ?? null,
            vendorAcNameSnapshot: vAc?.name ?? null,
            vendorAcPixTypeSnapshot: vAc?.pixKeyType ?? null,
            vendorAcPixKeySnapshot: vAc?.pixKey ?? null,
            vendorVeicId: vVeic?.id ?? null,
            vendorVeicNameSnapshot: vVeic?.name ?? null,
            vendorVeicPixTypeSnapshot: vVeic?.pixKeyType ?? null,
            vendorVeicPixKeySnapshot: vVeic?.pixKey ?? null,
            technicalNotes: spec.technicalNotes ?? null,
            createdById: spec.createdById,
            assignedInstallerId:
              spec.status === OrderStatus.EM_EXECUCAO || spec.status === OrderStatus.CONCLUIDO
                ? instaladorUser.id
                : null,
            startedAt:
              spec.status === OrderStatus.EM_EXECUCAO || spec.status === OrderStatus.CONCLUIDO
                ? new Date(now.getTime() - 2 * 60 * 60 * 1000)
                : null,
            completedAt:
              spec.status === OrderStatus.CONCLUIDO
                ? new Date(now.getTime() - 30 * 60 * 1000)
                : null,
            canceledAt: spec.status === OrderStatus.CANCELADO ? now : null,
            canceledById: spec.status === OrderStatus.CANCELADO ? gestorUser.id : null,
            cancellationReason: spec.cancellationReason ?? null,
            items: {
              create: itemsData.map((it) => ({
                serviceId: it.serviceId,
                serviceCodeSnapshot: it.serviceCodeSnapshot,
                serviceNameSnapshot: it.serviceNameSnapshot,
                unitPrice: it.unitPrice,
                quantity: it.quantity,
                totalPrice: it.totalPrice,
              })),
            },
          },
        });

        await tx.auditLog.create({
          data: {
            entity: 'service_orders',
            entityId: order.id,
            action: AuditAction.ORDER_CREATED,
            actorId: spec.createdById,
            actorRole: spec.createdById === gestorUser.id ? UserRole.GESTOR : UserRole.VENDEDOR,
            storeId: store.id,
            afterJson: {
              externalOrderRef: spec.ref,
              status: spec.status,
              orderType: spec.orderType,
              grossAmount: financials.grossAmount,
            },
            metadataJson: { source: 'seed-demo' },
          },
        });

        if (spec.status === OrderStatus.AGUARDANDO_APROVACAO) {
          await tx.orderApproval.create({
            data: {
              orderId: order.id,
              storeId: store.id,
              status: ApprovalStatus.PENDENTE,
              requestedById: spec.createdById,
              urgencyJustification:
                spec.urgencyJustification ?? 'Solicitacao urgente < 36h para demonstracao.',
              hoursToDelivery: spec.hoursToDelivery ?? '24.00',
            },
          });
        }

        if (spec.status === OrderStatus.EM_EXECUCAO || spec.status === OrderStatus.CONCLUIDO) {
          await tx.auditLog.create({
            data: {
              entity: 'service_orders',
              entityId: order.id,
              action: AuditAction.ORDER_STATUS_TRANSITIONED,
              actorId: instaladorUser.id,
              actorRole: UserRole.INSTALADOR,
              storeId: store.id,
              beforeJson: { status: OrderStatus.AGENDADO },
              afterJson: {
                status: spec.status,
                technicalNotes: spec.technicalNotes ?? null,
              },
              metadataJson: { source: 'seed-demo' },
            },
          });
        }

        if (spec.status === OrderStatus.CANCELADO) {
          await tx.auditLog.create({
            data: {
              entity: 'service_orders',
              entityId: order.id,
              action: AuditAction.ORDER_CANCELED,
              actorId: gestorUser.id,
              actorRole: UserRole.GESTOR,
              storeId: store.id,
              beforeJson: { status: OrderStatus.AGENDADO },
              afterJson: {
                status: OrderStatus.CANCELADO,
                cancellationReason: spec.cancellationReason,
              },
              metadataJson: { source: 'seed-demo' },
            },
          });
        }
      });

      createdOrdersCount += 1;
    }

    console.warn('\n============================================================================');
    console.warn('  AE POTENZA — SEED DE DEMONSTRACAO CONCLUIDO COM SUCESSO');
    console.warn('============================================================================');
    console.warn(
      `  16 concessionarias com dados fiscais (CNPJs Modulo 11 validos), ex.: FIAT NP (${formatCnpj(buildValidCnpj('341205010001'))})`,
    );
    console.warn('  27 servicos oficiais (22 GERAL + 5 INSULFILM)');
    console.warn(
      '  10 vendedores com Pix + 3 modelos de comissao (Padrao, % Personalizado, Fixo/OS)',
    );
    console.warn(
      `  18 O.S. de demonstracao (${createdOrdersCount} nova(s) criada(s), idempotente): 2 aprovacoes <36h, 2 SLA critico, 9 concluidas p/ Comissoes`,
    );
    console.warn('----------------------------------------------------------------------------');
    console.warn('  CREDENCIAIS PRONTAS PARA DEMONSTRACAO (Senha padrao: Potenza@2026)');
    console.warn('----------------------------------------------------------------------------');
    for (const u of demoUsersSpec) {
      const scopeLabel = u.allStores ? 'Todas as 16 lojas' : u.storeCodes.join(', ');
      console.warn(
        `  [${u.role.padEnd(10)}] ${u.email.padEnd(32)} | CPF: ${formatCpf(u.cpf)} | Escopo: ${scopeLabel}`,
      );
    }
    console.warn('============================================================================\n');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runSeedDemo().catch((error: unknown) => {
    console.error('[seed:demo] Falha ao executar seed de demonstracao:', error);
    process.exitCode = 1;
  });
}
