import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { AppModule } from './app.module.js';
import {
  Category,
  CategoryDocument,
} from './categories/schemas/category.schema.js';
import { Role } from './common/enums/role.enum.js';
import {
  Coupon,
  CouponDocument,
  CouponType,
} from './coupons/schemas/coupon.schema.js';
import { Product, ProductDocument } from './products/schemas/product.schema.js';
import { User, UserDocument } from './users/schemas/user.schema.js';

async function seed() {
  const app = await NestFactory.createApplicationContext(AppModule);

  try {
    const config = app.get(ConfigService);
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const categoryModel = app.get<Model<CategoryDocument>>(
      getModelToken(Category.name),
    );
    const productModel = app.get<Model<ProductDocument>>(
      getModelToken(Product.name),
    );
    const couponModel = app.get<Model<CouponDocument>>(
      getModelToken(Coupon.name),
    );

    const adminEmail = (
      config.get<string>('ADMIN_EMAIL') ?? 'admin@ecommerce.local'
    )
      .toLowerCase()
      .trim();
    const adminPassword =
      config.get<string>('ADMIN_PASSWORD') ?? 'AdminPassword123!';

    const existingAdmin = await userModel.findOne({ email: adminEmail });
    if (!existingAdmin) {
      const hashedPassword = await bcrypt.hash(adminPassword, 10);
      await userModel.create({
        email: adminEmail,
        password: hashedPassword,
        fullName: 'Store Admin',
        role: Role.Admin,
      });
      console.log(`Created admin user: ${adminEmail}`);
    } else {
      console.log(`Admin user already exists: ${adminEmail}`);
    }

    const categoriesSeed = [
      {
        name: 'Electronics',
        slug: 'electronics',
        description: 'Keyboards, audio gear, and everyday tech accessories.',
      },
      {
        name: 'Apparel',
        slug: 'apparel',
        description: 'Comfortable everyday clothing and essentials.',
      },
      {
        name: 'Home & Living',
        slug: 'home-living',
        description: 'Desk setups, lighting, and modern home accessories.',
      },
    ];

    const categoryMap = new Map<string, CategoryDocument>();
    for (const cat of categoriesSeed) {
      const doc = await categoryModel.findOneAndUpdate(
        { slug: cat.slug },
        { $setOnInsert: cat },
        { upsert: true, returnDocument: 'after' },
      );
      categoryMap.set(cat.slug, doc);
    }

    const productsSeed = [
      {
        name: 'Mechanical Keyboard 75%',
        slug: 'mechanical-keyboard-75',
        description:
          'Hot-swappable 75% wireless mechanical keyboard with aluminum frame.',
        price: 12999,
        stock: 30,
        categorySlug: 'electronics',
        images: [],
      },
      {
        name: 'Noise-Cancelling Headphones',
        slug: 'noise-cancelling-headphones',
        description:
          'Over-ear wireless headphones with 40-hour battery life and USB-C charging.',
        price: 19999,
        stock: 20,
        categorySlug: 'electronics',
        images: [],
      },
      {
        name: 'Heavyweight Cotton Hoodie',
        slug: 'heavyweight-cotton-hoodie',
        description: '420gsm organic cotton fleece pullover hoodie.',
        price: 6800,
        stock: 50,
        categorySlug: 'apparel',
        images: [],
      },
      {
        name: 'Minimalist LED Desk Lamp',
        slug: 'minimalist-led-desk-lamp',
        description:
          'Dimmable aluminum LED desk lamp with adjustable color temperature.',
        price: 5499,
        stock: 40,
        categorySlug: 'home-living',
        images: [],
      },
    ];

    for (const item of productsSeed) {
      const category = categoryMap.get(item.categorySlug);
      if (!category) continue;
      await productModel.findOneAndUpdate(
        { slug: item.slug },
        {
          $setOnInsert: {
            name: item.name,
            slug: item.slug,
            description: item.description,
            price: item.price,
            stock: item.stock,
            category: category._id,
            images: item.images,
            isActive: true,
          },
        },
        { upsert: true, returnDocument: 'after' },
      );
    }

    await couponModel.findOneAndUpdate(
      { code: 'WELCOME10' },
      {
        $setOnInsert: {
          code: 'WELCOME10',
          type: CouponType.Percentage,
          value: 10,
          minOrderAmount: 2000,
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );

    console.log('Seed completed successfully');
  } finally {
    await app.close();
  }
}

await seed();
