# Ecommerce API

Production-ready RESTful Ecommerce API built with **NestJS**, **MongoDB (Mongoose)**, **JWT authentication & RBAC**, **Stripe payments**, **AWS S3 image uploads**, and **Swagger OpenAPI documentation**.

## Features

- **Authentication & RBAC**: JWT bearer authentication (`AuthGuard`), role-based authorization (`RolesGuard`: `customer` / `admin`), `@Public()` opt-out, bcrypt password hashing, startup environment validation (`validateEnv`), and auth route rate limiting (`@nestjs/throttler`).
- **Users**: Self profile (`GET /users/me`, `PATCH /users/me`) and admin user management (`GET /users`, `GET /users/:id`, `PATCH /users/:id/role`).
- **Catalog**:
  - **Categories**: Public read by ID or slug, admin CRUD (blocks deletion when products reference the category).
  - **Products**: Integer-cent pricing, pagination, filtering (`category`, `minPrice`, `maxPrice`, `inStock`), case-insensitive search, sorting, soft-delete (`isActive: false`), dedicated admin endpoints (`GET /products/admin`, `GET /products/admin/:idOrSlug`) so inactive products are never exposed publicly, and S3 multi-image uploads.
- **Shopping Cart**: One cart per user with live stock & `isActive` validation on every change, subtotal calculation, item add/update/remove, and clear.
- **Orders & Checkout**:
  - Snapshots item name and unit price at purchase time.
  - Atomic conditional stock decrement (`stock >= qty`) with automatic stock and coupon rollback on checkout failure.
  - Scheduled job (`@nestjs/schedule`) cancels unpaid `pending` orders older than `PENDING_ORDER_TTL_MINUTES` (default 30) and restores stock + coupon usage.
  - Customer order history & pending order cancellation (with stock and coupon restoration).
  - Admin order listing and validated status transitions (`pending -> paid -> shipped -> delivered` / `cancelled`). Note: cancelling a previously paid order restores inventory without issuing an automatic Stripe refund.
- **Coupons**: Percentage and fixed-amount discount codes with minimum order, expiration, and atomic usage limits.
- **Reviews & Ratings**: One review per user per product, automatic `averageRating` and `reviewCount` aggregation on products.
- **Payments**: Stripe test-mode `PaymentIntent` creation and signature-verified webhook (`POST /api/v1/payments/webhook` handling `payment_intent.succeeded`, `payment_intent.payment_failed`, and `payment_intent.canceled`).
- **Production Polish**: Helmet security headers (CSP configured for Swagger UI), CORS, global Mongoose validation/cast exception filter, shared `configureApp()` setup, Swagger UI, seed script, and Vitest unit + E2E tests.

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

Required variables (validated on startup):
- `MONGO_URI` (e.g. `mongodb://localhost:27017/ecommerce`)
- `JWT_SECRET` (minimum 8 characters)

Optional variables:
- `PORT` (default `3000`)
- `JWT_EXPIRES_IN` (default `1h`)
- `PENDING_ORDER_TTL_MINUTES` (default `30`)
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (for Stripe payments & webhook)
- `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_S3_PUBLIC_URL` (for S3 product image uploads)
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` (for `npm run seed`)

### 3. Seed sample data

```bash
npm run seed
```

### 4. Run the server

```bash
# Development
npm run start:dev

# Production
npm run build
npm run start:prod
```

- API base URL: `http://localhost:3000/api/v1`
- Swagger UI: `http://localhost:3000/api/docs`

## Testing & Linting

```bash
# Unit tests
npm test

# End-to-end tests (uses mongodb-memory-server, no external DB required)
npm run test:e2e

# Lint & Build
npm run lint
npm run build
```

## API Overview

| Module | Endpoints | Access |
| --- | --- | --- |
| Auth | `POST /auth/signup`, `POST /auth/login` | Public |
| Users | `GET/PATCH /users/me` | Authenticated |
| Users (Admin) | `GET /users`, `GET /users/:id`, `PATCH /users/:id/role` | Admin |
| Categories | `GET /categories`, `GET /categories/:idOrSlug` | Public |
| Categories (Admin) | `POST/PATCH/DELETE /categories` | Admin |
| Products | `GET /products`, `GET /products/:idOrSlug` | Public (active only) |
| Products (Admin) | `GET /products/admin`, `GET /products/admin/:idOrSlug`, `POST/PATCH/DELETE /products`, `POST /products/:id/images` | Admin |
| Cart | `GET /cart`, `POST /cart/items`, `PATCH/DELETE /cart/items/:productId`, `DELETE /cart` | Authenticated |
| Orders | `POST /orders/checkout`, `GET /orders/my`, `GET /orders/:id`, `PATCH /orders/:id/cancel` | Authenticated |
| Orders (Admin) | `GET /orders`, `PATCH /orders/:id/status` | Admin |
| Coupons | `POST /coupons/validate` | Authenticated |
| Coupons (Admin) | `GET/POST/PATCH/DELETE /coupons` | Admin |
| Reviews | `GET /products/:productId/reviews` | Public |
| Reviews (Auth) | `POST /products/:productId/reviews`, `PATCH/DELETE /reviews/:id` | Authenticated / Owner / Admin |
| Payments | `POST /payments/create-intent` | Authenticated |
| Payments Webhook | `POST /payments/webhook` | Public (Stripe signature) |
