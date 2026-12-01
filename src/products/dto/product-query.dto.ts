import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';

export const PRODUCT_SORT_OPTIONS = [
  'price',
  '-price',
  'createdAt',
  '-createdAt',
  'name',
  '-name',
  '-averageRating',
] as const;

export type ProductSortOption = (typeof PRODUCT_SORT_OPTIONS)[number];

const toBoolean = ({ value }: { value: unknown }) => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return undefined;
};

export class ProductQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Filter by category ID or slug',
    example: 'electronics',
  })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ description: 'Minimum price in cents', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({ description: 'Maximum price in cents', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({ description: 'Only return items with stock > 0' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  inStock?: boolean;

  @ApiPropertyOptional({ description: 'Search name and description' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    enum: PRODUCT_SORT_OPTIONS,
    default: '-createdAt',
  })
  @IsOptional()
  @IsIn(PRODUCT_SORT_OPTIONS)
  sort: ProductSortOption = '-createdAt';
}

export class AdminProductQueryDto extends ProductQueryDto {
  @ApiPropertyOptional({
    description: 'Filter by active status (omit to include both active and inactive)',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isActive?: boolean;
}
