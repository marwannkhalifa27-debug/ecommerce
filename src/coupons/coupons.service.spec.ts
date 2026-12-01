import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CouponsService } from './coupons.service.js';
import { CouponType } from './schemas/coupon.schema.js';

describe('CouponsService (unit)', () => {
  const createService = (couponDoc: Record<string, unknown> | null) => {
    const couponModel = {
      findOne: vi.fn().mockResolvedValue(couponDoc),
    };
    return new CouponsService(couponModel as any);
  };

  it('calculates percentage discount accurately in cents', async () => {
    const service = createService({
      code: 'SAVE15',
      type: CouponType.Percentage,
      value: 15,
      minOrderAmount: 1000,
      usedCount: 0,
      isActive: true,
    });

    const result = await service.validateAndCalculate('save15', 10000);
    expect(result.discount).toBe(1500);
  });

  it('caps fixed discount at order subtotal', async () => {
    const service = createService({
      code: 'FLAT50',
      type: CouponType.Fixed,
      value: 5000,
      minOrderAmount: 0,
      usedCount: 0,
      isActive: true,
    });

    const result = await service.validateAndCalculate('FLAT50', 3200);
    expect(result.discount).toBe(3200);
  });

  it('rejects expired coupons', async () => {
    const service = createService({
      code: 'OLD',
      type: CouponType.Fixed,
      value: 500,
      minOrderAmount: 0,
      usedCount: 0,
      expiresAt: new Date(Date.now() - 60_000),
      isActive: true,
    });

    await expect(service.validateAndCalculate('OLD', 5000)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
