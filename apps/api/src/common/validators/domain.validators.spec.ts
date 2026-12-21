import 'reflect-metadata';
import {
  OrderType,
  ServiceCategory,
  UserRole,
  VendorCommissionMode,
  VendorRoleType,
} from '@potenza/shared';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateCatalogServiceDto } from '../../modules/catalog/dto/create-catalog-service.dto';
import { UpdateCatalogServiceDto } from '../../modules/catalog/dto/update-catalog-service.dto';
import { UpdateCommissionSettingsDto } from '../../modules/commissions/dto/commissions.dto';
import { CreateOrderDto } from '../../modules/orders/dto/create-order.dto';
import { CreateStoreDto } from '../../modules/stores/dto/stores.dto';
import { CreateUserDto } from '../../modules/users/dto/create-user.dto';
import { CreateVendorDto } from '../../modules/vendors/dto/create-vendor.dto';
import { QuickCreateVendorDto } from '../../modules/vendors/dto/quick-create-vendor.dto';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('Domain DTO Validators (defense-in-depth)', () => {
  it('rejects CreateUserDto when CPF contains letters, symbols or invalid length', async () => {
    const base = {
      fullName: 'Colaborador Teste',
      email: 'teste@potenza.com.br',
      password: 'Password2026',
      role: UserRole.VENDEDOR,
      allStores: false,
      storeIds: [VALID_UUID],
    };

    for (const invalidCpf of ['abc12345678', '123.456.789-ab', '12345', '123456789012', 'abc']) {
      const dto = plainToInstance(CreateUserDto, { ...base, cpf: invalidCpf });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'cpf')).toBe(true);
    }

    for (const validFormatCpf of ['52998224725', '529.982.247-25']) {
      const dto = plainToInstance(CreateUserDto, { ...base, cpf: validFormatCpf });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    }
  });

  it('rejects CreateCatalogServiceDto and UpdateCatalogServiceDto on non-numeric, negative, scientific or overflow prices', async () => {
    for (const invalidPrice of [
      'abc',
      '12e5',
      '-10.00',
      '+10.00',
      'NaN',
      'Infinity',
      '10.123',
      '10,50',
      '99999999999.99',
    ]) {
      const createDto = plainToInstance(CreateCatalogServiceDto, {
        name: 'Vitrificacao Premium',
        category: ServiceCategory.GERAL,
        defaultPrice: invalidPrice,
      });
      const createErrors = await validate(createDto);
      expect(createErrors.some((e) => e.property === 'defaultPrice')).toBe(true);

      const updateDto = plainToInstance(UpdateCatalogServiceDto, {
        defaultPrice: invalidPrice,
      });
      const updateErrors = await validate(updateDto);
      expect(updateErrors.some((e) => e.property === 'defaultPrice')).toBe(true);
    }

    for (const validPrice of ['0', '0.00', '450', '450.5', '1250.99']) {
      const dto = plainToInstance(CreateCatalogServiceDto, {
        name: 'Vitrificacao Premium',
        category: ServiceCategory.GERAL,
        defaultPrice: validPrice,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    }
  });

  it('rejects CreateStoreDto on invalid CNPJ format, free-text phone or invalid stateRegistration', async () => {
    const base = {
      brandId: VALID_UUID,
      code: 'FIAT_TEST',
      name: 'FIAT TEST',
    };

    const badCnpj = await validate(
      plainToInstance(CreateStoreDto, { ...base, cnpj: '11.222.333/0001-aa' }),
    );
    expect(badCnpj.some((e) => e.property === 'cnpj')).toBe(true);

    const badPhone = await validate(
      plainToInstance(CreateStoreDto, { ...base, phone: 'ligar amanha' }),
    );
    expect(badPhone.some((e) => e.property === 'phone')).toBe(true);

    const badIe = await validate(
      plainToInstance(CreateStoreDto, { ...base, stateRegistration: 'IE@#INVALIDA' }),
    );
    expect(badIe.some((e) => e.property === 'stateRegistration')).toBe(true);

    const valid = await validate(
      plainToInstance(CreateStoreDto, {
        ...base,
        cnpj: '06.990.590/0001-23',
        phone: '(21) 99999-8888',
        stateRegistration: 'ISENTO',
      }),
    );
    expect(valid).toHaveLength(0);
  });

  it('rejects percentage > 100 or invalid fixed amount in CommissionSettings and Vendor DTOs while allowing alphanumeric Pix keys', async () => {
    for (const badPct of ['100.01', '150.00', '999.99', '-5.00', '5e1', 'abc']) {
      const settingsErrors = await validate(
        plainToInstance(UpdateCommissionSettingsDto, {
          acPercentage: badPct,
          veicPercentage: '2.00',
        }),
      );
      expect(settingsErrors.some((e) => e.property === 'acPercentage')).toBe(true);

      const vendorErrors = await validate(
        plainToInstance(CreateVendorDto, {
          name: 'Carlos AC',
          roleType: VendorRoleType.AC,
          pixKey: 'carlos.ac@potenza.com.br',
          commissionMode: VendorCommissionMode.PERCENT,
          commissionRatePct: badPct,
          allStores: true,
          storeIds: [],
        }),
      );
      expect(vendorErrors.some((e) => e.property === 'commissionRatePct')).toBe(true);
    }

    const badQuickFixed = await validate(
      plainToInstance(QuickCreateVendorDto, {
        name: 'Maria AC',
        roleType: VendorRoleType.AC,
        pixKey: 'chave-aleatoria-uuid-1234',
        storeId: VALID_UUID,
        commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
        commissionFixedAmount: '-50.00',
      }),
    );
    expect(badQuickFixed.some((e) => e.property === 'commissionFixedAmount')).toBe(true);

    const validVendor = await validate(
      plainToInstance(CreateVendorDto, {
        name: 'Carlos AC',
        cpf: '529.982.247-25',
        roleType: VendorRoleType.AC,
        pixKey: 'carlos.ac@potenza.com.br',
        commissionMode: VendorCommissionMode.PERCENT,
        commissionRatePct: '100.00',
        allStores: true,
        storeIds: [],
      }),
    );
    expect(validVendor).toHaveLength(0);
  });

  it('rejects invalid unitPrice and free-text customerPhone in CreateOrderDto while preserving alphanumeric refs', async () => {
    const invalidOrder = await validate(
      plainToInstance(CreateOrderDto, {
        storeId: VALID_UUID,
        orderType: OrderType.VENDA,
        externalOrderRef: 'DEMO-2601',
        rcReference: 'RC-841',
        vehicleModel: 'Jeep Compass',
        vehiclePlate: 'ABC1D23',
        customerPhone: 'chamar no zap',
        serviceDate: '2027-01-10',
        deliveryDate: '2027-01-12',
        deliveryTime: '14:00',
        items: [{ serviceId: VALID_UUID, quantity: 1, unitPrice: '12e3' }],
      }),
    );
    expect(invalidOrder.some((e) => e.property === 'customerPhone')).toBe(true);
    expect(invalidOrder.some((e) => e.property === 'items')).toBe(true);

    const validOrder = await validate(
      plainToInstance(CreateOrderDto, {
        storeId: VALID_UUID,
        orderType: OrderType.VENDA,
        externalOrderRef: 'DEMO-2601',
        rcReference: 'RC-841',
        vehicleModel: 'Jeep Compass',
        vehiclePlate: 'ABC1D23',
        customerPhone: '(21) 98888-7777',
        serviceDate: '2027-01-10',
        deliveryDate: '2027-01-12',
        deliveryTime: '14:00',
        items: [{ serviceId: VALID_UUID, quantity: 2, unitPrice: '690.00' }],
      }),
    );
    expect(validOrder).toHaveLength(0);
  });
});
