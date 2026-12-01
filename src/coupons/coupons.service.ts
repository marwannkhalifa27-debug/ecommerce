import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PaginatedResult,
  PaginationQueryDto,
} from '../common/dto/pagination-query.dto.js';
import { isDuplicateKeyError } from '../common/filters/mongo-exception.filter.js';
import { CreateCouponDto } from './dto/create-coupon.dto.js';
import { UpdateCouponDto } from './dto/update-coupon.dto.js';
import {
  Coupon,
  CouponDocument,
  CouponType,
} from './schemas/coupon.schema.js';

@Injectable()
export class CouponsService {
  constructor(
    @InjectModel(Coupon.name)
    private readonly couponModel: Model<CouponDocument>,
  ) {}

  async create(dto: CreateCouponDto) {
    if (dto.type === CouponType.Percentage && dto.value > 100) {
      throw new BadRequestException('Percentage coupon value cannot exceed 100');
    }

    try {
      return await this.couponModel.create({
        code: dto.code.trim().toUpperCase(),
        type: dto.type,
        value: dto.value,
        minOrderAmount: dto.minOrderAmount ?? 0,
        maxUses: dto.maxUses,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : undefined,
        isActive: dto.isActive ?? true,
      });
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('Coupon code already exists');
      }
      throw error;
    }
  }

  async findAll(query: PaginationQueryDto): Promise<PaginatedResult<Coupon>> {
    const { page, limit } = query;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.couponModel
        .find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.couponModel.countDocuments(),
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

  async update(id: string, dto: UpdateCouponDto) {
    if (
      dto.type === CouponType.Percentage &&
      dto.value !== undefined &&
      dto.value > 100
    ) {
      throw new BadRequestException('Percentage coupon value cannot exceed 100');
    }

    const update: Record<string, unknown> = {};
    if (dto.code !== undefined) {
      update.code = dto.code.trim().toUpperCase();
    }
    if (dto.type !== undefined) {
      update.type = dto.type;
    }
    if (dto.value !== undefined) {
      update.value = dto.value;
    }
    if (dto.minOrderAmount !== undefined) {
      update.minOrderAmount = dto.minOrderAmount;
    }
    if (dto.maxUses !== undefined) {
      update.maxUses = dto.maxUses;
    }
    if (dto.isActive !== undefined) {
      update.isActive = dto.isActive;
    }
    if (dto.expiresAt !== undefined) {
      update.expiresAt = new Date(dto.expiresAt);
    }

    try {
      const coupon = await this.couponModel
        .findByIdAndUpdate(id, update, { returnDocument: 'after' })
        .lean();
      if (!coupon) {
        throw new NotFoundException('Coupon not found');
      }
      if (coupon.type === CouponType.Percentage && coupon.value > 100) {
        throw new BadRequestException(
          'Percentage coupon value cannot exceed 100',
        );
      }
      return coupon;
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('Coupon code already exists');
      }
      throw error;
    }
  }

  async remove(id: string) {
    const deleted = await this.couponModel.findByIdAndDelete(id).lean();
    if (!deleted) {
      throw new NotFoundException('Coupon not found');
    }
    return { message: 'Coupon deleted successfully' };
  }

  async validateAndCalculate(
    code: string,
    subtotal: number,
  ): Promise<{ coupon: CouponDocument; discount: number }> {
    const normalized = code.trim().toUpperCase();
    const coupon = await this.couponModel.findOne({ code: normalized });

    if (!coupon || !coupon.isActive) {
      throw new BadRequestException('Invalid or inactive coupon code');
    }

    if (coupon.expiresAt && coupon.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Coupon has expired');
    }

    if (coupon.maxUses !== undefined && coupon.usedCount >= coupon.maxUses) {
      throw new BadRequestException('Coupon usage limit reached');
    }

    if (subtotal < coupon.minOrderAmount) {
      throw new BadRequestException(
        `Minimum order subtotal of ${coupon.minOrderAmount} cents is required for this coupon`,
      );
    }

    const discount =
      coupon.type === CouponType.Percentage
        ? Math.min(subtotal, Math.round((subtotal * coupon.value) / 100))
        : Math.min(subtotal, coupon.value);

    return { coupon, discount };
  }

  async consumeCoupon(code: string): Promise<void> {
    const normalized = code.trim().toUpperCase();
    const updated = await this.couponModel.findOneAndUpdate(
      {
        code: normalized,
        isActive: true,
        $or: [
          { maxUses: { $exists: false } },
          { maxUses: null },
          { $expr: { $lt: ['$usedCount', '$maxUses'] } },
        ],
      },
      { $inc: { usedCount: 1 } },
      { returnDocument: 'after' },
    );

    if (!updated) {
      throw new ConflictException('Coupon is no longer available');
    }
  }

  async releaseCoupon(code: string): Promise<void> {
    await this.couponModel.updateOne(
      { code: code.trim().toUpperCase(), usedCount: { $gt: 0 } },
      { $inc: { usedCount: -1 } },
    );
  }
}
