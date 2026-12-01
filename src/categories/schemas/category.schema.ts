import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

@Schema({ timestamps: true, strictQuery: true })
export class Category {
  @Prop({ required: true, unique: true, trim: true, maxlength: 80 })
  name: string;

  @Prop({
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    maxlength: 100,
  })
  slug: string;

  @Prop({ trim: true, maxlength: 500 })
  description?: string;
}

export type CategoryDocument = HydratedDocument<Category>;
export const CategorySchema = SchemaFactory.createForClass(Category);
