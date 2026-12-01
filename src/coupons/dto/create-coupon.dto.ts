import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CouponType } from '../schemas/coupon.schema.js';

export class CreateCouponDto {
  @ApiProperty({ example: 'WELCOME20' })
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  code: string;

  @ApiProperty({ enum: CouponType, example: CouponType.Percentage })
  @IsEnum(CouponType)
  type: CouponType;

  @ApiProperty({
    example: 20,
    description: 'Percentage (1-100) or fixed amount in cents',
    minimum: 1,
  })
  @IsInt()
  @Min(1)
  value: number;

  @ApiPropertyOptional({
    example: 5000,
    description: 'Minimum order subtotal in cents',
    default: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  minOrderAmount?: number;

  @ApiPropertyOptional({ example: 100, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxUses?: number;

  @ApiPropertyOptional({ example: '2027-12-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
