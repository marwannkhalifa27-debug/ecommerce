import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import Stripe from 'stripe';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.setup.js';
import { Role } from '../src/common/enums/role.enum.js';
import { CouponType } from '../src/coupons/schemas/coupon.schema.js';
import {
  Order,
  OrderDocument,
  OrderStatus,
} from '../src/orders/schemas/order.schema.js';
import { User, UserDocument } from '../src/users/schemas/user.schema.js';

describe('Ecommerce API (e2e)', () => {
  let mongod: MongoMemoryServer;
  let app: INestApplication<App>;
  let adminToken: string;
  let customerToken: string;
  let categoryId: string;
  let productId: string;
  let orderId: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongod.getUri();
    process.env.JWT_SECRET = 'e2e-test-jwt-secret-key';
    process.env.STRIPE_SECRET_KEY = 'sk_test_dummy_e2e_key';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_dummy_e2e_secret';

    const { AppModule } = await import('../src/app.module.js');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const adminPassword = await bcrypt.hash('AdminPass123!', 10);
    await userModel.create({
      email: 'admin@test.local',
      password: adminPassword,
      fullName: 'Test Admin',
      role: Role.Admin,
    });
  }, 120_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (mongod) {
      await mongod.stop();
    }
  });

  describe('Swagger & Security Headers', () => {
    it('serves Swagger UI and sets Helmet headers without breaking CSP', async () => {
      const docsRes = await request(app.getHttpServer())
        .get('/api/docs')
        .expect(200);
      expect(docsRes.headers['x-content-type-options']).toBe('nosniff');
      expect(docsRes.headers['content-security-policy']).toContain(
        "'unsafe-inline'",
      );
      expect(docsRes.text).toContain('Swagger UI');
    });
  });

  describe('Auth & Users', () => {
    it('allows public signup and rejects duplicate email', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/signup')
        .send({
          fullName: 'Customer One',
          email: 'customer@test.local',
          password: 'Password123!',
        })
        .expect(201);

      expect(res.body.user.role).toBe(Role.Customer);

      await request(app.getHttpServer())
        .post('/api/v1/auth/signup')
        .send({
          fullName: 'Customer One',
          email: 'customer@test.local',
          password: 'Password123!',
        })
        .expect(409);
    });

    it('returns 401 on wrong password and issues JWT on valid login', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'customer@test.local',
          password: 'WrongPassword!',
        })
        .expect(401);

      const customerLogin = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'customer@test.local',
          password: 'Password123!',
        })
        .expect(200);

      customerToken = customerLogin.body.token;
      expect(typeof customerToken).toBe('string');

      const adminLogin = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: 'admin@test.local',
          password: 'AdminPass123!',
        })
        .expect(200);

      adminToken = adminLogin.body.token;
      expect(typeof adminToken).toBe('string');
    });

    it('enforces AuthGuard and RolesGuard on user routes', async () => {
      await request(app.getHttpServer()).get('/api/v1/users/me').expect(401);

      const meRes = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(meRes.body.email).toBe('customer@test.local');

      await request(app.getHttpServer())
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      const listRes = await request(app.getHttpServer())
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(listRes.body.meta.total).toBe(2);
    });
  });

  describe('Catalog, Cart, Coupons, Orders, Webhooks, and Reviews', () => {
    it('lets admin create categories and products, and public query them', async () => {
      const catRes = await request(app.getHttpServer())
        .post('/api/v1/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Electronics', description: 'Tech gadgets' })
        .expect(201);
      categoryId = catRes.body._id;

      const prodRes = await request(app.getHttpServer())
        .post('/api/v1/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Mechanical Keyboard',
          description: 'Wireless 75% tactile keyboard',
          price: 10000,
          stock: 5,
          category: categoryId,
        })
        .expect(201);
      productId = prodRes.body._id;

      const listRes = await request(app.getHttpServer())
        .get('/api/v1/products?category=electronics&search=tactile&sort=price')
        .expect(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].price).toBe(10000);
    });

    it('validates stock on cart operations and checks out with coupon + price snapshot', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/coupons')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: 'SAVE20',
          type: CouponType.Percentage,
          value: 20,
          minOrderAmount: 5000,
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ productId, quantity: 10 })
        .expect(400);

      const cartRes = await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ productId, quantity: 2 })
        .expect(201);
      expect(cartRes.body.subtotal).toBe(20000);

      const checkoutRes = await request(app.getHttpServer())
        .post('/api/v1/orders/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          couponCode: 'SAVE20',
          shippingAddress: {
            fullName: 'Customer One',
            line1: '123 Nile St',
            city: 'Cairo',
            postalCode: '11511',
            country: 'EG',
          },
        })
        .expect(201);

      orderId = checkoutRes.body._id;
      expect(checkoutRes.body.subtotal).toBe(20000);
      expect(checkoutRes.body.discount).toBe(4000);
      expect(checkoutRes.body.total).toBe(16000);
      expect(checkoutRes.body.items[0].price).toBe(10000);

      const prodAfter = await request(app.getHttpServer())
        .get(`/api/v1/products/${productId}`)
        .expect(200);
      expect(prodAfter.body.stock).toBe(3);

      const emptyCart = await request(app.getHttpServer())
        .get('/api/v1/cart')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(emptyCart.body.items).toHaveLength(0);

      await request(app.getHttpServer())
        .patch(`/api/v1/products/${productId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ price: 15000 })
        .expect(200);

      const orderRes = await request(app.getHttpServer())
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(orderRes.body.items[0].price).toBe(10000);
    });

    it('restores stock when customer cancels a pending order', async () => {
      const cancelRes = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(cancelRes.body.status).toBe('cancelled');

      const prodAfter = await request(app.getHttpServer())
        .get(`/api/v1/products/${productId}`)
        .expect(200);
      expect(prodAfter.body.stock).toBe(5);
    });

    it('handles Stripe payment_failed and succeeded webhooks and transitions order status', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ productId, quantity: 1 })
        .expect(201);

      const orderRes = await request(app.getHttpServer())
        .post('/api/v1/orders/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          shippingAddress: {
            fullName: 'Customer One',
            line1: '123 Nile St',
            city: 'Cairo',
            postalCode: '11511',
            country: 'EG',
          },
        })
        .expect(201);

      const secondOrderId = orderRes.body._id as string;
      const orderModel = app.get<Model<OrderDocument>>(getModelToken(Order.name));
      await orderModel.updateOne(
        { _id: secondOrderId },
        { $set: { paymentIntentId: 'pi_test_e2e_123' } },
      );

      const stripe = new Stripe('sk_test_dummy_e2e_key');

      const failedPayload = JSON.stringify({
        id: 'evt_test_e2e_fail',
        object: 'event',
        type: 'payment_intent.payment_failed',
        data: {
          object: {
            id: 'pi_test_e2e_123',
            object: 'payment_intent',
            last_payment_error: { message: 'Your card was declined.' },
          },
        },
      });
      const failedSig = stripe.webhooks.generateTestHeaderString({
        payload: failedPayload,
        secret: 'whsec_test_dummy_e2e_secret',
      });

      await request(app.getHttpServer())
        .post('/api/v1/payments/webhook')
        .set('stripe-signature', failedSig)
        .set('Content-Type', 'application/json')
        .send(failedPayload)
        .expect(200);

      const afterFail = await request(app.getHttpServer())
        .get(`/api/v1/orders/${secondOrderId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(afterFail.body.status).toBe(OrderStatus.Pending);
      expect(afterFail.body.lastPaymentError).toBe('Your card was declined.');

      const succeededPayload = JSON.stringify({
        id: 'evt_test_e2e_success',
        object: 'event',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_test_e2e_123',
            object: 'payment_intent',
          },
        },
      });
      const succeededSig = stripe.webhooks.generateTestHeaderString({
        payload: succeededPayload,
        secret: 'whsec_test_dummy_e2e_secret',
      });

      await request(app.getHttpServer())
        .post('/api/v1/payments/webhook')
        .set('stripe-signature', succeededSig)
        .set('Content-Type', 'application/json')
        .send(succeededPayload)
        .expect(200);

      const paidOrder = await request(app.getHttpServer())
        .get(`/api/v1/orders/${secondOrderId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(paidOrder.body.status).toBe(OrderStatus.Paid);

      await request(app.getHttpServer())
        .patch(`/api/v1/orders/${secondOrderId}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(400);

      const shippedRes = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${secondOrderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.Shipped })
        .expect(200);
      expect(shippedRes.body.status).toBe(OrderStatus.Shipped);
    });

    it('updates product rating aggregates when a review is added', async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/products/${productId}/reviews`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ rating: 5, comment: 'Excellent keyboard!' })
        .expect(201);

      const prodAfter = await request(app.getHttpServer())
        .get(`/api/v1/products/${productId}`)
        .expect(200);
      expect(prodAfter.body.averageRating).toBe(5);
      expect(prodAfter.body.reviewCount).toBe(1);
    });

    it('soft-deletes product and hides inactive products from public routes', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/products/${productId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const publicList = await request(app.getHttpServer())
        .get('/api/v1/products?isActive=false')
        .expect(200);
      expect(publicList.body.data).toHaveLength(0);

      await request(app.getHttpServer())
        .get(`/api/v1/products/${productId}`)
        .expect(404);

      const adminList = await request(app.getHttpServer())
        .get('/api/v1/products/admin?isActive=false')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(adminList.body.data).toHaveLength(1);
      expect(adminList.body.data[0].isActive).toBe(false);

      await request(app.getHttpServer())
        .get(`/api/v1/products/admin/${productId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });
  });
});
