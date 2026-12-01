import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Min, MinLength } from 'class-validator';

export class ValidateCouponDto {
  @ApiProperty({ example: 'WELCOME20' })
  @IsString()
  @MinLength(2)
  code: string;

  @ApiProperty({ example: 10000, description: 'Subtotal in cents', minimum: 0 })
  @IsInt()
  @Min(0)
  subtotal: number;
}
