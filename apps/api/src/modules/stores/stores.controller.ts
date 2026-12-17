import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { type StoreSummaryDto, type StoresScopeResponseDto, UserRole } from '@potenza/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import {
  CreateStoreDto,
  ListStoresQueryDto,
  UpdateStoreDto,
  UpdateStoreStatusDto,
} from './dto/stores.dto';
import { StoresService } from './stores.service';

@Controller({ path: 'stores', version: '1' })
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  @Get()
  findAllScoped(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListStoresQueryDto,
  ): Promise<StoresScopeResponseDto> {
    return this.storesService.findScopedHierarchy(user, query.includeInactive === 'true');
  }

  @Post()
  @Roles(UserRole.GESTOR)
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateStoreDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<StoreSummaryDto> {
    return this.storesService.create(actor, dto, meta);
  }

  @Patch(':id')
  @Roles(UserRole.GESTOR)
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStoreDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<StoreSummaryDto> {
    return this.storesService.update(actor, id, dto, meta);
  }

  @Patch(':id/status')
  @Roles(UserRole.GESTOR)
  updateStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStoreStatusDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<StoreSummaryDto> {
    return this.storesService.updateStatus(actor, id, dto, meta);
  }
}
