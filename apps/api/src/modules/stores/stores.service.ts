import { Injectable } from '@nestjs/common';
import type { BrandWithStoresDto, StoreSummaryDto, StoresScopeResponseDto } from '@potenza/shared';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class StoresService {
  constructor(private readonly prisma: PrismaService) {}

  async findScopedHierarchy(actor: AuthenticatedUser): Promise<StoresScopeResponseDto> {
    const dbStores = await this.prisma.store.findMany({
      where: {
        isActive: true,
        brand: { isActive: true },
        ...(actor.allStores ? {} : { id: { in: actor.storeIds } }),
      },
      include: {
        brand: {
          select: { id: true, code: true, name: true },
        },
      },
      orderBy: [{ brand: { name: 'asc' } }, { name: 'asc' }],
    });

    const stores: StoreSummaryDto[] = dbStores.map((store) => ({
      id: store.id,
      code: store.code,
      name: store.name,
      timezone: store.timezone,
      brandId: store.brand.id,
      brandCode: store.brand.code,
      brandName: store.brand.name,
    }));

    const brandMap = new Map<string, BrandWithStoresDto>();
    for (const store of stores) {
      let brandGroup = brandMap.get(store.brandId);
      if (!brandGroup) {
        brandGroup = {
          id: store.brandId,
          code: store.brandCode,
          name: store.brandName,
          stores: [],
        };
        brandMap.set(store.brandId, brandGroup);
      }
      brandGroup.stores.push(store);
    }

    return {
      allStores: actor.allStores,
      brands: Array.from(brandMap.values()),
      stores,
    };
  }
}
