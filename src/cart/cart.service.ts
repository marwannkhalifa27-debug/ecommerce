import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product, ProductDocument } from '../products/schemas/product.schema.js';
import { AddCartItemDto } from './dto/add-cart-item.dto.js';
import { UpdateCartItemDto } from './dto/update-cart-item.dto.js';
import { Cart, CartDocument } from './schemas/cart.schema.js';

interface PopulatedProduct {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  price: number;
  stock: number;
  isActive: boolean;
  images: string[];
}

@Injectable()
export class CartService {
  constructor(
    @InjectModel(Cart.name) private readonly cartModel: Model<CartDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
  ) {}

  async getCart(userId: string) {
    const cart = await this.cartModel
      .findOne({ user: new Types.ObjectId(userId) })
      .populate('items.product', 'name slug price stock isActive images')
      .lean();

    if (!cart) {
      return {
        user: userId,
        items: [],
        subtotal: 0,
        itemCount: 0,
      };
    }

    return this.formatCartResponse(cart);
  }

  async addItem(userId: string, dto: AddCartItemDto) {
    const product = await this.validateAvailableProduct(dto.productId);
    const userObjectId = new Types.ObjectId(userId);

    let cart = await this.cartModel.findOne({ user: userObjectId });
    if (!cart) {
      cart = new this.cartModel({ user: userObjectId, items: [] });
    }

    const existing = cart.items.find(
      (item) => item.product.toString() === dto.productId,
    );
    const nextQty = (existing?.quantity ?? 0) + dto.quantity;

    if (nextQty > product.stock) {
      throw new BadRequestException(
        `Requested quantity (${nextQty}) exceeds available stock (${product.stock}) for ${product.name}`,
      );
    }

    if (existing) {
      existing.quantity = nextQty;
    } else {
      cart.items.push({
        product: new Types.ObjectId(dto.productId),
        quantity: dto.quantity,
      });
    }

    await cart.save();
    return this.getCart(userId);
  }

  async updateItem(userId: string, productId: string, dto: UpdateCartItemDto) {
    const product = await this.validateAvailableProduct(productId);
    if (dto.quantity > product.stock) {
      throw new BadRequestException(
        `Requested quantity (${dto.quantity}) exceeds available stock (${product.stock}) for ${product.name}`,
      );
    }

    const cart = await this.cartModel.findOne({
      user: new Types.ObjectId(userId),
    });
    if (!cart) {
      throw new NotFoundException('Cart not found');
    }

    const item = cart.items.find((i) => i.product.toString() === productId);
    if (!item) {
      throw new NotFoundException('Product not found in cart');
    }

    item.quantity = dto.quantity;
    await cart.save();
    return this.getCart(userId);
  }

  async removeItem(userId: string, productId: string) {
    const cart = await this.cartModel.findOne({
      user: new Types.ObjectId(userId),
    });
    if (!cart) {
      throw new NotFoundException('Cart not found');
    }

    const initialLength = cart.items.length;
    cart.items = cart.items.filter((i) => i.product.toString() !== productId);
    if (cart.items.length === initialLength) {
      throw new NotFoundException('Product not found in cart');
    }

    await cart.save();
    return this.getCart(userId);
  }

  async clearCart(userId: string) {
    await this.cartModel.findOneAndUpdate(
      { user: new Types.ObjectId(userId) },
      { $set: { items: [] } },
    );

    return {
      user: userId,
      items: [],
      subtotal: 0,
      itemCount: 0,
    };
  }

  private async validateAvailableProduct(
    productId: string,
  ): Promise<ProductDocument> {
    const product = await this.productModel.findById(productId);
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    if (!product.isActive) {
      throw new BadRequestException('Product is no longer active');
    }
    if (product.stock <= 0) {
      throw new BadRequestException('Product is out of stock');
    }
    return product;
  }

  private formatCartResponse(cart: {
    _id: Types.ObjectId;
    user: Types.ObjectId;
    items: Array<{ product: unknown; quantity: number }>;
  }) {
    let subtotal = 0;
    let itemCount = 0;

    for (const item of cart.items) {
      const product = item.product as PopulatedProduct | null;
      if (product && typeof product.price === 'number') {
        subtotal += product.price * item.quantity;
      }
      itemCount += item.quantity;
    }

    return {
      _id: cart._id,
      user: cart.user,
      items: cart.items,
      subtotal,
      itemCount,
    };
  }
}
