import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import Stripe from 'stripe';
import { OrdersService } from '../orders/orders.service.js';
import {
  Order,
  OrderDocument,
  OrderStatus,
} from '../orders/schemas/order.schema.js';

export const STRIPE_CLIENT = Symbol('STRIPE_CLIENT');

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly webhookSecret: string | undefined;

  constructor(
    private readonly config: ConfigService,
    private readonly ordersService: OrdersService,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @Optional() @Inject(STRIPE_CLIENT) private readonly stripe: Stripe | null,
  ) {
    this.webhookSecret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
  }

  async createPaymentIntent(userId: string, orderId: string) {
    if (!this.stripe) {
      throw new ServiceUnavailableException(
        'Stripe is not configured. Set STRIPE_SECRET_KEY.',
      );
    }

    const order = await this.orderModel.findById(orderId);
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.user.toString() !== userId) {
      throw new ForbiddenException('You can only pay for your own orders');
    }
    if (order.status !== OrderStatus.Pending) {
      throw new BadRequestException(
        `Cannot create payment intent for order in "${order.status}" status`,
      );
    }
    if (order.total <= 0) {
      throw new BadRequestException(
        'Zero-total orders do not require a Stripe payment intent',
      );
    }

    const intent = await this.stripe.paymentIntents.create({
      amount: order.total,
      currency: 'usd',
      metadata: {
        orderId: order.id,
        userId,
      },
    });

    order.paymentIntentId = intent.id;
    await order.save();

    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      amount: order.total,
      currency: 'usd',
    };
  }

  async handleWebhook(
    signature: string | undefined,
    rawBody: Buffer | undefined,
  ) {
    if (!this.stripe || !this.webhookSecret) {
      throw new ServiceUnavailableException(
        'Stripe webhook is not configured. Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET.',
      );
    }
    if (!signature || !rawBody) {
      throw new BadRequestException('Missing Stripe signature or raw body');
    }

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.webhookSecret,
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Invalid webhook signature';
      throw new BadRequestException(`Webhook Error: ${message}`);
    }

    switch (event.type) {
      case 'payment_intent.succeeded': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await this.ordersService.markPaidByPaymentIntent(paymentIntent.id);
        break;
      }
      case 'payment_intent.payment_failed': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        const reason =
          paymentIntent.last_payment_error?.message ?? 'Payment failed';
        this.logger.warn(
          `Stripe payment_intent.payment_failed for ${paymentIntent.id}: ${reason}`,
        );
        await this.ordersService.recordPaymentFailure(paymentIntent.id, reason);
        break;
      }
      case 'payment_intent.canceled': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await this.ordersService.cancelByPaymentIntent(paymentIntent.id);
        break;
      }
      default:
        break;
    }

    return { received: true };
  }
}
