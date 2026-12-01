import { ConflictException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { CouponsService } from '../coupons/coupons.service.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService (unit)', () => {
  it('rolls back previously decremented stock if a subsequent item fails atomic stock check', async () => {
    const userId = new Types.ObjectId().toString();
    const prod1 = new Types.ObjectId();
    const prod2 = new Types.ObjectId();

    const cartModel = {
      findOne: vi.fn().mockResolvedValue({
        user: new Types.ObjectId(userId),
        items: [
          { product: prod1, quantity: 2 },
          { product: prod2, quantity: 5 },
        ],
      }),
      updateOne: vi.fn(),
    };

    const productModel = {
      find: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          { _id: prod1, name: 'Keyboard', price: 10000, stock: 10, isActive: true },
          { _id: prod2, name: 'Mouse', price: 5000, stock: 5, isActive: true },
        ]),
      }),
      findOneAndUpdate: vi
        .fn()
        .mockResolvedValueOnce({ _id: prod1, stock: 8 })
        .mockResolvedValueOnce(null),
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    const orderModel = {
      create: vi.fn(),
    };

    const couponsService = {
      validateAndCalculate: vi.fn(),
      consumeCoupon: vi.fn(),
      releaseCoupon: vi.fn(),
    } as unknown as CouponsService;

    const service = new OrdersService(
      orderModel as any,
      cartModel as any,
      productModel as any,
      couponsService,
    );

    await expect(
      service.checkout(userId, {
        shippingAddress: {
          fullName: 'Jane Doe',
          line1: '123 Main St',
          city: 'Cairo',
          postalCode: '11511',
          country: 'EG',
        },
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(productModel.updateOne).toHaveBeenCalledWith(
      { _id: prod1 },
      { $inc: { stock: 2 } },
    );
    expect(orderModel.create).not.toHaveBeenCalled();
    expect(cartModel.updateOne).not.toHaveBeenCalled();
  });
});
