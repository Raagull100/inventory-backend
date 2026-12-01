export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Product & Inventory Management API',
    version: '1.0.0',
    description:
      'REST API for the Product & Inventory Management System (Authentication, Products, Inventory Ledger, Atomic Sales, and Dashboard Summary).',
  },
  servers: [
    {
      url: 'http://localhost:4000',
      description: 'Local development server',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      User: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Store Admin' },
          email: { type: 'string', format: 'email', example: 'admin@inventory.local' },
          role: { type: 'string', enum: ['ADMIN', 'STAFF'] },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'UNAUTHORIZED' },
              message: { type: 'string', example: 'Invalid or expired token' },
            },
          },
        },
      },
      Category: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Electronics' },
          description: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Product: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Wireless Ergonomic Mouse' },
          sku: { type: 'string', example: 'PERI-MOUSE-001' },
          description: { type: 'string', nullable: true },
          categoryId: { type: 'string', format: 'uuid' },
          categoryName: { type: 'string', nullable: true, example: 'Peripherals' },
          sellingPrice: { type: 'string', example: '29.99' },
          currentStock: { type: 'integer', example: 25 },
          minimumStock: { type: 'integer', example: 5 },
          isActive: { type: 'boolean', example: true },
          isLowStock: { type: 'boolean', example: false },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      PaginationMeta: {
        type: 'object',
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 20 },
          total: { type: 'integer', example: 5 },
          totalPages: { type: 'integer', example: 1 },
        },
      },
      PaginatedProducts: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { $ref: '#/components/schemas/Product' } },
          pagination: { $ref: '#/components/schemas/PaginationMeta' },
        },
      },
      InventoryMovement: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          productId: { type: 'string', format: 'uuid' },
          productName: { type: 'string', nullable: true, example: 'USB-C Hub' },
          productSku: { type: 'string', nullable: true, example: 'ELEC-HUB-01' },
          movementType: { type: 'string', enum: ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SALE', 'SALE_CANCEL'] },
          quantity: { type: 'integer', example: 10 },
          previousStock: { type: 'integer', example: 0 },
          resultingStock: { type: 'integer', example: 10 },
          reason: { type: 'string', example: 'Initial seed stock' },
          referenceId: { type: 'string', format: 'uuid', nullable: true },
          userId: { type: 'string', format: 'uuid' },
          userName: { type: 'string', nullable: true, example: 'Store Admin' },
          userRole: { type: 'string', enum: ['ADMIN', 'STAFF'], nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ProductDetailResponse: {
        type: 'object',
        properties: {
          product: { $ref: '#/components/schemas/Product' },
          recentMovements: { type: 'array', items: { $ref: '#/components/schemas/InventoryMovement' } },
        },
      },
      PaginatedMovements: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { $ref: '#/components/schemas/InventoryMovement' } },
          pagination: { $ref: '#/components/schemas/PaginationMeta' },
        },
      },
      AdjustStockResponse: {
        type: 'object',
        properties: {
          movement: { $ref: '#/components/schemas/InventoryMovement' },
          product: {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              name: { type: 'string' },
              sku: { type: 'string' },
              currentStock: { type: 'integer' },
              minimumStock: { type: 'integer' },
              isLowStock: { type: 'boolean' },
            },
          },
        },
      },
      SaleItem: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          productId: { type: 'string', format: 'uuid' },
          productName: { type: 'string' },
          productSku: { type: 'string' },
          quantity: { type: 'integer', example: 2 },
          unitPrice: { type: 'string', example: '29.99' },
          lineTotal: { type: 'string', example: '59.98' },
        },
      },
      SaleSummary: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          saleNumber: { type: 'string', example: 'SALE-20261201-A1B2C3D4E5F60718' },
          status: { type: 'string', enum: ['COMPLETED', 'CANCELLED'] },
          totalAmount: { type: 'string', example: '59.98' },
          createdById: { type: 'string', format: 'uuid' },
          createdByName: { type: 'string', nullable: true },
          cancelledById: { type: 'string', format: 'uuid', nullable: true },
          cancelReason: { type: 'string', nullable: true },
          cancelledAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          itemCount: { type: 'integer', example: 2 },
        },
      },
      PaginatedSales: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { $ref: '#/components/schemas/SaleSummary' } },
          pagination: { $ref: '#/components/schemas/PaginationMeta' },
        },
      },
      SaleDetailResponse: {
        type: 'object',
        properties: {
          sale: { $ref: '#/components/schemas/SaleSummary' },
          items: { type: 'array', items: { $ref: '#/components/schemas/SaleItem' } },
        },
      },
      DashboardSummaryResponse: {
        type: 'object',
        required: ['products', 'lowStockProducts', 'categoryBreakdown', 'sales', 'recentMovements'],
        properties: {
          products: {
            type: 'object',
            required: [
              'totalProducts',
              'activeProducts',
              'inactiveProducts',
              'lowStockCount',
              'totalStockUnits',
              'estimatedRetailValue',
            ],
            properties: {
              totalProducts: { type: 'integer', example: 5 },
              activeProducts: { type: 'integer', example: 4 },
              inactiveProducts: { type: 'integer', example: 1 },
              lowStockCount: { type: 'integer', example: 2 },
              totalStockUnits: {
                type: 'string',
                example: '64',
                description: 'Exact integer total across all products, returned as a string',
              },
              estimatedRetailValue: {
                type: 'string',
                example: '2450.00',
                description: 'Estimated retail value (sum of currentStock * sellingPrice)',
              },
            },
          },
          lowStockProducts: {
            type: 'array',
            items: {
              type: 'object',
              required: [
                'id',
                'name',
                'sku',
                'categoryId',
                'categoryName',
                'currentStock',
                'minimumStock',
                'isActive',
              ],
              properties: {
                id: { type: 'string', format: 'uuid' },
                name: { type: 'string' },
                sku: { type: 'string' },
                categoryId: { type: 'string', format: 'uuid' },
                categoryName: { type: 'string', nullable: true },
                currentStock: { type: 'integer' },
                minimumStock: { type: 'integer' },
                isActive: { type: 'boolean' },
              },
            },
          },
          categoryBreakdown: {
            type: 'array',
            items: {
              type: 'object',
              required: ['categoryId', 'categoryName', 'productCount', 'totalStock'],
              properties: {
                categoryId: { type: 'string', format: 'uuid' },
                categoryName: { type: 'string' },
                productCount: { type: 'integer' },
                totalStock: {
                  type: 'string',
                  example: '42',
                  description: 'Exact integer total in category, returned as a string',
                },
              },
            },
          },
          sales: {
            type: 'object',
            required: ['completedCount', 'cancelledCount', 'totalRevenue'],
            properties: {
              completedCount: { type: 'integer', example: 12 },
              cancelledCount: { type: 'integer', example: 1 },
              totalRevenue: { type: 'string', example: '1290.50' },
            },
          },
          recentMovements: {
            type: 'array',
            items: { $ref: '#/components/schemas/InventoryMovement' },
          },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Health check & database connectivity',
        responses: {
          '200': {
            description: 'API and PostgreSQL database are healthy',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', example: 'ok' },
                    database: { type: 'string', example: 'connected' },
                  },
                },
              },
            },
          },
          '503': { description: 'Database disconnected' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Authenticate user and issue JWT',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'admin@inventory.local' },
                  password: { type: 'string', example: 'Admin@123' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Authenticated successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    token: { type: 'string' },
                    user: { $ref: '#/components/schemas/User' },
                  },
                },
              },
            },
          },
          '400': { description: 'Validation error' },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Authentication'],
        summary: 'Get authenticated user profile',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Current user profile',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    user: { $ref: '#/components/schemas/User' },
                  },
                },
              },
            },
          },
          '401': { description: 'Missing, invalid, or expired JWT' },
        },
      },
    },
    '/categories': {
      get: {
        tags: ['Categories'],
        summary: 'List all categories',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'List of categories',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    categories: { type: 'array', items: { $ref: '#/components/schemas/Category' } },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Unauthorized',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/products': {
      get: {
        tags: ['Products'],
        summary: 'List/search/filter products with pagination',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Search name or SKU' },
          { name: 'categoryId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'isActive', in: 'query', schema: { type: 'boolean' } },
          {
            name: 'lowStockOnly',
            in: 'query',
            schema: { type: 'boolean' },
            description: 'Only true applies the low-stock filter (currentStock <= minimumStock); false or omitted returns all products.',
          },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          '200': {
            description: 'Paginated product list',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedProducts' } } },
          },
          '401': {
            description: 'Unauthorized',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
      post: {
        tags: ['Products'],
        summary: 'Create product (ADMIN only, initial currentStock = 0, case-insensitive unique SKU)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'sku', 'categoryId', 'sellingPrice'],
                properties: {
                  name: { type: 'string', example: 'USB-C Cable 2m' },
                  sku: { type: 'string', example: 'ELEC-CABLE-009' },
                  description: { type: 'string' },
                  categoryId: { type: 'string', format: 'uuid' },
                  sellingPrice: { type: 'number', example: 12.5 },
                  minimumStock: { type: 'integer', example: 5 },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Product created',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { product: { $ref: '#/components/schemas/Product' } } },
              },
            },
          },
          '400': {
            description: 'Validation error (or currentStock passed directly)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '403': {
            description: 'Forbidden (ADMIN only)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '409': {
            description: 'Duplicate SKU',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/products/{id}': {
      get: {
        tags: ['Products'],
        summary: 'Get product details and recent movements',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Product details with recent inventory movements',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ProductDetailResponse' } } },
          },
          '404': {
            description: 'Product not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
      put: {
        tags: ['Products'],
        summary: 'Update product metadata/price (ADMIN only, rejects currentStock)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  sku: { type: 'string' },
                  description: { type: 'string' },
                  categoryId: { type: 'string', format: 'uuid' },
                  sellingPrice: { type: 'number' },
                  minimumStock: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Product updated',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { product: { $ref: '#/components/schemas/Product' } } },
              },
            },
          },
          '400': {
            description: 'Validation error (or currentStock passed directly)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '403': {
            description: 'Forbidden (ADMIN only)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '404': {
            description: 'Product not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '409': {
            description: 'Duplicate SKU',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/products/{id}/status': {
      patch: {
        tags: ['Products'],
        summary: 'Activate or deactivate a product (ADMIN only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['isActive'],
                properties: { isActive: { type: 'boolean', example: false } },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Product status updated',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { product: { $ref: '#/components/schemas/Product' } } },
              },
            },
          },
          '403': {
            description: 'Forbidden (ADMIN only)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '404': {
            description: 'Product not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/inventory/movements': {
      get: {
        tags: ['Inventory'],
        summary: 'List inventory movement ledger with filters and pagination',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'productId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          {
            name: 'movementType',
            in: 'query',
            schema: { type: 'string', enum: ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SALE', 'SALE_CANCEL'] },
          },
          { name: 'userId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          '200': {
            description: 'Paginated movement ledger',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedMovements' } } },
          },
          '400': {
            description: 'Invalid query parameter',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '401': {
            description: 'Unauthorized',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/inventory/adjustments': {
      post: {
        tags: ['Inventory'],
        summary: 'Adjust product stock (IN/OUT) with reason inside an atomic transaction',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['productId', 'type', 'quantity', 'reason'],
                properties: {
                  productId: { type: 'string', format: 'uuid' },
                  type: { type: 'string', enum: ['IN', 'OUT'] },
                  quantity: { type: 'integer', minimum: 1, example: 10 },
                  reason: { type: 'string', example: 'Supplier restock #104' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Stock adjusted and movement recorded',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/AdjustStockResponse' } } },
          },
          '400': {
            description: 'Validation error or integer overflow',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '401': {
            description: 'Unauthorized',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '404': {
            description: 'Product not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '409': {
            description: 'Insufficient stock (cannot reduce below zero)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/sales': {
      get: {
        tags: ['Sales'],
        summary: 'List sales with filters and pagination',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['COMPLETED', 'CANCELLED'] } },
          { name: 'createdById', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          '200': {
            description: 'Paginated sales list',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedSales' } } },
          },
          '401': {
            description: 'Unauthorized',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
      post: {
        tags: ['Sales'],
        summary: 'Create a multi-product sale (server-calculated totals, atomic stock deduction)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: {
                    type: 'array',
                    minItems: 1,
                    items: {
                      type: 'object',
                      required: ['productId', 'quantity'],
                      properties: {
                        productId: { type: 'string', format: 'uuid' },
                        quantity: { type: 'integer', minimum: 1 },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Sale created and stock deducted',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/SaleDetailResponse' } } },
          },
          '400': {
            description: 'Validation error or total/quantity overflow',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '404': {
            description: 'Product not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '409': {
            description: 'Product inactive or insufficient stock',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/sales/{id}': {
      get: {
        tags: ['Sales'],
        summary: 'Get sale details and line items',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Sale details',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/SaleDetailResponse' } } },
          },
          '404': {
            description: 'Sale not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/sales/{id}/cancel': {
      post: {
        tags: ['Sales'],
        summary: 'Cancel a completed sale once and restore stock (ADMIN only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  reason: { type: 'string', example: 'Customer returned items' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Sale cancelled and stock restored',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { sale: { $ref: '#/components/schemas/SaleSummary' } } },
              },
            },
          },
          '403': {
            description: 'Forbidden (ADMIN only)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '404': {
            description: 'Sale not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '409': {
            description: 'Sale already cancelled',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/dashboard/summary': {
      get: {
        tags: ['Dashboard'],
        summary: 'Get dashboard summary (product counts, low-stock items, category breakdown, sales revenue, recent movements)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'lowStockLimit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          {
            name: 'recentMovementsLimit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
          },
        ],
        responses: {
          '200': {
            description: 'Dashboard summary payload',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/DashboardSummaryResponse' } } },
          },
          '400': {
            description: 'Invalid query parameter',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '401': {
            description: 'Unauthorized',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
  },
};
