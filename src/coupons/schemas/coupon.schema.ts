import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum CouponType {
  Percentage = 'percentage',
  Fixed = 'fixed',
}

@Schema({ timestamps: true, strictQuery: true })
export class Coupon {
  @Prop({ required: true, unique: true, uppercase: true, trim: true })
  code: string;

  @Prop({ type: String, enum: Object.values(CouponType), required: true })
  type: CouponType;

  /**
   * Percentage (1-100) or fixed discount in integer cents
   */
  @Prop({ required: true, min: 1 })
  value: number;

  @Prop({ default: 0, min: 0 })
  minOrderAmount: number;

  @Prop({ min: 1 })
  maxUses?: number;

  @Prop({ default: 0, min: 0 })
  usedCount: number;

  @Prop()
  expiresAt?: Date;

  @Prop({ default: true })
  isActive: boolean;
}

export type CouponDocument = HydratedDocument<Coupon>;
export const CouponSchema = SchemaFactory.createForClass(Coupon);
