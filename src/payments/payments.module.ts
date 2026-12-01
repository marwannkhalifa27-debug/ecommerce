import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService, STRIPE_CLIENT } from './payments.service.js';

@Module({
  imports: [OrdersModule],
  controllers: [PaymentsController],
  providers: [
    {
      provide: STRIPE_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Stripe | null => {
        const secretKey = config.get<string>('STRIPE_SECRET_KEY');
        return secretKey ? new Stripe(secretKey) : null;
      },
    },
    PaymentsService,
  ],
})
export class PaymentsModule {}
