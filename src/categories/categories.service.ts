import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PaginatedResult,
  PaginationQueryDto,
} from '../common/dto/pagination-query.dto.js';
import { isDuplicateKeyError } from '../common/filters/mongo-exception.filter.js';
import { slugify } from '../common/utils/slugify.js';
import { Product, ProductDocument } from '../products/schemas/product.schema.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { Category, CategoryDocument } from './schemas/category.schema.js';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
  ) {}

  async create(dto: CreateCategoryDto) {
    const slug = slugify(dto.slug ?? dto.name);
    if (!slug) {
      throw new ConflictException('Category slug cannot be empty');
    }

    try {
      return await this.categoryModel.create({
        name: dto.name.trim(),
        slug,
        description: dto.description?.trim(),
      });
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(
          'Category with this name or slug already exists',
        );
      }
      throw error;
    }
  }

  async findAll(
    query: PaginationQueryDto,
  ): Promise<PaginatedResult<Category>> {
    const { page, limit } = query;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.categoryModel
        .find()
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.categoryModel.countDocuments(),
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

  async findOne(idOrSlug: string) {
    const filter = Types.ObjectId.isValid(idOrSlug)
      ? { _id: idOrSlug }
      : { slug: idOrSlug.toLowerCase() };
    const category = await this.categoryModel.findOne(filter).lean();
    if (!category) {
      throw new NotFoundException('Category not found');
    }
    return category;
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const update: Record<string, unknown> = {};
    if (dto.name !== undefined) {
      update.name = dto.name.trim();
      if (dto.slug === undefined) {
        update.slug = slugify(dto.name);
      }
    }
    if (dto.slug !== undefined) {
      update.slug = slugify(dto.slug);
    }
    if (dto.description !== undefined) {
      update.description = dto.description.trim();
    }

    try {
      const category = await this.categoryModel
        .findByIdAndUpdate(id, update, { returnDocument: 'after' })
        .lean();
      if (!category) {
        throw new NotFoundException('Category not found');
      }
      return category;
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(
          'Category with this name or slug already exists',
        );
      }
      throw error;
    }
  }

  async remove(id: string) {
    const hasProducts = await this.productModel.exists({ category: id });
    if (hasProducts) {
      throw new ConflictException(
        'Cannot delete category while products are assigned to it',
      );
    }

    const deleted = await this.categoryModel.findByIdAndDelete(id).lean();
    if (!deleted) {
      throw new NotFoundException('Category not found');
    }
    return { message: 'Category deleted successfully' };
  }
}
