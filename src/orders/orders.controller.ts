import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import {
  OrderQueryDto,
  UpdateOrderStatusDto,
} from './dto/update-order-status.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('Orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('checkout')
  @ApiOperation({ summary: 'Checkout current user cart and create an order' })
  checkout(@CurrentUser('sub') userId: string, @Body() dto: CheckoutDto) {
    return this.ordersService.checkout(userId, dto);
  }

  @Get('my')
  @ApiOperation({ summary: 'List orders for the current authenticated user' })
  findMyOrders(
    @CurrentUser('sub') userId: string,
    @Query() query: OrderQueryDto,
  ) {
    return this.ordersService.findMyOrders(userId, query);
  }

  @Roles(Role.Admin)
  @Get()
  @ApiOperation({ summary: 'List all orders (admin only)' })
  findAll(@Query() query: OrderQueryDto) {
    return this.ordersService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get order by ID (owner or admin)' })
  findOne(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ordersService.findOneForUser(id, user.sub, user.role);
  }

  @Patch(':id/cancel')
  @ApiOperation({
    summary: 'Cancel own pending order and restore product stock',
  })
  cancelOrder(
    @Param('id', ParseObjectIdPipe) id: string,
    @CurrentUser('sub') userId: string,
  ) {
    return this.ordersService.cancelOrder(id, userId);
  }

  @Roles(Role.Admin)
  @Patch(':id/status')
  @ApiOperation({ summary: 'Update order status (admin only)' })
  updateStatus(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateStatus(id, dto);
  }
}
