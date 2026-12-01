import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, SortOrder, Types } from 'mongoose';
import {
  Category,
  CategoryDocument,
} from '../categories/schemas/category.schema.js';
import { PaginatedResult } from '../common/dto/pagination-query.dto.js';
import { isDuplicateKeyError } from '../common/filters/mongo-exception.filter.js';
import { escapeRegex, slugify } from '../common/utils/slugify.js';
import {
  StorageService,
  UploadedImageFile,
} from '../storage/storage.service.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import {
  AdminProductQueryDto,
  ProductQueryDto,
} from './dto/product-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { Product, ProductDocument } from './schemas/product.schema.js';

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    private readonly storageService: StorageService,
  ) {}

  async create(dto: CreateProductDto) {
    await this.ensureCategoryExists(dto.category);

    const slug = slugify(dto.slug ?? dto.name);
    if (!slug) {
      throw new BadRequestException('Product slug cannot be empty');
    }

    try {
      return await this.productModel.create({
        name: dto.name.trim(),
        slug,
        description: dto.description.trim(),
        price: dto.price,
        stock: dto.stock,
        category: new Types.ObjectId(dto.category),
        images: dto.images ?? [],
        isActive: dto.isActive ?? true,
      });
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('Product with this slug already exists');
      }
      throw error;
    }
  }

  async findAllPublic(
    query: ProductQueryDto,
  ): Promise<PaginatedResult<Product>> {
    return this.executeQuery(query, true);
  }

  async findAllAdmin(
    query: AdminProductQueryDto,
  ): Promise<PaginatedResult<Product>> {
    return this.executeQuery(query, query.isActive);
  }

  async findOnePublic(idOrSlug: string) {
    return this.findOneByIdOrSlug(idOrSlug, true);
  }

  async findOneAdmin(idOrSlug: string) {
    return this.findOneByIdOrSlug(idOrSlug, undefined);
  }

  async update(id: string, dto: UpdateProductDto) {
    if (dto.category) {
      await this.ensureCategoryExists(dto.category);
    }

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
    if (dto.price !== undefined) {
      update.price = dto.price;
    }
    if (dto.stock !== undefined) {
      update.stock = dto.stock;
    }
    if (dto.images !== undefined) {
      update.images = dto.images;
    }
    if (dto.isActive !== undefined) {
      update.isActive = dto.isActive;
    }
    if (dto.category !== undefined) {
      update.category = new Types.ObjectId(dto.category);
    }

    try {
      const product = await this.productModel
        .findByIdAndUpdate(id, update, { returnDocument: 'after' })
        .populate('category', 'name slug')
        .lean();
      if (!product) {
        throw new NotFoundException('Product not found');
      }
      return product;
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('Product with this slug already exists');
      }
      throw error;
    }
  }

  async softDelete(id: string) {
    const product = await this.productModel
      .findByIdAndUpdate(
        id,
        { isActive: false },
        { returnDocument: 'after' },
      )
      .lean();
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return { message: 'Product deactivated successfully', product };
  }

  async uploadImages(id: string, files: UploadedImageFile[]) {
    if (!files || files.length === 0) {
      throw new BadRequestException('At least one image file is required');
    }

    const product = await this.productModel.findById(id);
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const uploadedUrls = await Promise.all(
      files.map((file) => this.storageService.uploadProductImage(id, file)),
    );

    product.images.push(...uploadedUrls);
    await product.save();

    return {
      message: 'Images uploaded successfully',
      images: product.images,
    };
  }

  private async executeQuery(
    query: ProductQueryDto,
    isActiveFilter?: boolean,
  ): Promise<PaginatedResult<Product>> {
    const { page, limit, category, minPrice, maxPrice, inStock, search, sort } =
      query;

    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      minPrice > maxPrice
    ) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice');
    }

    const filter: Record<string, unknown> = {};
    if (isActiveFilter !== undefined) {
      filter.isActive = isActiveFilter;
    }

    if (category) {
      if (Types.ObjectId.isValid(category)) {
        filter.category = new Types.ObjectId(category);
      } else {
        const cat = await this.categoryModel
          .findOne({ slug: category.toLowerCase() })
          .select('_id')
          .lean();
        if (!cat) {
          return {
            data: [],
            meta: { total: 0, page, limit, totalPages: 1 },
          };
        }
        filter.category = cat._id;
      }
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceFilter: Record<string, number> = {};
      if (minPrice !== undefined) priceFilter.$gte = minPrice;
      if (maxPrice !== undefined) priceFilter.$lte = maxPrice;
      filter.price = priceFilter;
    }

    if (inStock) {
      filter.stock = { $gt: 0 };
    }

    if (search?.trim()) {
      const pattern = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ name: pattern }, { description: pattern }];
    }

    const sortSpec = this.buildSortSpec(sort);
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.productModel
        .find(filter)
        .populate('category', 'name slug')
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      this.productModel.countDocuments(filter),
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

  private async findOneByIdOrSlug(
    idOrSlug: string,
    isActiveFilter?: boolean,
  ) {
    const filter: Record<string, unknown> = Types.ObjectId.isValid(idOrSlug)
      ? { _id: idOrSlug }
      : { slug: idOrSlug.toLowerCase() };

    if (isActiveFilter !== undefined) {
      filter.isActive = isActiveFilter;
    }

    const product = await this.productModel
      .findOne(filter)
      .populate('category', 'name slug')
      .lean();
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  private async ensureCategoryExists(categoryId: string): Promise<void> {
    const exists = await this.categoryModel.exists({ _id: categoryId });
    if (!exists) {
      throw new BadRequestException('Referenced category does not exist');
    }
  }

  private buildSortSpec(sort: string): Record<string, SortOrder> {
    if (sort.startsWith('-')) {
      return { [sort.slice(1)]: -1 };
    }
    return { [sort]: 1 };
  }
}
