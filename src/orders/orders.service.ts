import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import { Cart, CartDocument } from '../cart/schemas/cart.schema.js';
import { PaginatedResult } from '../common/dto/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { Product, ProductDocument } from '../products/schemas/product.schema.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import {
  OrderQueryDto,
  UpdateOrderStatusDto,
} from './dto/update-order-status.dto.js';
import { Order, OrderDocument, OrderStatus } from './schemas/order.schema.js';

const ALLOWED_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.Pending]: [OrderStatus.Paid, OrderStatus.Cancelled],
  [OrderStatus.Paid]: [OrderStatus.Shipped, OrderStatus.Cancelled],
  [OrderStatus.Shipped]: [OrderStatus.Delivered],
  [OrderStatus.Delivered]: [],
  [OrderStatus.Cancelled]: [],
};

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(Cart.name) private readonly cartModel: Model<CartDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    private readonly couponsService: CouponsService,
    private readonly configService: ConfigService,
  ) {}

  async checkout(userId: string, dto: CheckoutDto) {
    const userObjectId = new Types.ObjectId(userId);
    const cart = await this.cartModel.findOne({ user: userObjectId });

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException('Your cart is empty');
    }

    const productIds = cart.items.map((item) => item.product);
    const products = await this.productModel
      .find({ _id: { $in: productIds } })
      .lean();
    const productMap = new Map(
      products.map((product) => [product._id.toString(), product]),
    );

    const orderItems: Array<{
      product: Types.ObjectId;
      name: string;
      price: number;
      quantity: number;
    }> = [];
    let subtotal = 0;

    for (const cartItem of cart.items) {
      const product = productMap.get(cartItem.product.toString());
      if (!product || !product.isActive) {
        throw new BadRequestException(
          'One or more products in your cart are no longer available',
        );
      }
      if (product.stock < cartItem.quantity) {
        throw new ConflictException(
          `Insufficient stock for ${product.name}. Available: ${product.stock}`,
        );
      }

      orderItems.push({
        product: product._id,
        name: product.name,
        price: product.price,
        quantity: cartItem.quantity,
      });
      subtotal += product.price * cartItem.quantity;
    }

    let discount = 0;
    let normalizedCouponCode: string | undefined;
    if (dto.couponCode?.trim()) {
      const validated = await this.couponsService.validateAndCalculate(
        dto.couponCode,
        subtotal,
      );
      discount = validated.discount;
      normalizedCouponCode = validated.coupon.code;
    }

    const decremented: Array<{ productId: Types.ObjectId; quantity: number }> =
      [];
    let couponConsumed = false;
    let order: OrderDocument;

    try {
      for (const item of orderItems) {
        const updated = await this.productModel.findOneAndUpdate(
          {
            _id: item.product,
            isActive: true,
            stock: { $gte: item.quantity },
          },
          { $inc: { stock: -item.quantity } },
          { returnDocument: 'after' },
        );

        if (!updated) {
          throw new ConflictException(
            `Insufficient stock for ${item.name} while completing checkout`,
          );
        }
        decremented.push({ productId: item.product, quantity: item.quantity });
      }

      if (normalizedCouponCode) {
        await this.couponsService.consumeCoupon(normalizedCouponCode);
        couponConsumed = true;
      }

      const total = Math.max(0, subtotal - discount);
      order = await this.orderModel.create({
        user: userObjectId,
        items: orderItems,
        status: OrderStatus.Pending,
        subtotal,
        discount,
        total,
        couponCode: normalizedCouponCode,
        shippingAddress: dto.shippingAddress,
      });
    } catch (error) {
      await this.restoreStock(decremented);
      if (couponConsumed && normalizedCouponCode) {
        await this.couponsService.releaseCoupon(normalizedCouponCode);
      }
      throw error;
    }

    try {
      await this.cartModel.updateOne(
        { user: userObjectId },
        { $set: { items: [] } },
      );
    } catch (error) {
      this.logger.warn(
        `Order ${order.id} created, but failed to clear cart for user ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return order;
  }

  async findMyOrders(
    userId: string,
    query: OrderQueryDto,
  ): Promise<PaginatedResult<Order>> {
    const { page, limit, status } = query;
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = {
      user: new Types.ObjectId(userId),
    };
    if (status) {
      filter.status = status;
    }

    const [data, total] = await Promise.all([
      this.orderModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.orderModel.countDocuments(filter),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findAll(query: OrderQueryDto): Promise<PaginatedResult<Order>> {
    const { page, limit, status } = query;
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = {};
    if (status) {
      filter.status = status;
    }

    const [data, total] = await Promise.all([
      this.orderModel
        .find(filter)
        .populate('user', 'fullName email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.orderModel.countDocuments(filter),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findOneForUser(orderId: string, userId: string, role: Role) {
    const order = await this.orderModel
      .findById(orderId)
      .populate('user', 'fullName email')
      .lean();
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const ownerId =
      typeof order.user === 'object' &&
      order.user !== null &&
      '_id' in order.user
        ? (order.user as { _id: Types.ObjectId })._id.toString()
        : String(order.user);

    if (role !== Role.Admin && ownerId !== userId) {
      throw new ForbiddenException('You do not have access to this order');
    }

    return order;
  }

  async cancelOrder(orderId: string, userId: string) {
    const order = await this.orderModel.findOneAndUpdate(
      {
        _id: orderId,
        user: new Types.ObjectId(userId),
        status: OrderStatus.Pending,
      },
      { $set: { status: OrderStatus.Cancelled } },
      { returnDocument: 'after' },
    );

    if (!order) {
      const existing = await this.orderModel.findById(orderId).lean();
      if (!existing) {
        throw new NotFoundException('Order not found');
      }
      if (existing.user.toString() !== userId) {
        throw new ForbiddenException('You can only cancel your own orders');
      }
      throw new BadRequestException(
        `Cannot cancel order in "${existing.status}" status`,
      );
    }

    await this.restoreOrderInventory(order);
    return order;
  }

  /**
   * Transitions order status for admin operations.
   * Note: Cancelling a previously paid order restores product stock and coupon usage,
   * but does not automatically issue a Stripe refund (handle refunds separately if needed).
   */
  async updateStatus(orderId: string, dto: UpdateOrderStatusDto) {
    const order = await this.orderModel.findById(orderId);
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status === dto.status) {
      return order;
    }

    const allowed = ALLOWED_STATUS_TRANSITIONS[order.status];
    if (!allowed.includes(dto.status)) {
      throw new BadRequestException(
        `Cannot transition order from "${order.status}" to "${dto.status}"`,
      );
    }

    order.status = dto.status;
    if (dto.status === OrderStatus.Paid && !order.paidAt) {
      order.paidAt = new Date();
    }
    await order.save();

    if (dto.status === OrderStatus.Cancelled) {
      await this.restoreOrderInventory(order);
    }

    return order;
  }

  async markPaidByPaymentIntent(paymentIntentId: string): Promise<void> {
    await this.orderModel.updateOne(
      {
        paymentIntentId,
        status: OrderStatus.Pending,
      },
      {
        $set: {
          status: OrderStatus.Paid,
          paidAt: new Date(),
        },
        $unset: { lastPaymentError: '' },
      },
    );
  }

  async recordPaymentFailure(
    paymentIntentId: string,
    reason: string,
  ): Promise<void> {
    await this.orderModel.updateOne(
      {
        paymentIntentId,
        status: OrderStatus.Pending,
      },
      {
        $set: { lastPaymentError: reason },
      },
    );
  }

  async cancelByPaymentIntent(paymentIntentId: string): Promise<void> {
    const order = await this.orderModel.findOneAndUpdate(
      {
        paymentIntentId,
        status: OrderStatus.Pending,
      },
      { $set: { status: OrderStatus.Cancelled } },
      { returnDocument: 'after' },
    );

    if (order) {
      await this.restoreOrderInventory(order);
    }
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async cancelExpiredPendingOrders(): Promise<number> {
    const ttlMinutes =
      this.configService.get<number>('PENDING_ORDER_TTL_MINUTES') ?? 30;
    const cutoff = new Date(Date.now() - ttlMinutes * 60_000);

    const expired = await this.orderModel
      .find({
        status: OrderStatus.Pending,
        createdAt: { $lte: cutoff },
      })
      .select('_id')
      .lean();

    let cancelledCount = 0;
    for (const candidate of expired) {
      const cancelled = await this.orderModel.findOneAndUpdate(
        { _id: candidate._id, status: OrderStatus.Pending },
        { $set: { status: OrderStatus.Cancelled } },
        { returnDocument: 'after' },
      );

      if (cancelled) {
        await this.restoreOrderInventory(cancelled);
        cancelledCount += 1;
      }
    }

    if (cancelledCount > 0) {
      this.logger.log(
        `Cancelled ${cancelledCount} expired pending order(s) older than ${ttlMinutes} minutes`,
      );
    }

    return cancelledCount;
  }

  private async restoreOrderInventory(order: OrderDocument): Promise<void> {
    await this.restoreStock(
      order.items.map((item) => ({
        productId: item.product,
        quantity: item.quantity,
      })),
    );
    if (order.couponCode) {
      await this.couponsService.releaseCoupon(order.couponCode);
    }
  }

  private async restoreStock(
    items: Array<{ productId: Types.ObjectId; quantity: number }>,
  ): Promise<void> {
    await Promise.all(
      items.map((item) =>
        this.productModel.updateOne(
          { _id: item.productId },
          { $inc: { stock: item.quantity } },
        ),
      ),
    );
  }
}
