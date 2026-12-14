import { Controller, Get } from '@nestjs/common';
import type { StoresScopeResponseDto } from '@potenza/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { StoresService } from './stores.service';

@Controller({ path: 'stores', version: '1' })
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  @Get()
  findAllScoped(@CurrentUser() user: AuthenticatedUser): Promise<StoresScopeResponseDto> {
    return this.storesService.findScopedHierarchy(user);
  }
}
