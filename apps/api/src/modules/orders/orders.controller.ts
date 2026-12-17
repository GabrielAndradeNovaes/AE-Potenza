import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  type BoardResponseDto,
  type CreateOrderResponseDto,
  type OrderDetailDto,
  type OrderDto,
  type OrdersListResponseDto,
  UserRole,
} from '@potenza/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { BoardOrdersQueryDto } from './dto/board-orders.query.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersQueryDto } from './dto/list-orders.query.dto';
import { TransitionOrderDto } from './dto/transition-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { OrdersService } from './orders.service';

@Controller({ path: 'orders', version: '1' })
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('board')
  getBoard(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: BoardOrdersQueryDto,
  ): Promise<BoardResponseDto> {
    return this.ordersService.getBoard(actor, query);
  }

  @Get('export/csv')
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR, UserRole.CONSULTOR)
  async exportCsv(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListOrdersQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.ordersService.exportCsv(actor, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ordens-de-servico-potenza.csv"');
    res.status(HttpStatus.OK).send(csv);
  }

  @Get('export/pdf')
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  async exportPdf(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListOrdersQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const pdfBuffer = await this.ordersService.exportPdf(actor, query);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="ordens-de-servico-potenza.pdf"');
    res.setHeader('Cache-Control', 'no-store');
    res.status(HttpStatus.OK).send(pdfBuffer);
  }

  @Get()
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListOrdersQueryDto,
  ): Promise<OrdersListResponseDto> {
    return this.ordersService.list(actor, query);
  }

  @Get(':id')
  findById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderDetailDto> {
    return this.ordersService.findById(actor, id);
  }

  @Post()
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CreateOrderResponseDto> {
    return this.ordersService.create(actor, dto, idempotencyKey, meta);
  }

  @Patch(':id')
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<OrderDto> {
    return this.ordersService.update(actor, id, dto, meta);
  }

  @Post(':id/transition')
  @Roles(UserRole.GESTOR, UserRole.INSTALADOR)
  @HttpCode(HttpStatus.OK)
  transition(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionOrderDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<OrderDto> {
    return this.ordersService.transitionStatus(actor, id, dto, meta);
  }

  @Post(':id/cancel')
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<OrderDto> {
    return this.ordersService.cancel(actor, id, dto, meta);
  }
}
