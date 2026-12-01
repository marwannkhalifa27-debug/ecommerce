import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { Category } from '../../categories/schemas/category.schema.js';

@Schema({ timestamps: true, strictQuery: true })
export class Product {
  @Prop({ required: true, trim: true, maxlength: 150 })
  name: string;

  @Prop({
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    maxlength: 180,
  })
  slug: string;

  @Prop({ required: true, trim: true, maxlength: 5000 })
  description: string;

  /**
   * Stored in integer cents (e.g. 1999 = $19.99)
   */
  @Prop({ required: true, min: 0 })
  price: number;

  @Prop({ required: true, min: 0, default: 0 })
  stock: number;

  @Prop({ type: Types.ObjectId, ref: Category.name, required: true, index: true })
  category: Types.ObjectId;

  @Prop({ type: [String], default: [] })
  images: string[];

  @Prop({ default: true, index: true })
  isActive: boolean;

  @Prop({ default: 0, min: 0, max: 5 })
  averageRating: number;

  @Prop({ default: 0, min: 0 })
  reviewCount: number;
}

export type ProductDocument = HydratedDocument<Product>;
export const ProductSchema = SchemaFactory.createForClass(Product);

ProductSchema.index({ price: 1 });
ProductSchema.index({ name: 'text', description: 'text' });
