import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { CouponsService } from '../coupons/coupons.service.js';
import { OrdersService } from './orders.service.js';
import { OrderStatus } from './schemas/order.schema.js';

describe('OrdersService (unit)', () => {
  const createConfigService = () =>
    ({
      get: vi.fn().mockReturnValue(30),
    }) as unknown as ConfigService;

  it('rolls back previously decremented stock and releases coupon if order creation fails', async () => {
    const userId = new Types.ObjectId().toString();
    const prod1 = new Types.ObjectId();

    const cartModel = {
      findOne: vi.fn().mockResolvedValue({
        user: new Types.ObjectId(userId),
        items: [{ product: prod1, quantity: 2 }],
      }),
      updateOne: vi.fn(),
    };

    const productModel = {
      find: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          { _id: prod1, name: 'Keyboard', price: 10000, stock: 10, isActive: true },
        ]),
      }),
      findOneAndUpdate: vi.fn().mockResolvedValueOnce({ _id: prod1, stock: 8 }),
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    const orderModel = {
      create: vi.fn().mockRejectedValue(new Error('DB write failure')),
    };

    const releaseCouponMock = vi.fn().mockResolvedValue(undefined);
    const couponsService = {
      validateAndCalculate: vi.fn().mockResolvedValue({
        coupon: { code: 'SAVE10' },
        discount: 2000,
      }),
      consumeCoupon: vi.fn().mockResolvedValue(undefined),
      releaseCoupon: releaseCouponMock,
    } as unknown as CouponsService;

    const service = new OrdersService(
      orderModel as any,
      cartModel as any,
      productModel as any,
      couponsService,
      createConfigService(),
    );

    await expect(
      service.checkout(userId, {
        couponCode: 'SAVE10',
        shippingAddress: {
          fullName: 'Jane Doe',
          line1: '123 Main St',
          city: 'Cairo',
          postalCode: '11511',
          country: 'EG',
        },
      }),
    ).rejects.toThrow('DB write failure');

    expect(productModel.updateOne).toHaveBeenCalledWith(
      { _id: prod1 },
      { $inc: { stock: 2 } },
    );
    expect(releaseCouponMock).toHaveBeenCalledWith('SAVE10');
    expect(cartModel.updateOne).not.toHaveBeenCalled();
  });

  it('rolls back stock if a subsequent item fails atomic stock check', async () => {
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

    const orderModel = { create: vi.fn() };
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
      createConfigService(),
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
  });

  it('does not roll back stock if cart clearing fails after order creation', async () => {
    const userId = new Types.ObjectId().toString();
    const prod1 = new Types.ObjectId();

    const cartModel = {
      findOne: vi.fn().mockResolvedValue({
        user: new Types.ObjectId(userId),
        items: [{ product: prod1, quantity: 1 }],
      }),
      updateOne: vi.fn().mockRejectedValue(new Error('Transient cart error')),
    };

    const productModel = {
      find: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          { _id: prod1, name: 'Keyboard', price: 10000, stock: 10, isActive: true },
        ]),
      }),
      findOneAndUpdate: vi.fn().mockResolvedValueOnce({ _id: prod1, stock: 9 }),
      updateOne: vi.fn(),
    };

    const createdOrder = { id: 'order-1', status: OrderStatus.Pending };
    const orderModel = {
      create: vi.fn().mockResolvedValue(createdOrder),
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
      createConfigService(),
    );

    const result = await service.checkout(userId, {
      shippingAddress: {
        fullName: 'Jane Doe',
        line1: '123 Main St',
        city: 'Cairo',
        postalCode: '11511',
        country: 'EG',
      },
    });

    expect(result).toBe(createdOrder);
    expect(productModel.updateOne).not.toHaveBeenCalled();
  });

  it('cancels expired pending orders and restores stock + coupon', async () => {
    const expiredOrderId = new Types.ObjectId();
    const prod1 = new Types.ObjectId();

    const orderModel = {
      find: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue([{ _id: expiredOrderId }]),
        }),
      }),
      findOneAndUpdate: vi.fn().mockResolvedValue({
        _id: expiredOrderId,
        status: OrderStatus.Cancelled,
        couponCode: 'WELCOME10',
        items: [{ product: prod1, quantity: 3 }],
      }),
    };

    const productModel = {
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    const releaseCouponMock = vi.fn().mockResolvedValue(undefined);
    const couponsService = {
      releaseCoupon: releaseCouponMock,
    } as unknown as CouponsService;

    const service = new OrdersService(
      orderModel as any,
      {} as any,
      productModel as any,
      couponsService,
      createConfigService(),
    );

    const count = await service.cancelExpiredPendingOrders();
    expect(count).toBe(1);
    expect(productModel.updateOne).toHaveBeenCalledWith(
      { _id: prod1 },
      { $inc: { stock: 3 } },
    );
    expect(releaseCouponMock).toHaveBeenCalledWith('WELCOME10');
  });
});
