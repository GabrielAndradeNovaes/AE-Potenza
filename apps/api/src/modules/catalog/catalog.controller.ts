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
import { type PaginatedResponse, type ServiceCatalogItemDto, UserRole } from '@potenza/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { CatalogService } from './catalog.service';
import { CreateCatalogServiceDto } from './dto/create-catalog-service.dto';
import { ListCatalogQueryDto } from './dto/list-catalog.query.dto';
import { UpdateCatalogServiceDto } from './dto/update-catalog-service.dto';
import { UpdateCatalogStatusDto } from './dto/update-catalog-status.dto';

@Controller({ path: 'catalog/services', version: '1' })
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListCatalogQueryDto,
  ): Promise<PaginatedResponse<ServiceCatalogItemDto>> {
    return this.catalogService.list(actor, query);
  }

  @Post()
  @Roles(UserRole.GESTOR)
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateCatalogServiceDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ServiceCatalogItemDto> {
    return this.catalogService.create(actor, dto, meta);
  }

  @Patch(':id')
  @Roles(UserRole.GESTOR)
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCatalogServiceDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ServiceCatalogItemDto> {
    return this.catalogService.update(actor, id, dto, meta);
  }

  @Patch(':id/status')
  @Roles(UserRole.GESTOR)
  updateStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCatalogStatusDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ServiceCatalogItemDto> {
    return this.catalogService.updateStatus(actor, id, dto, meta);
  }
}
