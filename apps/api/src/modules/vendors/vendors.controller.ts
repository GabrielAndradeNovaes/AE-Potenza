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
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  type PaginatedResponse,
  UserRole,
  type VendorCsvImportReportDto,
  type VendorListItemDto,
  type VendorLookupItemDto,
} from '@potenza/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { DomainException } from '../../common/exceptions/domain.exception';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { CreateVendorDto } from './dto/create-vendor.dto';
import { ListVendorsQueryDto } from './dto/list-vendors.query.dto';
import { LookupVendorsQueryDto } from './dto/lookup-vendors.query.dto';
import { QuickCreateVendorDto } from './dto/quick-create-vendor.dto';
import { UpdateVendorStatusDto } from './dto/update-vendor-status.dto';
import { UpdateVendorDto } from './dto/update-vendor.dto';
import { VendorsService } from './vendors.service';

const MAX_CSV_UPLOAD_BYTES = 2 * 1024 * 1024;

@Controller({ path: 'vendors', version: '1' })
export class VendorsController {
  constructor(private readonly vendorsService: VendorsService) {}

  @Get('lookup')
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  lookup(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: LookupVendorsQueryDto,
  ): Promise<VendorLookupItemDto[]> {
    return this.vendorsService.lookup(actor, query);
  }

  @Post('quick-create')
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  @HttpCode(HttpStatus.CREATED)
  quickCreate(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: QuickCreateVendorDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<VendorLookupItemDto> {
    return this.vendorsService.quickCreate(actor, dto, meta);
  }

  @Get('template-csv')
  @Roles(UserRole.GESTOR)
  templateCsv(@Res() res: Response): void {
    const csv = this.vendorsService.buildTemplateCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="modelo-vendedores-potenza.csv"');
    res.status(HttpStatus.OK).send(csv);
  }

  @Get('export-csv')
  @Roles(UserRole.GESTOR)
  async exportCsv(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListVendorsQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.vendorsService.exportCsv(actor, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vendedores-pix-potenza.csv"');
    res.status(HttpStatus.OK).send(csv);
  }

  @Post('import-csv')
  @Roles(UserRole.GESTOR)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_CSV_UPLOAD_BYTES },
    }),
  )
  importCsv(
    @CurrentUser() actor: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<VendorCsvImportReportDto> {
    if (!file) {
      throw new DomainException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VENDOR_CSV_FILE_REQUIRED',
        title: 'Arquivo obrigatório',
        detail: 'Anexe um arquivo .csv para realizar a importação.',
      });
    }
    return this.vendorsService.importCsv(actor, file.buffer, meta);
  }

  @Get()
  @Roles(UserRole.GESTOR)
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListVendorsQueryDto,
  ): Promise<PaginatedResponse<VendorListItemDto>> {
    return this.vendorsService.list(actor, query);
  }

  @Post()
  @Roles(UserRole.GESTOR)
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateVendorDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<VendorListItemDto> {
    return this.vendorsService.create(actor, dto, meta);
  }

  @Patch(':id')
  @Roles(UserRole.GESTOR)
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVendorDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<VendorListItemDto> {
    return this.vendorsService.update(actor, id, dto, meta);
  }

  @Patch(':id/status')
  @Roles(UserRole.GESTOR)
  updateStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVendorStatusDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<VendorListItemDto> {
    return this.vendorsService.updateStatus(actor, id, dto, meta);
  }
}
